import { pickFile, download } from './io.js'
import { normalizeTheme } from '../src/theme.js'
import { validateCatalog, validateExtension } from '../src/extensions/sdk.js'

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
async function library(key, update) {
  const tx = (await db()).transaction('library', update ? 'readwrite' : 'readonly')
  const store = tx.objectStore('library')
  return new Promise((resolve, reject) => {
    let value
    const request = store.get(key)
    request.onsuccess = () => {
      try {
        value = request.result ?? (key === 'active' ? null : [])
        if (!update) return
        value = update(value)
        const size = new Blob([JSON.stringify(value)]).size
        if (value?.length > 128 || size > (key === 'tools' ? 4 : 40) * 1024 * 1024)
          throw Error('Library full. Export and remove an older item first.')
        store.put(value, key)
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
  if (op === 'list')
    return (await library('tools')).map((row) => ({ ...row, pkg: validateExtension(row.pkg) }))
  if (!['install', 'toggle', 'remove'].includes(op)) throw Error('Unknown tool action.')
  return library('tools', (rows) => {
    const prior = rows.find((row) => row.pkg.id === arg.id)
    if ((prior?.digest ?? null) !== arg.expected || (!prior && op !== 'install'))
      throw Error('Tool changed. Reopen Extensions to review it.')
    const rest = rows.filter((row) => row !== prior)
    if (op === 'remove') return rest
    const pkg = validateExtension(op === 'install' ? arg.pkg : prior.pkg)
    if (pkg.id !== arg.id) throw Error('Tool ID mismatch.')
    const enabled = op === 'install' || !prior.enabled
    return [...rest, { pkg, enabled, digest: crypto.randomUUID() }]
  })
}
