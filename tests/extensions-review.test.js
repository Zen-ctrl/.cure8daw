import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { chmod, link, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { catalogChange, reviewCatalog } from '../scripts/review-extensions.mjs'

const catalog = 'extensions/catalog.json'
const tool = 'extensions/packages/answer-back.cure8ext'
const source = await readFile(new URL('../' + tool, import.meta.url))
const item = JSON.parse(source)

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'cure8-review-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'extensions/packages'), { recursive: true })
  const update = async (bytes) => {
    const { id, name, version, author, description, category } = JSON.parse(bytes)
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const extensions = [{ id, name, version, author, description, category, sha256 }]
    await writeFile(join(root, tool), bytes)
    await writeFile(join(root, catalog), JSON.stringify({ schema: 1, extensions }, null, 2) + '\n')
    return extensions
  }
  const previous = await update(source)
  return { root, previous, update }
}

test('catalog PRs cannot include code, workflow edits, extra folders or unrelated deletions', () => {
  const base = new Map([['README.md', 'old']])
  assert.equal(catalogChange(base, new Map([['README.md', 'new']])), false)
  const next = new Map([...base, [tool, 'new'], [catalog, 'index']])
  assert.equal(catalogChange(base, next), true)
  for (const key of [
    'extensions',
    'extensions/packages',
    'extensions/packages/../other.cure8ext',
    'extensions/packages/setup.js',
    'src/main.js',
    '.github/workflows/extensions.yml',
  ])
    assert.throws(() => catalogChange(base, new Map([...next, [key, 'new']])))
  next.delete('README.md')
  assert.throws(() => catalogChange(base, next))
})

test('changed package bytes require a strict numeric version increase and an exact catalog', async (t) => {
  const { root, previous, update } = await fixture(t)
  assert.deepEqual(await reviewCatalog(root, previous), previous)
  await update(JSON.stringify({ ...item, name: 'Edited' }))
  await assert.rejects(reviewCatalog(root, previous), /Increase the version/)
  await update(JSON.stringify({ ...item, version: '1.1.0' }))
  await assert.rejects(reviewCatalog(root, [{ ...previous[0], version: '1.10.0' }]), /Increase the version/)
  await reviewCatalog(root, previous)
  await writeFile(join(root, tool), source)
  await assert.rejects(reviewCatalog(root), /Catalog mismatch/)
})

test('only original Git blobs with regular modes and a matching working tree pass', async (t) => {
  const { root } = await fixture(t)
  const files = new Map()
  for (const path of [catalog, tool]) {
    const bytes = await readFile(join(root, path))
    const hash = createHash('sha1')
      .update('blob ' + bytes.length + '\0')
      .update(bytes)
      .digest('hex')
    files.set(path, '100644 blob ' + hash)
  }
  await reviewCatalog(root, [], files)
  for (const mode of ['160000 commit ', '100755 blob ', '120000 blob ', '100644 blob '])
    await assert.rejects(reviewCatalog(root, [], new Map([...files, [tool, mode + '0'.repeat(40)]])))
})

test('rejects duplicate decoded fields, malformed UTF-8, oversized files and scripts', async (t) => {
  const { root } = await fixture(t)
  const text = source.toString()
  for (const bytes of [
    text.replace('"action"', '"\\u0061ction":"drums","action"'),
    text.replace('"name"', '"name":"Extra","name"'),
    Buffer.from([0xff, 0xff]),
    Buffer.alloc(32769),
    JSON.stringify({ ...item, script: 'example' }),
  ]) {
    await writeFile(join(root, tool), bytes)
    await assert.rejects(reviewCatalog(root), /Duplicate JSON|UTF-8|size limit|Unexpected field/)
  }
})

test('rejects linked parents, hard links and executable package files', async (t) => {
  const { root } = await fixture(t)
  const file = join(root, tool)
  if (process.platform !== 'win32') {
    await chmod(file, 0o755)
    await assert.rejects(reviewCatalog(root), /non-executable/)
    await chmod(file, 0o644)
  }
  await link(file, join(root, 'copy'))
  await assert.rejects(reviewCatalog(root), /unlinked/)
  await rename(join(root, 'extensions'), join(root, 'moved'))
  await symlink(join(root, 'moved'), join(root, 'extensions'), 'junction')
  await assert.rejects(reviewCatalog(root), /real directory/)
})
