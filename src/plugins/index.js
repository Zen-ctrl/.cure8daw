// Native plug-in broker. Only an explicit inspect/render runs code.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, lstat, open, opendir, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { midiAddress } from './vx.js'
import { scanMacBundles, bundleStamp } from './mac-bundle.js'
import { windowsMachineFolders } from './circuit-folders.js'
const mac = process.platform === 'darwin'
const local = dirname(fileURLToPath(import.meta.url))
const bin = local.includes('app.asar') ? join(process.resourcesPath, 'plugins') : join(local, 'bin')
const catalog = new Map()
const maxFrames = 64 * 1024 * 1024
const maxEntries = 25000

// Read the export table without asking Windows to map or execute the DLL.
async function recognizable(path, format) {
  const f = await open(path, 'r')
  try {
    async function read(position, size) {
      const bytes = Buffer.alloc(size)
      const { bytesRead } = await f.read(bytes, 0, size, position)
      if (bytesRead !== size) throw new Error('Truncated plug-in')
      return bytes
    }
    const mz = await read(0, 64)
    if (mz.toString('ascii', 0, 2) !== 'MZ') return false
    const start = mz.readUInt32LE(60)
    const pe = await read(start, 144)
    if (pe.readUInt32LE(0) !== 0x4550 || !(pe.readUInt16LE(22) & 0x2000)) return false
    const x64 = pe.readUInt16LE(4) === 0x8664 && pe.readUInt16LE(24) === 0x20b
    const x86 = pe.readUInt16LE(4) === 0x14c && pe.readUInt16LE(24) === 0x10b
    if (!x64 && !(x86 && format === 'VST2')) return false
    const count = pe.readUInt16LE(6)
    if (!count || count > 96) return false
    const sections = await read(start + 24 + pe.readUInt16LE(20), count * 40)
    function fileOffset(addr) {
      for (let i = 0; i < sections.length; i += 40) {
        const off = addr - sections.readUInt32LE(i + 12)
        if (off >= 0 && off < sections.readUInt32LE(i + 16)) return sections.readUInt32LE(i + 20) + off
      }
      throw new Error('Invalid DLL section')
    }
    const dir = await read(fileOffset(pe.readUInt32LE(x64 ? 136 : 120)), 40)
    const n = dir.readUInt32LE(24)
    if (!n || n > 131072) return false
    const table = await read(fileOffset(dir.readUInt32LE(32)), 4 * n)
    // Export names in PE files are sorted, so avoid a read per export for large modules.
    async function has(name) {
      let lo = 0,
        hi = n
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        const raw = await read(fileOffset(table.readUInt32LE(4 * mid)), name.length + 1)
        const entry = raw.toString('latin1').split('\0')[0]
        if (entry === name) return true
        if (entry < name) lo = mid + 1
        else hi = mid
      }
      return false
    }
    const valid =
      format === 'VST3' ? await has('GetPluginFactory') : (await has('VSTPluginMain')) || (await has('main'))
    return valid && (x64 ? 'x64' : 'x86')
  } finally {
    await f.close()
  }
}

export async function scanPlugins(extraDirs = [], { machine = false } = {}) {
  if (typeof extraDirs === 'string') extraDirs = [extraDirs]
  if (!Array.isArray(extraDirs)) throw new Error('Choose a plug-in file or folder.')
  if (mac) return updateCatalog(await scanMacBundles(extraDirs))
  if (process.platform !== 'win32') return updateCatalog(new Map())
  const defaults = windowsPluginRoots()
  const selected = extraDirs.slice(0, 64).filter((dir) => typeof dir === 'string')
  const drives = selected.filter((dir) => /^[a-z]:[\\/]$/i.test(dir))
  const folders = selected.filter((dir) => !drives.includes(dir))
  const roots = machine === true
    ? await windowsMachineFolders(defaults)
    : drives.length ? [...await windowsMachineFolders([], drives), ...defaults] : defaults
  return updateCatalog(await discoverWindows([...folders, ...roots]))
}

export function windowsPluginRoots() {
  const pf = process.env.ProgramW6432 || process.env.ProgramFiles || 'C:\\Program Files'
  const common = process.env.CommonProgramFiles || join(pf, 'Common Files')
  const roots = [
    join(common, 'VST3'),
    join(common, 'VST2'),
    join(pf, 'VstPlugins'),
    join(pf, 'Steinberg', 'VstPlugins'),
    join(pf, 'Cakewalk', 'VstPlugins'),
  ]
  const pf86 = process.env['ProgramFiles(x86)']
  if (pf86)
    roots.push(
      join(pf86, 'Common Files', 'VST2'),
      join(pf86, 'VstPlugins'),
      join(pf86, 'Steinberg', 'VstPlugins'),
      join(pf86, 'Cakewalk', 'VstPlugins'),
    )
  if (process.env.LOCALAPPDATA) roots.push(join(process.env.LOCALAPPDATA, 'Programs', 'Common', 'VST3'))
  return roots
}

async function discoverWindows(roots, single = false) {
  const found = new Map()
  const seen = new Set()
  let budget = maxEntries
  async function visit(path, depth = 0) {
    if (depth > 12 || seen.has(path.toLowerCase()) || --budget < 0) return
    seen.add(path.toLowerCase())
    const info = await lstat(path)
    if (info.isSymbolicLink()) return
    const ext = extname(path).toLowerCase()
    if (info.isDirectory()) {
      if (single && (depth || ext !== '.vst3')) return
      if (!depth && (await realpath(path)).toLowerCase() !== path.toLowerCase()) return
      const folder = ext === '.vst3' ? join(path, 'Contents', 'x86_64-win') : path
      if (folder !== path) {
        if (!(await lstat(dirname(folder))).isDirectory() || !(await lstat(folder)).isDirectory()) return
        if ((await realpath(folder)).toLowerCase() !== folder.toLowerCase()) return
      }
      for await (const child of await opendir(folder)) {
        if (budget <= 0) break
        const candidate = single
          ? child.isFile() && /\.vst3$/i.test(child.name)
          : child.isDirectory() || (child.isFile() && /\.(dll|vst3)$/i.test(child.name))
        if (candidate) {
          await visit(join(folder, child.name), depth + 1).catch(() => {})
        } else budget--
      }
    } else if (info.isFile() && ['.dll', '.vst3'].includes(ext)) {
      const actual = await realpath(path)
      // Never silently traverse junctions or follow network paths.
      if (actual.toLowerCase() !== path.toLowerCase() || actual.startsWith('\\\\')) return
      const format = ext === '.vst3' ? 'VST3' : 'VST2'
      const architecture = await recognizable(actual, format)
      if (!architecture) return
      const id = createHash('sha256').update(actual.toLowerCase()).digest('hex').slice(0, 32)
      const item = { id, name: basename(actual, extname(actual)), format, path: actual, architecture }
      found.set(id, { item, size: info.size, modified: info.mtimeMs })
    }
  }
  for (const path of roots) {
    if (typeof path !== 'string' || !/^[a-z]:[\\/]/i.test(path)) continue
    const dir = resolve(path)
    if (dir.length > 3) await visit(dir).catch(() => {})
  }
  return found
}

// Metadata only. Review a single selected file or bundle without walking the
// default roots, inspecting native code in a host, or replacing other entries.
export async function registerPlugin(path) {
  if (process.platform !== 'win32' && !mac) throw Error('VST hosting requires macOS or Windows.')
  if (mac && !/\.vst3$/i.test(path)) throw Error('On macOS, select a native VST3 bundle.')
  const found = mac
    ? await scanMacBundles([path], { roots: [] })
    : await discoverWindows([path], true)
  if (found.size !== 1)
    throw Error('Choose a single installed ' + (mac ? 'native VST3 bundle.' : 'VST2 DLL or x64 VST3 plug-in.'))
  const [record] = found.values()
  if (catalog.size >= maxEntries && !catalog.has(record.item.id)) throw Error('Plug-in catalog full.')
  catalog.set(record.item.id, record)
  return { ...record.item }
}

function updateCatalog(found) {
  catalog.clear()
  for (const [id, data] of found) catalog.set(id, data)
  return Array.from(found.values(), (v) => ({ ...v.item })).sort((a, b) => a.name.localeCompare(b.name))
}

function runHost(item, cwd, render, timeout, route) {
  return new Promise((ok, fail) => {
    const exe = join(bin, mac ? 'cure8host' : item.architecture === 'x86' ? 'cure8host32.exe' : 'cure8host.exe')
    const args = [item.format, item.path, route?.editor ? 'edit-render' : render ? 'render' : 'inspect']
    if (route && !mac)
      args.push(
        ...[
          route.channel,
          route.address?.msb ?? -1,
          route.address?.lsb ?? -1,
          route.address?.program ?? -1,
        ].map(String),
      )
    if (mac) args.unshift(process.arch === 'arm64' ? '-arm64' : '-x86_64', exe)
    const child = spawn(mac ? '/usr/bin/arch' : exe, args, {
      cwd,
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let detail = '',
      timedOut = false
    child.stderr.on('data', (b) => {
      if (detail.length < 1024) detail += b.toString('utf8').slice(0, 1024)
    })
    child.once('error', (err) => fail(new Error('Cannot start the plug-in host. ' + err.message)))
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeout)
    child.once('close', (code, signal) => {
      clearTimeout(timer)
      if (timedOut) return fail(new Error('The plug-in timed out. Its host was stopped.'))
      if (code !== 0)
        return fail(
          new Error(
            detail.match(/CURE8: ([^\r\n]+)/)?.[1] || 'The plug-in host stopped unexpectedly (' + (signal || code) + ').',
          ),
        )
      ok()
    })
  })
}

async function session(id, work) {
  const record = catalog.get(id)
  if (!record) throw new Error('Scan for plug-ins and select a local plug-in first.')
  const { item, size, modified } = record
  const unchanged = async () => {
    if (mac) return (await bundleStamp(item.path, record.executable)) === record.stamp
    const info = await lstat(item.path)
    return info.isFile() && info.size === size && info.mtimeMs === modified &&
      (await realpath(item.path)).toLowerCase() === item.path.toLowerCase()
  }
  if (!(await unchanged().catch(() => false))) {
    throw new Error('This plug-in changed. Please scan and inspect it again.')
  }
  const cwd = await mkdtemp(join(tmpdir(), 'cure8-plugin-'))
  try {
    return await work(item, cwd)
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 2 }).catch(() => {})
  }
}

async function result(cwd, max, offset = 0) {
  const file = join(cwd, 'result.bin')
  const info = await stat(file)
  if (info.size < 1 || info.size > max) throw new Error('Invalid response from plug-in.')
  const f = await open(file, 'r')
  try {
    const buf = Buffer.alloc(offset + info.size)
    const { bytesRead } = await f.read(buf, offset, info.size, 0)
    if (bytesRead !== info.size) throw new Error('Unexpected end of plug-in result.')
    return buf
  } finally {
    await f.close()
  }
}

export function inspectPlugin(id) {
  return session(id, async (item, cwd) => {
    await runHost(item, cwd, false, 30000)
    const report = JSON.parse((await result(cwd, 8 * 1024 * 1024)).toString('utf8'))
    if (!Array.isArray(report.parameters) || !Array.isArray(report.presets))
      throw new Error('Invalid plug-in metadata.')
    return { ...report, name: report.name || item.name }
  })
}

function unpackWav(input) {
  const b = ArrayBuffer.isView(input)
    ? Buffer.from(input.buffer, input.byteOffset, input.byteLength)
    : Buffer.from(input)
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE')
    throw new Error('Expected a WAV file.')
  let channels, encoding, rate, bytes, data
  for (let i = 12; i + 8 <= b.length;) {
    const tag = b.toString('ascii', i, i + 4),
      len = b.readUInt32LE(i + 4)
    i += 8
    if (len + i > b.length) throw new Error('Truncated WAV data.')
    if (tag === 'fmt ' && len >= 16) {
      encoding = b.readUInt16LE(i)
      channels = b.readUInt16LE(i + 2)
      rate = b.readUInt32LE(i + 4)
      bytes = b.readUInt16LE(i + 14) / 8
      if (encoding === 65534 && len >= 40) encoding = b.readUInt16LE(i + 24)
    } else if (tag === 'data') data = b.subarray(i, i + len)
    i += len + (len % 2)
  }
  if (
    ![1, 2].includes(channels) ||
    !data?.length ||
    data.length % (channels * bytes) ||
    !((encoding === 1 && bytes === 2) || (encoding === 3 && bytes === 4))
  ) {
    throw new Error('Use a mono or stereo 16-bit PCM or 32-bit float WAV.')
  }
  return { channels, rate, bytes, data, frames: data.length / (channels * bytes) }
}

export function renderPlugin(
  id,
  {
    wav,
    notes = [],
    bpm = 120,
    sampleRate = 44100,
    duration,
    parameters = {},
    preset,
    editor = false,
    channel,
    address,
  } = {},
) {
  return session(id, async (item, cwd) => {
    const routed = editor || address != null || channel != null
    if (mac && (address != null || channel != null)) throw Error('Bank routing requires VST2 on Windows.')
    if (typeof editor !== 'boolean' || (!mac && routed && item.format !== 'VST2'))
      throw Error('Use a VST2 instrument for editor and MIDI routing.')
    if (channel != null && (!Number.isInteger(channel) || channel < 1 || channel > 16))
      throw Error('Choose a MIDI channel from 1 to 16.')
    if (address != null && (!address || typeof address !== 'object')) throw Error('Invalid bank and program.')
    const route = mac ? { editor } : routed ? { editor, channel: channel ?? 1, address: midiAddress(address) } : undefined
    const src = wav ? unpackWav(wav) : { channels: 0, bytes: 0, frames: 0 }
    const rate = src.rate ?? sampleRate
    const total = duration == null ? src.frames : Math.round(duration * rate)
    if (
      !Number.isInteger(rate) ||
      rate < 8000 ||
      rate > 192000 ||
      !Number.isFinite(bpm) ||
      bpm < 1 ||
      bpm > 999 ||
      !Number.isInteger(total) ||
      total < 1 ||
      Math.max(total, src.frames) > maxFrames
    ) {
      throw new Error(
        'Provide a valid tempo, sample rate and duration. Freeze up to 67 million frames at once.',
      )
    }
    const params = Object.entries(parameters)
    if (
      !Array.isArray(notes) ||
      notes.length > 200000 ||
      params.length > 8192 ||
      (preset != null && (!Number.isInteger(preset) || preset < -1 || preset > 65535))
    )
      throw new Error('Invalid plug-in settings.')
    const config = Buffer.alloc(44 + params.length * 8 + notes.length * 16)
    config.write('C8P1')
    ;[rate, total, src.frames, src.channels, src.bytes, preset ?? -1, params.length, notes.length].forEach(
      (v, i) => config.writeInt32LE(v, 4 + i * 4),
    )
    config.writeDoubleLE(bpm, 36)
    let pos = 44
    for (const [key, val] of params) {
      if (!/^\d{1,10}$/.test(key) || Number(key) > 0xffffffff || !Number.isFinite(val) || val < 0 || val > 1)
        throw new Error('Parameters must be normalized from 0 to 1.')
      config.writeUInt32LE(Number(key), pos)
      config.writeFloatLE(val, pos + 4)
      pos += 8
    }
    for (const { pitch, velocity = 0.8, start, duration: length } of notes) {
      if (
        !Number.isInteger(pitch) ||
        pitch < 0 ||
        pitch > 127 ||
        !Number.isFinite(velocity) ||
        velocity < 0 ||
        velocity > 1 ||
        !Number.isFinite(start) ||
        start < 0 ||
        !Number.isFinite(length) ||
        length <= 0
      )
        throw new Error('Invalid MIDI note.')
      const frame = (beat) => Math.min(total, Math.round((beat * 60 * rate) / bpm))
      const begin = frame(start)
      config.writeUInt32LE(begin, pos)
      config.writeUInt32LE(Math.max(begin + 1, frame(start + length)), pos + 4)
      config.writeUInt32LE(pitch, pos + 8)
      config.writeFloatLE(velocity, pos + 12)
      pos += 16
    }
    await writeFile(join(cwd, 'request.bin'), config)
    if (src.data) await writeFile(join(cwd, 'samples.bin'), src.data)
    const renderMs = Math.min(600000, 45000 + Math.ceil((2000 * total) / rate))
    await runHost(item, cwd, true, renderMs + (editor ? 1200000 : 0), route)
    const b = await result(cwd, total * 4, 44)
    if (b.length !== total * 4 + 44) throw new Error('Plug-in rendered an incomplete file.')
    b.write('RIFF', 0)
    b.writeUInt32LE(b.length - 8, 4)
    b.write('WAVEfmt ', 8)
    b.writeUInt32LE(16, 16)
    b.writeUInt16LE(1, 20)
    b.writeUInt16LE(2, 22)
    b.writeUInt32LE(rate, 24)
    b.writeUInt32LE(rate * 4, 28)
    b.writeUInt16LE(4, 32)
    b.writeUInt16LE(16, 34)
    b.write('data', 36)
    b.writeUInt32LE(b.length - 44, 40)
    return b
  })
}
