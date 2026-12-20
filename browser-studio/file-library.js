import { classifyFile, libraryAction } from '../src/library-types.js'
import { download, run } from './io.js'

const maxItems = 10000,
  maxEntries = 50000,
  maxDepth = 24
const visible = (part) => part && !part.startsWith('.') && part !== '__MACOSX' && !/[\\/\0]/.test(part)
const directoryAllowed = (part, depth) =>
  (!depth && /^\.vst3?$/i.test(part)) ||
  (visible(part) && part !== 'node_modules' && !/\.(app|bundle|component|framework|pkg)$/i.test(part))
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

function choose(folder) {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    if (folder) input.webkitdirectory = true
    input.multiple = true
    input.hidden = true
    document.body.append(input)
    const finish = (files) => {
      input.remove()
      resolve(files)
    }
    input.onchange = () => finish(input.files.length ? input.files : null)
    input.oncancel = () => finish(null)
    try {
      if (input.showPicker) input.showPicker()
      else input.click()
    } catch (error) {
      input.remove()
      reject(error)
    }
  })
}

// The picker returns a flat FileList. A drop may instead contain directory
// entries. Collapse packages into one inventory row in both cases. Never
// enumerate a dropped plug-in package or read executable bytes during indexing.
async function scan(sources, records) {
  let checked = 0,
    skipped = 0,
    limited = false,
    stopped = false
  const bundles = new Set()
  const pending = []
  const flush = async () => {
    for (const result of await Promise.all(pending.splice(0))) {
      if (!result) {
        skipped++
        continue
      }
      const { file, name, relative, folder, type } = result
      if (!folder && (!(file instanceof File) || file.name !== name)) {
        skipped++
        continue
      }
      const id = crypto.randomUUID()
      const item = {
        id,
        name,
        relative,
        folder,
        ...type,
        size: file?.size ?? 0,
        modified: file?.lastModified ?? 0,
      }
      records.set(id, { item, file: type.kind === 'plugin' ? null : file })
    }
  }
  const queue = (source, parts, folder, type) => {
    const relative = parts.join('/')
    if (folder) {
      if (bundles.has(relative)) return
      bundles.add(relative)
    }
    const row = { name: parts.at(-1), relative, folder, type }
    if (folder || source instanceof File) pending.push({ ...row, file: folder ? null : source })
    else
      pending.push(
        new Promise((resolve, reject) => source.file(resolve, reject)).then(
          (file) => ({ ...row, file }),
          () => null,
        ),
      )
  }
  async function visit(entries, parent) {
    for (let i = 0; i < entries.length; i++) {
      if (stopped) return
      if (checked >= maxEntries || records.size + pending.length >= maxItems) {
        stopped = limited = true
        return
      }
      if (++checked % 256 === 0) await tick()
      if (pending.length >= 32) await flush()
      const entry = entries[i]
      if (!entry) continue
      const flat = entry instanceof File
      const parts =
        flat && entry.webkitRelativePath ? entry.webkitRelativePath.split('/') : [...parent, entry.name]
      if (parts.at(-1) !== entry.name || parts.join('/').length > 2048) {
        skipped++
        continue
      }
      if (flat && parts.length > 1) {
        // Only a picker path can contain an opaque ancestor. A hidden member
        // inside a bundle still represents the enclosing bundle.
        let handled = false
        for (let n = 0; n < Math.min(maxDepth, parts.length - 1); n++) {
          const part = parts[n]
          if (!directoryAllowed(part, n)) {
            handled = true
            break
          }
          const packageType = classifyFile(part, true)
          if (packageType) {
            queue(null, parts.slice(0, n + 1), true, packageType)
            handled = true
            break
          }
        }
        if (handled) continue
      }
      if (parts.length > maxDepth) {
        limited = true
        continue
      }
      const folder = !flat && entry.isDirectory === true
      if (folder ? !directoryAllowed(entry.name, parent.length) : !visible(entry.name)) continue
      const type = classifyFile(entry.name, folder)
      if (type) queue(entry, parts, folder, type)
      else if (folder) {
        try {
          const reader = entry.createReader()
          // A single callback can contain only a portion of the directory.
          while (!stopped) {
            const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject))
            if (!batch.length) break
            await visit(batch, parts)
          }
        } catch {
          skipped++
        }
      }
    }
  }
  await visit(sources, [])
  await flush()
  return { skipped, limited }
}

// File capabilities never leave this tab. Clearing the catalog drops all
// references held here, without discarding audio already added to a project.
export function browserLibrary(open, pick = choose) {
  const records = new Map()
  let busy = false,
    info = { skipped: 0, limited: false }
  const list = () => ({ ...info, items: Array.from(records.values(), (row) => ({ ...row.item })) })
  return async function library(op, arg, tabId) {
    if (op === 'list') return list()
    if (busy) throw Error('Wait for the library operation to finish.')
    busy = true
    try {
      if (op === 'clear') {
        records.clear()
        info = { skipped: 0, limited: false }
        return list()
      }
      if (['drop', 'pick', 'files'].includes(op)) {
        const sources = op === 'drop' ? arg : await pick(op === 'pick')
        if (!sources?.length) return null
        info = await scan(sources, records)
        return list()
      }
      if (op === 'open') {
        const row = records.get(arg)
        if (!row) throw Error('Choose those files again.')
        if (!row.file || libraryAction(row.item, {}, true) !== 'open')
          throw Error('Open native plug-ins and Logic projects in a compatible desktop app.')
        return await open(row.file, tabId)
      }
      if (op === 'organize') {
        if (!Array.isArray(arg) || arg.length > maxItems) throw Error('Choose files from Library.')
        const files = []
        for (const id of new Set(arg)) {
          const file = records.get(id)?.file
          if (file?.size) files.push(file)
        }
        if (files.length) {
          if (files.length > 512 || files.reduce((sum, file) => sum + file.size, 0) > 256 * 1024 * 1024)
            throw Error('Filter the list to 512 files totaling up to 256 MiB.')
          const zip = await run({ op: 'organize', files })
          download('CURE8 Library', 'zip', zip, 'application/zip')
        }
        return { copied: files.length, skipped: arg.length - files.length, failed: 0 }
      }
      throw Error('Choose files or a folder to search in this tab.')
    } finally {
      busy = false
    }
  }
}
