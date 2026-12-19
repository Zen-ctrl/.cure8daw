// Regenerate with: node extensions/catalog.mjs
import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { validateCatalog, validateExtension } from '../src/extensions/sdk.js'

const directory = new URL('./packages/', import.meta.url)
const output = new URL('./catalog.json', import.meta.url)
const check = process.argv[2] === '--check'
if (process.argv.length > (check ? 3 : 2)) throw Error('Usage: node extensions/catalog.mjs [--check]')

const entries = await readdir(directory, { withFileTypes: true })
const extensions = []
for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
  try {
    if (!entry.isFile() || !/^[a-z0-9-]+\.cure8ext$/.test(entry.name))
      throw Error('Only regular <id>.cure8ext files belong in packages/.')
    const bytes = await readFile(new URL(entry.name, directory))
    if (bytes.length > 32 * 1024) throw Error('Package exceeds 32 KiB.')
    if (bytes.includes(13)) throw Error('Use LF line endings.')
    const json = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    const { id, name, version, author, description, category } = validateExtension(JSON.parse(json))
    if (entry.name !== id + '.cure8ext') throw Error('Filename must match the extension ID.')
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    extensions.push({ id, name, version, author, description, category, sha256 })
  } catch (error) {
    throw Error(entry.name + ' · ' + error.message)
  }
}
const json = JSON.stringify(validateCatalog({ schema: 1, extensions }), null, 2) + '\n'
if (Buffer.byteLength(json) > 256 * 1024) throw Error('Catalog exceeds 256 KiB.')
if (check) {
  if ((await readFile(output, 'utf8')) !== json)
    throw Error('Catalog out of date. Run node extensions/catalog.mjs.')
} else await writeFile(output, json)
console.log((check ? 'Checked ' : 'Indexed ') + extensions.length + ' CURE8 extensions.')
