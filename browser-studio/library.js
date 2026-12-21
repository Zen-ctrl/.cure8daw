import { pickFile, download } from './io.js'
import { normalizeTheme } from '../src/theme.js'
import { validateCatalog, validateExtension } from '../src/extensions/sdk.js'
import { includedPackages, addMissing } from '../src/extensions/included.js'

let database
function db() {
  return (database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('cure8-library', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('library')
    request.onerror = () => reject(Error('Allow local storage to save themes and tools.'))
    request.onsuccess = () => resolve(request.result)
  }))
}

// Check the version and commit the edit inside one transaction, including
// when another editor window is open. The audio engine never waits on this.
async function library(key, update, once, restore = false) {
  const tx = (await db()).transaction('library', update ? 'readwrite' : 'readonly')
  const store = tx.objectStore('library')
  return new Promise((resolve, reject) => {
    let value
    // When two windows start together, the second transaction sees the
    // committed marker. A concurrent removal must never be undone on boot.
    const marker = once && store.get(once)
    const request = store.get(key)
    request.onsuccess = () => {
      try {
        value = request.result ?? (key === 'active' ? null : [])
        if (!update || (!restore && marker?.result === true)) return
        value = update(value)
        const size = new Blob([JSON.stringify(value)]).size
        if (value?.length > 128 || size > (key === 'tools' ? 4 : 40) * 1024 * 1024)
          throw Error('Library full. Export and remove an older item first.')
        store.put(value, key)
        if (once) store.put(true, once)
      } catch (error) {
        reject(error)
        tx.abort()
      }
    }
    tx.oncomplete = () => resolve(value)
    tx.onabort = () => reject(tx.error ?? Error('Library update failed.'))
  })
}

async function readFile(format, limit, validate) {
  const file = await pickFile('.' + format + ',.json')
  if (!file) return null
  if (!file.size || file.size > limit) throw Error('Choose a smaller, nonempty file.')
  const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
  return validate(JSON.parse(text))
}

export async function themes(op, arg) {
  if (op === 'active') return library('active')
  if (op === 'bundled') return (await import('./builtins.js')).themes.map(normalizeTheme)
  if (op === 'load') return { active: await library('active'), saved: await library('saved') }
  if (op === 'import') return readFile('cure8theme', 12 * 1024 * 1024, normalizeTheme)
  if (op === 'export') return download(arg.name, 'cure8theme', JSON.stringify(normalizeTheme(arg)))
  if (op === 'apply') return library('active', () => normalizeTheme(arg))
  if (op === 'save' || op === 'delete') {
    const item = op === 'save' ? normalizeTheme(arg) : null
    const name = (item?.name ?? arg).trim().toLowerCase()
    return library('saved', (rows) => {
      const rest = rows.filter((t) => t.name.toLowerCase() !== name)
      return item ? [item, ...rest] : rest
    })
  }
  throw Error('Unknown theme action.')
}

const migration = 'extension-defaults-v1'
let migrated = false
function cleanTools(rows) {
  if (!Array.isArray(rows) || rows.length > 128) throw Error('Invalid extension library.')
  const ids = new Set()
  return rows.map(({ pkg, enabled, digest }) => {
    const item = validateExtension(pkg)
    if (ids.has(item.id) || typeof enabled !== 'boolean' || typeof digest !== 'string')
      throw Error('Invalid extension library entry.')
    ids.add(item.id)
    return { pkg: item, enabled, digest }
  })
}
async function provision(restore) {
  if (!migrated) migrated = (await library(migration)) === true
  if (migrated && !restore) return
  const { extensions } = await import('./builtins.js')
  const packages = await includedPackages(
    (id) => extensions.find((pkg) => pkg.id === id),
    async (text) => {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
    },
  )
  await library(
    'tools',
    (rows) => addMissing(cleanTools(rows), packages, () => crypto.randomUUID()),
    migration,
    restore,
  )
  migrated = true
}
export async function extensions(op, arg) {
  if (op === 'catalog' || op === 'bundled' || op === 'get') {
    const data = await import('./builtins.js')
    const entries = validateCatalog(data.catalog).extensions
    if (op !== 'get') return { entries, online: false }
    // The build binds these exact packages to the digests in the catalog.
    if (!entries.some((e) => e.id === arg.id && e.sha256 === arg.sha256))
      throw Error('This listing has changed. Reopen Extensions.')
    return validateExtension(data.extensions.find((e) => e.id === arg.id))
  }
  if (op === 'import') return readFile('cure8ext', 32768, validateExtension)
  if (op === 'export') return download(arg.pkg.id, 'cure8ext', JSON.stringify(validateExtension(arg.pkg)))
  if (!['list', 'restore', 'install', 'toggle', 'remove'].includes(op)) throw Error('Unknown tool action.')
  await provision(op === 'restore')
  if (op === 'list' || op === 'restore') return cleanTools(await library('tools'))
  return library('tools', (items) => {
    const rows = cleanTools(items)
    const prior = rows.find((row) => row.pkg.id === arg.id)
    if ((prior?.digest ?? null) !== arg.expected || (!prior && op !== 'install'))
      throw Error('Tool changed. Reopen Extensions to review it.')
    const rest = rows.filter((row) => row !== prior)
    if (op === 'remove') return rest
    const pkg = validateExtension(op === 'install' ? arg.pkg : prior.pkg)
    if (pkg.id !== arg.id) throw Error('Tool ID mismatch.')
    const enabled = op === 'install' ? (prior?.enabled ?? true) : !prior.enabled
    return [...rest, { pkg, enabled, digest: crypto.randomUUID() }]
  })
}
