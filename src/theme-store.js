import { createHash } from 'node:crypto'
import { lstat, mkdir, readdir, unlink } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { atomic, readLimited } from './files.js'
import { normalizeTheme } from './theme.js'

const MiB = 1024 * 1024
const maxFile = 12 * MiB
const maxLibrary = 40 * MiB
const maxEntries = 256
const bundledFolder = fileURLToPath(new URL('../themes/', import.meta.url))

// Display names, including names from third-party theme files, never become paths.
function key(name) {
  if (typeof name !== 'string' || !name.trim()) throw Error('Name the theme first.')
  const id = createHash('sha256').update(name.trim().normalize('NFC').toLowerCase()).digest('hex')
  return 'theme-' + id + '.json'
}
function suggestion(name) {
  const clean = name
    .replace(/[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '_')
    .replace(/^[. ]+|[. ]+$/g, '')
  return !clean || /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(clean) ? 'My theme' : clean
}
function encode(theme, pretty = false) {
  const bytes = Buffer.from(JSON.stringify(theme, null, pretty ? 2 : 0) + '\n')
  if (bytes.length > maxFile) throw Error('Theme files must be 12 MiB or smaller.')
  return bytes
}
async function readTheme(file) {
  const source = await readLimited(file, maxFile)
  let raw
  try {
    raw = JSON.parse(source.toString('utf8').replace(/^\uFEFF/, ''))
  } catch {
    throw Error('The selected file is not valid theme JSON.')
  }
  return normalizeTheme(raw)
}
async function bundled() {
  const names = await readdir(bundledFolder).catch(() => [])
  const themes = []
  for (const name of names.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) {
    if (extname(name).toLowerCase() !== '.cure8theme') continue
    try {
      const path = join(bundledFolder, name)
      if ((await lstat(path)).isFile()) themes.push(await readTheme(path))
    } catch {
      // A missing or damaged bundled file leaves the other presets available.
    }
  }
  return themes
}

// The main process owns the pickers. No IPC argument supplies a path or a filesystem operation.
export function createThemeStore({ data, show, saveAs }) {
  const folder = join(data, 'Themes')
  const active = join(folder, 'active.json')
  async function directory() {
    await mkdir(folder, { recursive: true })
    const info = await lstat(folder)
    if (!info.isDirectory() || info.isSymbolicLink()) throw Error('Cannot use this theme folder.')
  }
  async function current() {
    try {
      const info = await lstat(active)
      if (info.isFile() && info.nlink === 1) return await readTheme(active)
    } catch {
      // First launch and a damaged active theme both fall back to the built-in appearance.
    }
    return null
  }
  async function library() {
    const list = []
    let size = 0
    for (const file of await readdir(folder)) {
      if (!/^theme-[a-f0-9]{64}\.json$/.test(file)) continue
      const path = join(folder, file)
      try {
        const info = await lstat(path)
        if (!info.isFile() || info.nlink !== 1 || info.size > maxFile) continue
        if (size + info.size > maxLibrary || list.length >= maxEntries) continue
        const theme = await readTheme(path)
        if (key(theme.name) !== file) continue
        list.push({ theme, file, bytes: info.size })
        size += info.size
      } catch {
        // A missing or invalid individual preset should not hide other usable themes.
      }
    }
    return list
  }
  function presets(list) {
    return list.map((entry) => entry.theme).sort((a, b) => a.name.localeCompare(b.name))
  }
  async function run(op, value) {
    if (op === 'bundled') return bundled()
    if (op === 'import') {
      const file = await show(['openFile'], 'cure8daw theme', ['cure8theme', 'json'])
      if (!file) return null
      if (!['.cure8theme', '.json'].includes(extname(file).toLowerCase()))
        throw Error('Choose a .cure8theme or .json file.')
      return readTheme(file)
    }
    if (op === 'export') {
      const theme = normalizeTheme(value)
      const file = await saveAs(suggestion(theme.name), 'cure8theme')
      if (!file) return false
      if (extname(file).toLowerCase() !== '.cure8theme') throw Error('Use the .cure8theme extension.')
      await atomic(file, encode(theme, true))
      return true
    }
    await directory()
    // At startup read just the active theme, avoiding other large embedded images.
    if (op === 'active') return current()
    if (op === 'load') return { active: await current(), saved: presets(await library()) }
    if (op === 'apply') {
      await atomic(active, encode(normalizeTheme(value)))
      return true
    }
    if (op !== 'save' && op !== 'delete') throw Error('Unknown theme action.')
    const theme = op === 'save' ? normalizeTheme(value) : null
    const file = key(theme ? theme.name : value)
    const previous = await library()
    const remaining = previous.filter((entry) => entry.file !== file)
    const path = join(folder, file)
    if (theme) {
      const bytes = encode(theme)
      if (
        remaining.length >= maxEntries ||
        remaining.reduce((n, e) => n + e.bytes, bytes.length) > maxLibrary
      )
        throw Error('Saved themes can use up to 40 MiB or 256 slots. Export and delete a theme to make room.')
      await atomic(path, bytes)
      remaining.push({ theme })
    } else if (remaining.length !== previous.length) await unlink(path)
    return presets(remaining)
  }
  // Preserve click order even if an apply with a large image precedes a tiny reset.
  let pending = Promise.resolve()
  return (op, value) => {
    const task = pending.then(() => run(op, value))
    // Avoid retaining a previous full library of embedded images in the main process.
    pending = task.then(
      () => {},
      () => {},
    )
    return task
  }
}
