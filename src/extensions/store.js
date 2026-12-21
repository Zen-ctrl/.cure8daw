import { createHash } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { atomic, readLimited } from '../files.js'
import { validateCatalog, validateExtension } from './sdk.js'
import { includedPackages, addMissing } from './included.js'

const source = 'https://raw.githubusercontent.com/Zen-ctrl/.cure8daw/extensions-approved/extensions/'
// A catalog PR must never change the offline tools in a source build.
const bundled = fileURLToPath(new URL('../../extensions/included/', import.meta.url))
const maxPackage = 32768
const maxCatalog = 262144
const maxLibrary = 4 * 1024 * 1024
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const encode = (value) => Buffer.from(JSON.stringify(value, null, 2) + '\n')
function parse(bytes, limit) {
  if (bytes.length > limit) throw Error('Extension data exceeds the size limit.')
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw Error('Choose a valid UTF-8 JSON extension file.')
  }
}

async function download(path, limit, request) {
  // The renderer can only choose a validated catalog ID. Neither a manifest
  // nor the caller supplies a host, branch, URL or request headers.
  const response = await request(source + path, {
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
    headers: { Accept: 'application/octet-stream, application/json, text/plain' },
  })
  if (!response.ok || !response.body) throw Error('GitHub download failed (' + response.status + ').')
  const chunks = []
  let size = 0
  for await (const bytes of response.body) {
    size += bytes.length
    if (size > limit) throw Error('GitHub file exceeds the size limit.')
    chunks.push(bytes)
  }
  return Buffer.concat(chunks, size)
}

export function createExtensionStore({ data, show, saveAs, root = bundled, request = fetch }) {
  const path = join(data, 'extensions-v1.json')
  const marker = join(data, 'extension-defaults-v1.json')
  let migrated = false
  let remote,
    offline,
    fetching = false
  async function catalog() {
    if (!offline)
      offline = validateCatalog(parse(await readLimited(join(root, 'catalog.json'), maxCatalog), maxCatalog))
    return offline
  }
  async function library() {
    let bytes
    try {
      const info = await lstat(path)
      if (!info.isFile() || info.nlink !== 1) throw Error('Invalid extension library.')
      bytes = await readLimited(path, maxLibrary)
    } catch (error) {
      if (error.code === 'ENOENT') return []
      throw error
    }
    const entries = parse(bytes, maxLibrary)
    if (!Array.isArray(entries) || entries.length > 128) throw Error('Invalid extension library.')
    const ids = new Set()
    return entries.map(({ pkg, enabled }) => {
      const item = validateExtension(pkg)
      if (ids.has(item.id) || typeof enabled !== 'boolean') throw Error('Invalid extension library entry.')
      ids.add(item.id)
      return { pkg: item, enabled, digest: hash(encode(item)) }
    })
  }
  async function writeLibrary(list) {
    const bytes = encode(list.map(({ pkg, enabled }) => ({ pkg, enabled })))
    if (bytes.length > maxLibrary || list.length > 128)
      throw Error('Extension library full. Export and remove a tool to free space.')
    await atomic(path, bytes)
  }
  async function provision(list, restore) {
    // The old library format has no removal history. Fill gaps exactly once.
    // Keep the v1 array readable by older versions. Commit the marker last
    // so an interruption can only repeat the idempotent missing-ID check.
    if (!migrated) {
      try {
        const info = await lstat(marker)
        if (!info.isFile() || info.nlink !== 1 || parse(await readLimited(marker, 64), 64) !== 1)
          throw Error('Invalid extension migration marker.')
        migrated = true
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
    }
    if (migrated && !restore) return list
    const packages = await includedPackages(
      async (id) =>
        parse(await readLimited(join(root, 'packages', id + '.cure8ext'), maxPackage), maxPackage),
      hash,
    )
    const merged = addMissing(list, packages, (pkg) => hash(encode(pkg)))
    if (merged.length !== list.length) await writeLibrary(merged)
    if (!migrated) await atomic(marker, encode(1))
    migrated = true
    return merged
  }
  async function update(op, arg) {
    const list = await provision(await library(), op === 'restore')
    if (op === 'list' || op === 'restore') return list
    const pkg = op === 'install' ? validateExtension(arg.pkg) : null
    if (pkg && encode(pkg).length > maxPackage) throw Error('Extension must fit in 32 KiB.')
    const id = pkg?.id ?? arg.id
    const i = list.findIndex((row) => row.pkg.id === id)
    const previous = list[i]
    if ((previous?.digest ?? null) !== arg.expected || (!pkg && !previous))
      throw Error('The installed version changed. Reopen Extensions and review it again.')
    if (pkg) {
      const next = { pkg, enabled: previous?.enabled ?? true, digest: hash(encode(pkg)) }
      if (previous) list[i] = next
      else list.push(next)
    } else if (op === 'toggle') previous.enabled = !previous.enabled
    else list.splice(i, 1)
    await writeLibrary(list)
    return list
  }
  let pending = Promise.resolve()
  return async function extensions(op, arg = {}) {
    if (op === 'catalog') return { entries: (remote ?? (await catalog())).extensions, online: !!remote }
    if (op === 'bundled') {
      remote = undefined
      return { entries: (await catalog()).extensions, online: false }
    }
    if (op === 'refresh' || op === 'get') {
      if (fetching) throw Error('An extension download is still running.')
      fetching = true
      try {
        if (op === 'refresh') {
          const next = validateCatalog(parse(await download('catalog.json', maxCatalog, request), maxCatalog))
          remote = next
          return { entries: next.extensions, online: true }
        }
        const list = remote ?? (await catalog())
        const entry = list.extensions.find((e) => e.id === arg.id && e.sha256 === arg.sha256)
        if (!entry) throw Error('This entry changed. Refresh the library and try again.')
        const file = 'packages/' + entry.id + '.cure8ext'
        const bytes = remote
          ? await download(file, maxPackage, request)
          : await readLimited(join(root, file), maxPackage)
        if (hash(bytes) !== entry.sha256)
          throw Error('The downloaded file differs from the catalog. Refresh and review again.')
        const pkg = validateExtension(parse(bytes, maxPackage))
        for (const k of ['id', 'name', 'version', 'category', 'author', 'description'])
          if (pkg[k] !== entry[k]) throw Error('Package details do not match the catalog.')
        return pkg
      } finally {
        fetching = false
      }
    }
    if (op === 'import') {
      const file = await show(['openFile'], 'CURE8 extension', ['cure8ext'])
      if (!file) return null
      if (extname(file).toLowerCase() !== '.cure8ext') throw Error('Choose a .cure8ext file.')
      if ((await lstat(file)).size > maxPackage) throw Error('Extension must fit in 32 KiB.')
      return validateExtension(parse(await readLimited(file, maxPackage), maxPackage))
    }
    if (op === 'export') {
      const pkg = validateExtension(arg.pkg)
      const bytes = encode(pkg)
      if (bytes.length > maxPackage) throw Error('Extension must fit in 32 KiB.')
      const file = await saveAs(pkg.id, 'cure8ext')
      if (!file) return false
      if (extname(file).toLowerCase() !== '.cure8ext') throw Error('Save with the .cure8ext extension.')
      await atomic(file, bytes)
      return true
    }
    if (!['list', 'restore', 'install', 'toggle', 'remove'].includes(op))
      throw Error('Unknown extension action.')
    const task = pending.then(() => update(op, arg))
    pending = task.then(
      () => {},
      () => {},
    )
    return task
  }
}
