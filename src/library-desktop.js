// Local, session-scoped metadata. A library selection grants discovery only.
// The isolated preload resolves genuine drops. All other paths come from native
// pickers or a fixed set of plug-in roots, never from an IPC filename.
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, mkdtemp, open, opendir, realpath, statfs, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { classifyFile, libraryGroup } from './library-types.js'
import { windowsPluginRoots } from './plugins/index.js'

const win = process.platform === 'win32'
const maxItems = 5000
const maxVisited = 25000
const maxDepth = 20
const maxCopy = 4 * 1024 ** 3
const key = (path) => (win ? path.toLowerCase() : path)
const changed = () => Error('This library entry changed or became unavailable. Add the file or folder again.')
const stamp = (s) => [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':')
const generated = /^CURE8 Library-[a-z0-9]{6}$/i

export function pluginRoots() {
  if (win) return windowsPluginRoots()
  const home = homedir()
  if (process.platform === 'darwin')
    return ['/Library/Audio/Plug-Ins', join(home, 'Library/Audio/Plug-Ins')].flatMap((p) =>
      ['VST', 'VST3'].map((kind) => join(p, kind)),
    )
  return [
    join(home, '.vst'),
    join(home, '.vst3'),
    ...[join(home, '.local/lib'), '/usr/lib', '/usr/lib64', '/usr/local/lib', '/usr/lib/x86_64-linux-gnu'].flatMap(
      (p) => ['vst', 'vst3'].map((kind) => join(p, kind)),
    ),
  ]
}

function local(path) {
  return (
    typeof path === 'string' &&
    isAbsolute(path) &&
    !/^[\\/]{2}|\.asar(?:[\\/]|$)/i.test(path) &&
    (!win || /^[a-z]:[\\/][^:]*$/i.test(path))
  )
}

// Canonicalize an explicit user root (e.g. /var on macOS). Below it reject
// redirects, including swapped parent directories, both at scan and at use.
async function inspect(path, root = false) {
  if (!local(path)) throw changed()
  const info = await lstat(path, { bigint: true })
  if (!(info.isFile() || info.isDirectory()) || info.isSymbolicLink()) throw changed()
  const actual = await realpath(path)
  if (!local(actual) || (!root && key(actual) !== key(path))) throw changed()
  return { path: actual, info }
}

async function validate(record) {
  try {
    const { info } = await inspect(record.path)
    if (stamp(info) === record.stamp && info.isDirectory() === record.item.folder) return record.path
  } catch {}
  throw changed()
}

async function scan(records, paths, pluginsOnly) {
  const acquired = new Set()
  let visited = 0,
    skipped = 0,
    limited = false
  async function visit(path, prefix, depth, entry) {
    if (++visited > maxVisited || depth > maxDepth) {
      limited = true
      return
    }
    try {
      if (entry) {
        if (entry.isSymbolicLink()) {
          skipped++
          return
        }
        if (
          entry.name.startsWith('.') ||
          ['node_modules', '__MACOSX'].includes(entry.name) ||
          generated.test(entry.name)
        )
          return
        if (!entry.isDirectory() && (!entry.isFile() || !classifyFile(entry.name))) return
      }
      const result = await inspect(path, !depth && !pluginsOnly)
      path = result.path
      const idPath = key(path)
      if (acquired.has(idPath)) return
      acquired.add(idPath)
      const folder = result.info.isDirectory()
      const name = basename(path)
      const relative = prefix ? prefix + '/' + name : name
      const type = classifyFile(name, folder)
      if (type) {
        if (pluginsOnly && type.kind !== 'plugin') return
        const previous = records.get(idPath)
        if (!previous && records.size >= maxItems) {
          limited = true
          return
        }
        const identity = stamp(result.info)
        const id = previous?.stamp === identity ? previous.item.id : randomUUID()
        const item = {
          id,
          name,
          relative,
          folder,
          ...type,
          modified: Number(result.info.mtimeMs),
          size: folder ? 0 : Number(result.info.size),
        }
        records.set(idPath, { path, item, stamp: identity })
      } else if (folder && !/\.(app|bundle|component|framework|pkg)$/i.test(name)) {
        for await (const child of await opendir(path)) {
          await visit(join(path, child.name), relative, depth + 1, child)
          if (visited > maxVisited || (limited && records.size >= maxItems)) break
        }
      } else if (!entry) skipped++
    } catch (error) {
      if (!(pluginsOnly && !entry && error.code === 'ENOENT')) skipped++
    }
  }
  for (const path of paths) {
    if (local(path)) await visit(resolve(path), '', 0)
    else skipped++
    if (visited > maxVisited || (limited && records.size >= maxItems)) break
  }
  return { skipped, limited }
}

// Use exclusive creation and byte-bounded reads from a verified descriptor.
// Never replace a namesake, follow a source link or inherit execute permissions.
async function copyOne(record, folder, buffer, counts) {
  const path = await validate(record)
  const source = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0))
  try {
    if (stamp(await source.stat({ bigint: true })) !== record.stamp) throw changed()
    const { name, size } = record.item
    const suffix = extname(name)
    const base = basename(name, suffix).replace(/[\0-\x1f\\/:*?"<>|\u202a-\u202e\u2066-\u2069]/g, '_')
    let file, target
    for (;;) {
      const n = (counts.get(name) || 0) + 1
      counts.set(name, n)
      if (n > maxItems) throw Error('Too many copies with this filename.')
      target = join(folder, base + (n > 1 ? ' (' + n + ')' : '') + suffix)
      const { info } = await inspect(folder)
      if (!info.isDirectory() || dirname(target) !== folder) throw changed()
      try {
        file = await open(target, 'wx', 0o600)
        break
      } catch (e) {
        if (e.code !== 'EEXIST') throw e
      }
    }
    let created
    try {
      created = await file.stat({ bigint: true })
      let remaining = size
      while (remaining > 0) {
        const { bytesRead } = await source.read(buffer, 0, Math.min(buffer.length, remaining))
        if (!bytesRead) throw changed()
        await file.writeFile(buffer.subarray(0, bytesRead))
        remaining -= bytesRead
      }
      if (stamp(await source.stat({ bigint: true })) !== record.stamp) throw changed()
      await file.close()
    } catch (error) {
      await file.close().catch(() => {})
      const unfinished = await inspect(target).catch(() => null)
      if (created && unfinished?.info.ino === created.ino && unfinished.info.dev === created.dev)
        await unlink(target).catch(() => {})
      throw error
    }
  } finally {
    await source.close()
  }
}

async function organize(rows, { destination, confirm, reveal }) {
  const groups = new Map()
  let bytes = 0,
    skipped = 0
  for (const record of rows) {
    const { item } = record
    if (item.kind === 'plugin' || item.folder || !['project', 'audio', 'midi'].includes(item.kind)) {
      skipped++
      continue
    }
    const group = libraryGroup(item)
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push(record)
    bytes += item.size
    if (bytes > maxCopy) throw Error('Copy up to 4 GiB at a time. Narrow the search and try again.')
  }
  if (!groups.size) throw Error('Choose music files. Plug-ins and project packages stay in place.')
  const chosen = await destination()
  if (!chosen) return null
  const { path, info } = await inspect(chosen, true)
  if (!info.isDirectory()) throw Error('Choose a local destination folder.')
  const { bavail, bsize } = await statfs(path)
  if (bavail * bsize < bytes + 64 * 1024 ** 2) throw Error('Choose a drive with more free space.')
  const preview = Array.from(groups, ([name, files]) => name + '  ·  ' + files.length).join('\n')
  if (
    !(await confirm(
      'Create organized copies in a new CURE8 Library folder?',
      path +
        '\n\n' +
        preview +
        '\n\n' +
        Math.ceil(bytes / 1024 ** 2) +
        ' MiB. ' +
        (skipped ? skipped + ' plug-ins or packages stay in place. ' : '') +
        'Originals stay unchanged. Copies contain only the selected files. Projects can still reference media in the original folders.',
      'Create copies',
    ))
  )
    return null
  if (!(await inspect(path)).info.isDirectory()) throw changed()
  const output = await mkdtemp(join(path, 'CURE8 Library-'))
  const buffer = Buffer.alloc(1024 ** 2)
  let copied = 0,
    failed = 0
  for (const [group, files] of groups) {
    const folder = join(output, group)
    if (!(await inspect(output)).info.isDirectory()) throw changed()
    await mkdir(folder, { mode: 0o700 })
    const counts = new Map()
    for (const record of files) {
      try {
        await copyOne(record, folder, buffer, counts)
        copied++
      } catch {
        failed++
      }
    }
  }
  if (copied) reveal(output)
  return { copied, skipped, failed }
}

export function createDesktopLibrary(host) {
  const records = new Map()
  const ids = new Map()
  let state = { skipped: 0, limited: false }
  const list = () => ({ ...state, items: Array.from(records.values(), ({ item }) => ({ ...item })) })
  function lookup(id) {
    const record = ids.get(id)
    if (!record) throw Error('Choose a current library entry.')
    return record
  }
  let busy = false
  return async (op, arg, tab) => {
    if (busy) throw Error('Wait for the current library operation to finish.')
    busy = true
    try {
      if (op === 'list') return list()
      if (op === 'clear') {
        records.clear()
        ids.clear()
        state = { skipped: 0, limited: false }
        return list()
      }
      if (['pick', 'files', 'drop', 'vsts'].includes(op)) {
        const paths = op === 'drop' ? arg : op === 'vsts' ? pluginRoots() : await host.pick(op === 'pick')
        if (!Array.isArray(paths) || paths.length > maxItems) throw Error('Choose up to 5,000 files or folders.')
        if (!paths.length) return null
        state = await scan(records, paths, op === 'vsts')
        ids.clear()
        for (const row of records.values()) ids.set(row.item.id, row)
        return list()
      }
      if (op === 'organize') {
        if (!Array.isArray(arg) || arg.length > maxItems) throw Error('Choose library entries to copy.')
        return await organize([...new Set(arg)].map(lookup), host)
      }
      const record = lookup(arg)
      const path = await validate(record)
      if (op === 'reveal') return host.reveal(path)
      if (op === 'review' && record.item.kind === 'plugin') return await host.review(path)
      if (op === 'open' && record.item.kind !== 'plugin') return await host.openProject(path, tab)
      throw Error('This action is unavailable for the selected item.')
    } finally {
      busy = false
    }
  }
}
