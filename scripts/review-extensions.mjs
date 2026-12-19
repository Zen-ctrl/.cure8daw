// Run from a trusted checkout. Never load modules, scripts or dependencies from the candidate.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFile, lstat, readFile, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { validateCatalog, validateExtension } from '../src/extensions/sdk.js'

const catalog = 'extensions/catalog.json'
const packages = 'extensions/packages'
const packageName = /^[a-z0-9-]{1,48}\.cure8ext$/
const dataPath = (name) =>
  name === catalog ||
  name.startsWith(packages + '/') ||
  name === 'extensions' ||
  name === packages ||
  name.startsWith(catalog + '/')

function check(ok, reason) {
  if (!ok) throw Error(reason)
}

// Compare complete snapshots, including file modes and deletions. NUL delimiters and a
// byte-preserving encoding avoid ambiguities in contributor-controlled file names.
function tree(root, sha) {
  check(/^[0-9a-f]{40}$/.test(sha), 'Expected a full commit SHA.')
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { maxBuffer: 32 * 1024 * 1024 })
  check(git('rev-parse', 'HEAD').toString().trim() === sha, 'Unexpected checkout revision.')
  const files = new Map()
  for (const row of git('ls-tree', '-rz', '--full-tree', 'HEAD').toString('latin1').split('\0')) {
    if (!row) continue
    const tab = row.indexOf('\t')
    files.set(row.slice(tab + 1), row.slice(0, tab))
  }
  return files
}

export function catalogChange(base, next) {
  const changed = [...new Set([...base.keys(), ...next.keys()])].filter((k) => base.get(k) !== next.get(k))
  if (!changed.some(dataPath)) return false
  check(
    changed.every(
      (k) =>
        k === catalog || (k.startsWith(packages + '/') && packageName.test(k.slice(packages.length + 1))),
    ),
    'Submit catalog packages separately from code, documentation and other changes.',
  )
  return true
}

async function directory(path) {
  const info = await lstat(path)
  check(info.isDirectory() && !info.isSymbolicLink(), 'Expected a real directory.')
}

// Check JSON grammar first, then inspect every object key before accepting the parsed result.
// Decode keys so escaped and literal spellings of the same field cannot coexist.
function parse(bytes) {
  check(!bytes.includes(13), 'Use LF line endings.')
  let source, value
  try {
    source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    value = JSON.parse(source)
  } catch {
    throw Error('Expected valid UTF-8 JSON without a byte order mark.')
  }
  const objects = []
  for (const [token] of source.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
    if (token === '{') objects.push(new Set())
    else if (token === '}') objects.pop()
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0, -1))
      const keys = objects.at(-1)
      check(!keys.has(key), 'Duplicate JSON key.')
      keys.add(key)
    }
  }
  return value
}

async function dataFile(root, name, limit, files) {
  const path = join(root, name)
  const info = await lstat(path)
  check(
    info.isFile() && !info.isSymbolicLink() && info.nlink === 1 && !(info.mode & 0o111),
    'Only ordinary, non-executable, unlinked files are allowed.',
  )
  check(info.size <= limit, 'File exceeds the size limit.')
  const bytes = await readFile(path)
  check(bytes.length === info.size, 'File changed during review.')
  if (files) {
    // Verify that checkout conversion or attributes did not change Git's raw bytes.
    const oid = createHash('sha1')
      .update('blob ' + bytes.length + '\0')
      .update(bytes)
      .digest('hex')
    check(files.get(name) === '100644 blob ' + oid, 'Expected unchanged bytes from a regular Git blob.')
  }
  return bytes
}

function newer(version, previous) {
  const before = previous.split('.').map(Number)
  const after = version.split('.').map(Number)
  const difference = after.findIndex((n, i) => n !== before[i])
  return difference >= 0 && after[difference] > before[difference]
}

export async function reviewCatalog(root, previous = [], files) {
  await directory(root)
  await directory(join(root, 'extensions'))
  await directory(join(root, packages))
  const names = (await readdir(join(root, packages))).sort()
  check(names.length <= 256 && names.every((name) => packageName.test(name)), 'Invalid package directory.')
  if (files) {
    const expected = new Set([catalog, ...names.map((name) => packages + '/' + name)])
    for (const [name, object] of files)
      if (dataPath(name))
        check(expected.has(name) && object.startsWith('100644 blob '), 'Unexpected Git path or mode.')
  }
  const index = await dataFile(root, catalog, 256 * 1024, files)
  validateCatalog(parse(index))
  const extensions = []
  for (const name of names) {
    const bytes = await dataFile(root, packages + '/' + name, 32 * 1024, files)
    const { id, name: title, version, author, description, category } = validateExtension(parse(bytes))
    check(name === id + '.cure8ext', 'Package ID must match the file name.')
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const prior = previous.find((entry) => entry.id === id)
    if (prior && prior.sha256 !== sha256)
      check(newer(version, prior.version), 'Increase the version for ' + id + ' above ' + prior.version + '.')
    extensions.push({ id, name: title, version, author, description, category, sha256 })
  }
  const expected = JSON.stringify({ schema: 1, extensions }, null, 2) + '\n'
  check(index.equals(Buffer.from(expected)), 'Catalog mismatch. Regenerate with node extensions/catalog.mjs.')
  return extensions
}

async function main() {
  const { REVIEW_BASE, REVIEW_SHA, GITHUB_OUTPUT } = process.env
  let entries
  if (process.argv[2] === '--pr') {
    const base = tree('trusted', REVIEW_BASE)
    const next = tree('candidate', REVIEW_SHA)
    if (!catalogChange(base, next)) {
      await appendFile(GITHUB_OUTPUT, 'scan=false\n')
      console.log('No catalog data changed.')
      return
    }
    const previous = await reviewCatalog('trusted', [], base)
    entries = await reviewCatalog('candidate', previous, next)
  } else {
    check(process.argv.length === 2, 'Usage: node scripts/review-extensions.mjs')
    const root = resolve('.')
    entries = await reviewCatalog(root, [], REVIEW_SHA ? tree(root, REVIEW_SHA) : undefined)
  }
  console.log('Verified ' + entries.length + ' packages and their catalog.')
  if (GITHUB_OUTPUT) await appendFile(GITHUB_OUTPUT, 'scan=true\ncount=' + (entries.length + 1) + '\n')
}

if (import.meta.main) await main()
