import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import assets from '../src/ai-assets.json' with { type: 'json' }
import { install as installModel, installed, optional, remove } from '../src/models.js'

test('model installer uses the same revision and filenames as the packaging manifest', async (t) => {
  const { small, large } = assets.models
  assert.equal(small.files[0].name, 'Qwen3-0.6B-Q8_0.gguf')
  assert.equal(large.files.length, 2)
  assert.equal(optional, large.files[0].name)
  const root = await mkdtemp(join(tmpdir(), 'cure8-models-'))
  const files = [...small.files, ...large.files]
  const saved = structuredClone(files)
  t.after(async () => {
    files.forEach((file, i) => Object.assign(file, saved[i]))
    await rm(root, { recursive: true, force: true })
  })
  // Supply tiny synthetic shards without ever contacting a real model host.
  const payloads = new Map()
  for (const file of files) {
    const payload = Buffer.from('test ' + file.name)
    file.bytes = payload.length
    file.sha256 = createHash('sha256').update(payload).digest('hex')
    payloads.set(file.url + '?download=true', payload)
  }
  const signal = new AbortController().signal
  const free = async () => ({ bavail: 8_000_000, bsize: 1024 })
  const install = (dir, large, signal, progress) => installModel(dir, large, signal, progress, free)
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.signal, signal)
    assert.match(url, /^https:\/\/huggingface\.co\/(?:Qwen|unsloth)\/[^/]+\/resolve\/[a-f0-9]{40}\//)
    assert.ok(payloads.has(url))
    return new Response(payloads.get(url))
  })
  await assert.rejects(
    installModel(root, false, signal, undefined, async () => ({ bavail: 0, bsize: 1024 })),
    /Free at least/,
  )
  assert.equal(globalThis.fetch.mock.callCount(), 0)
  for (const big of [false, true]) {
    const set = big ? large : small
    const first = await install(root, big, signal, () => {})
    assert.equal(first, join(root, set.files[0].name))
    assert.equal(installed(root, big), true)
    for (const file of set.files)
      assert.deepEqual(await readFile(join(root, file.name)), payloads.get(file.url + '?download=true'))
    await remove(root, big)
    assert.equal(installed(root, big), false)
  }
  const savedHash = large.files[1].sha256
  large.files[1].sha256 = '0'.repeat(64)
  await assert.rejects(
    install(root, true, signal, () => {}),
    /integrity/,
  )
  assert.deepEqual(await readdir(root), [])
  const existing = join(root, large.files[0].name)
  await writeFile(existing, 'old model')
  await assert.rejects(install(root, true, signal), /integrity/)
  assert.equal(await readFile(existing, 'utf8'), 'old model')
  large.files[1].sha256 = savedHash
  // An invalid second destination must roll back a completed first rename.
  await mkdir(join(root, large.files[1].name))
  await assert.rejects(install(root, true, signal), /destination/)
  assert.equal(await readFile(existing, 'utf8'), 'old model')
  assert.equal((await readdir(root)).length, 2)
  await assert.rejects(install(root, false, AbortSignal.abort()), { name: 'AbortError' })
  globalThis.fetch.mock.mockImplementation(async () => Response.redirect('https://untrustedhf.co/test'))
  await assert.rejects(install(root, false, signal), /destination/)
  assert.equal((await readdir(root)).length, 2)
})
