import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, writeFile, readdir, rmdir, unlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { runtimeFor } from '../src/runtime.js'
const { archiveBytes, release, stageEngine, enginePath, engineInstalled, installEngine, removeEngine } =
  runtimeFor('win32_x64')
const archive = ['build-cache/llama.zip', '../llama.zip'].map((p) => resolve(p)).find(existsSync)
const skip = archive ? false : 'Run prepare.ps1 or supply the pinned llama.zip first.'
async function fixture(t) {
  const dir = await mkdtemp(resolve('.engine-test-'))
  t.after(async () => {
    await removeEngine(dir)
    await rmdir(dir)
  })
  return dir
}

test('engine installer checks size, SHA256, cancellation and destination before unpacking', async (t) => {
  const dir = await fixture(t)
  assert.throws(() => enginePath('../relative'), /absolute/)
  assert.equal(engineInstalled(dir), false)
  await assert.rejects(installEngine(dir, AbortSignal.abort()), { name: 'AbortError' })
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(null, { status: 302, headers: { location: 'https://untrusted.invalid/engine.zip' } }),
  )
  await assert.rejects(installEngine(dir), /destination/)
  globalThis.fetch.mock.mockImplementation(
    async () => new Response(Buffer.alloc(20), { headers: { 'content-length': '20' } }),
  )
  await assert.rejects(installEngine(dir), /size/)
  globalThis.fetch.mock.mockImplementation(async () => new Response(Buffer.alloc(archiveBytes)))
  await assert.rejects(installEngine(dir), /integrity/)
  globalThis.fetch.mock.mockImplementation(async () => new Response(Buffer.alloc(archiveBytes + 1)))
  await assert.rejects(installEngine(dir), /size/)
  assert.deepEqual(await readdir(dir), [])
})
test('removal refuses unrelated files and leaves project data alone', async (t) => {
  const dir = await fixture(t)
  const runtime = enginePath(dir)
  const unrelated = join(runtime, 'keep.txt')
  await mkdir(runtime)
  await writeFile(unrelated, 'saved')
  await assert.rejects(stageEngine('unused', dir), /unexpected files/)
  await assert.rejects(removeEngine(dir), /unexpected files/)
  assert.equal(await readFile(unrelated, 'utf8'), 'saved')
  await unlink(unrelated)
  await assert.rejects(stageEngine('unused', dir), /ownership/)
  assert.ok(existsSync(runtime))
  await removeEngine(dir)
  assert.equal(existsSync(runtime), false)
})

test(
  'stage only the verified runner and its dependencies, reject changed files and remove only the engine',
  { skip },
  async (t) => {
    const dir = await fixture(t)
    const sibling = join(dir, 'untouched.cure8')
    const progress = []
    await writeFile(sibling, 'project')
    t.after(async () => {
      if (existsSync(sibling)) await unlink(sibling)
    })
    const path = await stageEngine(archive, dir, undefined, (s) => progress.push(s))
    assert.equal(path, enginePath(dir))
    assert.equal(engineInstalled(dir), true)
    assert.ok(progress.includes('Downloading engine · 100%'))
    assert.ok(progress.some((line) => line.startsWith('Installing engine')))
    const files = await readdir(path)
    assert.equal(files.length, 25)
    assert.deepEqual(
      files.filter((name) => name.endsWith('.exe')),
      ['llama-server.exe'],
    )
    assert.ok(files.includes('llama-server-impl.dll') && files.includes('LICENSE-LLVM-OpenMP'))
    assert.match(await readFile(join(path, 'llama-LICENSE.txt'), 'utf8'), /MIT License/)
    const exe = join(path, 'llama-server.exe')
    const bytes = await readFile(exe)
    bytes[0] ^= 1
    await writeFile(exe, bytes)
    assert.equal(engineInstalled(dir), false)
    await assert.rejects(stageEngine(archive, dir, AbortSignal.abort()), { name: 'AbortError' })
    assert.deepEqual(await readFile(exe), bytes)
    await stageEngine(archive, dir)
    assert.equal(engineInstalled(dir), true)
    await removeEngine(dir)
    assert.equal(engineInstalled(dir), false)
    assert.equal(await readFile(sibling, 'utf8'), 'project')
    await unlink(sibling)
  },
)
test('cancellation during extraction discards the temporary folder', { skip }, async (t) => {
  const dir = await fixture(t)
  const ctrl = new AbortController()
  await assert.rejects(
    stageEngine(archive, dir, ctrl.signal, (s) => {
      if (s.startsWith('Installing')) ctrl.abort()
    }),
    { name: 'AbortError' },
  )
  assert.deepEqual(await readdir(dir), [])
})
test(
  'a pinned download redirected to GitHub asset storage installs without starting the binary',
  { skip },
  async (t) => {
    const dir = await fixture(t)
    const redirect = 'https://release-assets.githubusercontent.com/pinned-asset'
    const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(options.redirect, 'manual')
      if (url === redirect) return new Response(await readFile(archive))
      assert.equal(url, release)
      return new Response(null, { status: 302, headers: { location: redirect } })
    })
    await installEngine(dir)
    assert.equal(engineInstalled(dir), true)
    await installEngine(dir)
    assert.equal(mock.mock.callCount(), 2)
  },
)
