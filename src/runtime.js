import { createHash } from 'node:crypto'
import { createReadStream, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rename, rmdir, unlink, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import yauzl from 'yauzl'

import assets from './ai-assets.json' with { type: 'json' }
import { nativeFilesFor, nativeMembers } from './native-engine.js'

const digest = (data) => createHash('sha256').update(data).digest('hex')
const noticeName = 'llama-LICENSE.txt'
const notice = Buffer.from(assets.engines.win32_x64.license)
if (digest(notice) !== assets.engines.win32_x64.licenseHash) throw Error('License integrity check failed.')

export const serverName = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'

export function runtimeFor(target) {
  const spec = assets.engines[target]
  const windows = target === 'win32_x64'
  const exe = windows ? 'llama-server.exe' : 'llama-server'
  const catalog = windows ? spec.files : nativeFilesFor(target)
  const available = Boolean(spec?.url && catalog)
  const files = { ...catalog, [noticeName]: [notice.length, digest(notice)] }
  const { tag, bytes: archiveBytes, sha256: archiveHash, url: release } = spec ?? {}
  const suffix = windows ? 'win-cpu-x64' : target.replace('_', '-')

  function enginePath(userData) {
    if (typeof userData !== 'string' || !isAbsolute(userData))
      throw Error('Expected an absolute app data path.')
    if (!available)
      throw Error('No managed engine is available on this platform. Use a local server instead.')
    return join(userData, 'llama-' + tag + '-' + suffix)
  }

  function directoryExists(dir) {
    const stat = lstatSync(dir, { throwIfNoEntry: false })
    if (!stat) return false
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('Expected a managed engine directory.')
    return true
  }

  const verified = new Map()
  function complete(dir) {
    if (!directoryExists(dir) || readdirSync(dir).length !== Object.keys(files).length) return false
    for (const [name, [size, hash]] of Object.entries(files)) {
      const file = join(dir, name)
      const info = lstatSync(file, { bigint: true, throwIfNoEntry: false })
      if (!info?.isFile() || info.nlink !== 1n || info.size !== BigInt(size)) return false
      if (!windows && name === exe && process.platform !== 'win32' && (info.mode & 0o100n) === 0n)
        return false
      const stamp = [file, info.dev, info.ino, info.mtimeNs, info.ctimeNs].join('|')
      if (verified.get(name) === stamp) continue
      if (digest(readFileSync(file)) !== hash) return false
      verified.set(name, stamp)
    }
    return true
  }

  function engineInstalled(userData) {
    try {
      return complete(enginePath(userData))
    } catch {
      return false
    }
  }

  async function members(dir) {
    const entries = await readdir(dir, { withFileTypes: true })
    if (entries.some((e) => !e.isFile() || !Object.hasOwn(files, e.name)))
      throw Error('The engine folder contains unexpected files. Nothing was removed.')
    return entries
  }

  async function checkRepair(dir) {
    const entries = await members(dir)
    // Only repair our installation. A directory with the same name and unrelated
    // files, or an empty folder without a valid component, is left untouched.
    const known = entries.some(({ name }) => {
      if (name !== noticeName && name !== exe) return false
      const path = join(dir, name)
      const [bytes, sha] = files[name]
      return lstatSync(path).size === bytes && digest(readFileSync(path)) === sha
    })
    if (!known) throw Error('Cannot verify ownership of this engine folder. Nothing was removed.')
  }

  async function removeManaged(dir) {
    if (!directoryExists(dir)) return
    const entries = await members(dir)
    for (const e of entries) await unlink(join(dir, e.name))
    await rmdir(dir)
    verified.clear()
  }

  async function removeEngine(userData) {
    await removeManaged(enginePath(userData))
  }

  async function download(signal) {
    let url = release
    for (let attempt = 0; attempt < 5; attempt++) {
      const response = await fetch(url, { signal, redirect: 'manual' })
      const target = response.headers.get('location')
      if (response.status >= 300 && response.status < 400 && target) {
        await response.body?.cancel()
        const next = new URL(target, url)
        if (
          next.protocol !== 'https:' ||
          next.username ||
          next.password ||
          !['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(
            next.host,
          )
        )
          throw Error('Unexpected engine download destination.')
        url = next.href
        continue
      }
      const size = response.headers.get('content-length')
      if (!response.ok || !response.body || (size !== null && Number(size) !== archiveBytes)) {
        await response.body?.cancel()
        throw Error('Engine download failed or changed size (HTTP ' + response.status + ').')
      }
      return response.body
    }
    throw Error('Too many engine download redirects.')
  }

  async function readChecked(stream, len, sha, signal, report) {
    const data = Buffer.allocUnsafe(len)
    let offset = 0
    for await (const chunk of stream) {
      signal?.throwIfAborted()
      if (offset + chunk.length > len) throw Error('Unexpected engine download size.')
      data.set(chunk, offset)
      offset += chunk.length
      report?.(offset)
    }
    signal?.throwIfAborted()
    if (offset !== len || digest(data) !== sha) throw Error('Engine integrity check failed.')
    return data
  }

  async function extract(archive, tmp, signal, progress) {
    if (!windows) {
      const parts = await nativeMembers(archive, spec, target, signal)
      let done = 0
      for (const [file, data] of parts) {
        signal?.throwIfAborted()
        await writeFile(join(tmp, file), data, { flag: 'wx', mode: 0o755, signal })
        progress('Installing engine · ' + ++done + ' / ' + parts.size)
      }
      return
    }
    const zip = await yauzl.fromBufferPromise(archive, { strictFileNames: true })
    try {
      const seen = new Set()
      for await (const e of zip.eachEntry()) {
        signal?.throwIfAborted()
        const name = e.fileName
        if (!Object.hasOwn(files, name) || name === noticeName) continue
        const [bytes, sha] = files[name]
        if (seen.has(name) || e.uncompressedSize !== bytes || e.isEncrypted())
          throw Error('Unexpected engine archive member.')
        seen.add(name)
        const data = await readChecked(await zip.openReadStreamPromise(e), bytes, sha, signal)
        await writeFile(join(tmp, name), data, { flag: 'wx', signal })
        progress('Installing engine · ' + seen.size + ' / ' + (Object.keys(files).length - 1))
      }
    } finally {
      zip.close()
    }
  }

  async function setup(source, userData, signal, progress = () => {}) {
    signal?.throwIfAborted()
    const dir = enginePath(userData)
    if (engineInstalled(userData)) return dir
    const repair = directoryExists(dir)
    if (repair) await checkRepair(dir)
    let last = -1
    const archive = await readChecked(await source(), archiveBytes, archiveHash, signal, (n) => {
      const percent = Math.floor((n * 100) / archiveBytes)
      if (percent !== last) {
        last = percent
        progress('Downloading engine · ' + percent + '%')
      }
    })
    signal?.throwIfAborted()
    await mkdir(userData, { recursive: true })
    const tmp = await mkdtemp(dir + '.stage-')
    try {
      await extract(archive, tmp, signal, progress)
      await writeFile(join(tmp, noticeName), notice, { flag: 'wx', signal })
      if (!complete(tmp)) throw Error('Missing or invalid engine components.')
      signal?.throwIfAborted()
      // Never discard a previous install until every replacement is verified.
      // An unrelated file or link makes removal fail without touching its contents.
      if (repair) {
        if (!directoryExists(dir)) throw Error('Installation changed during repair.')
        await checkRepair(dir)
        signal?.throwIfAborted()
        await removeManaged(dir)
      }
      await rename(tmp, dir)
      return dir
    } catch (err) {
      await removeManaged(tmp)
      throw err
    }
  }

  function stageEngine(zipFile, userData, signal, onProgress) {
    return setup(() => createReadStream(zipFile, { signal }), userData, signal, onProgress)
  }

  function installEngine(userData, signal, onProgress) {
    const timeout = AbortSignal.timeout(300000)
    const active = signal ? AbortSignal.any([timeout, signal]) : timeout
    return setup(() => download(active), userData, active, onProgress)
  }

  return {
    available,
    archiveBytes,
    release,
    engineInstalled,
    enginePath,
    installEngine,
    removeEngine,
    stageEngine,
  }
}

export const desktopRuntime = runtimeFor(process.platform + '_' + process.arch)
export const { engineInstalled, enginePath, installEngine, removeEngine, stageEngine } = desktopRuntime
