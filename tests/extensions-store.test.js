import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createExtensionStore } from '../src/extensions/store.js'
import { previewExtension } from '../src/extensions/runtime.js'
import { demo } from '../src/music.js'

const file = new URL('../extensions/included/packages/answer-back.cure8ext', import.meta.url)
const bytes = await readFile(file)
const index = JSON.parse(await readFile(new URL('../extensions/included/catalog.json', import.meta.url)))
const entry = index.extensions.find((e) => e.id === 'answer-back')
const pkg = JSON.parse(bytes)
async function setup(
  t,
  request = () => {
    throw Error('Unexpected network request')
  },
) {
  const data = await mkdtemp(join(tmpdir(), 'cure8-extension-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  const selected = join(data, 'tool.cure8ext')
  const options = { data, show: async () => selected, saveAs: async () => selected, request }
  return { data, selected, options, run: createExtensionStore(options) }
}
test('desktop builds package only the curated offline set, independently of catalog submissions', async (t) => {
  const settings = JSON.parse(await readFile(new URL('../build-settings.json', import.meta.url)))
  assert.deepEqual(settings.files.filter((path) => path.startsWith('extensions/')), [
    'extensions/included/catalog.json',
    'extensions/included/packages/*.cure8ext',
  ])
  const { run } = await setup(t)
  const { entries } = await run('catalog')
  assert.deepEqual(entries, index.extensions)
  for (const tool of entries) assert.equal((await run('get', tool)).id, tool.id)
})
test('offline packs, import and export require an explicit install and preserve exact music data', async (t) => {
  const { selected, run } = await setup(t)
  assert.equal((await run('catalog')).online, false)
  assert.deepEqual(await run('get', entry), pkg)
  await run('export', { pkg })
  assert.deepEqual(await run('import'), pkg)
  assert.deepEqual(await run('list'), [])
  await writeFile(selected, Buffer.alloc(32769))
  await assert.rejects(run('import'), /32 KiB/)
  await writeFile(selected, JSON.stringify({ ...pkg, commands: [{ action: 'record' }] }))
  await assert.rejects(run('import'), /Unsupported/)
  await assert.rejects(run('install', { pkg: { ...pkg, code: 'run' }, expected: null }))
  assert.deepEqual(await run('list'), [])
})
test('replacements require the reviewed version and never enable a disabled tool silently', async (t) => {
  const { run, options } = await setup(t)
  const [first] = await run('install', { pkg, expected: null })
  assert.equal(first.enabled, true)
  const target = { id: pkg.id, expected: first.digest }
  await run('toggle', target)
  const newer = { ...pkg, version: '1.1.0', name: 'Revision two' }
  const [one, two] = await Promise.allSettled([
    run('install', { pkg: newer, ...target }),
    run('remove', target),
  ])
  assert.equal(one.status, 'fulfilled')
  assert.equal(two.status, 'rejected')
  const next = createExtensionStore(options)
  const [current] = await next('list')
  assert.equal(current.enabled, false)
  assert.deepEqual(current.pkg, newer)
  await assert.rejects(next('install', { pkg, expected: null }))
  await next('remove', { id: pkg.id, expected: current.digest })
  assert.deepEqual(await run('list'), [])
})
test('catalog pins package bytes and metadata and can always return to bundled tools', async (t) => {
  let payload = bytes
  const calls = []
  let current = index
  const { run } = await setup(t, async (url, opts) => {
    calls.push(url)
    assert.ok(url.startsWith('https://raw.githubusercontent.com/Zen-ctrl/.cure8daw/extensions-approved/extensions/'))
    assert.equal(opts.redirect, 'error')
    assert.equal(opts.credentials, 'omit')
    return new Response(url.endsWith('catalog.json') ? JSON.stringify(current) : payload)
  })
  assert.equal((await run('refresh')).online, true)
  await assert.rejects(run('get', { ...entry, id: '../bad' }), /changed/)
  assert.equal(calls.length, 1)
  assert.deepEqual(await run('get', entry), pkg)
  payload = Buffer.concat([bytes, Buffer.from(' ')])
  await assert.rejects(run('get', entry), /differs/)
  payload = Buffer.alloc(33000)
  await assert.rejects(run('get', entry), /limit/)
  payload = bytes
  current = { schema: 1, extensions: [{ ...entry, name: 'Another name' }] }
  await run('refresh')
  await assert.rejects(run('get', entry), /details/)
  current = { schema: 1, extensions: [{ ...entry, id: '../bad' }] }
  await assert.rejects(run('refresh'))
  assert.equal((await run('catalog')).entries[0].name, 'Another name')
  assert.equal((await run('bundled')).online, false)
  assert.deepEqual(await run('get', entry), pkg)
})
test('failed and randomly varied previews never change the original notes', async () => {
  const state = { p: demo(), t: 0, c: 0, arm: -1, n: -1 }
  const before = structuredClone(state.p)
  const edit = previewExtension(state, pkg, { shift: 7 }, 0)
  assert.equal(edit.labels.length, 3)
  assert.equal(edit.p.tracks[0].clips.length, before.tracks[0].clips.length + 1)
  const variation = previewExtension(
    state,
    { ...pkg, controls: [], commands: [{ action: 'humanize' }] },
    {},
    0,
  )
  assert.notDeepEqual(variation.p.tracks[0].clips[0].notes, before.tracks[0].clips[0].notes)
  const empty = { ...state, c: 999 }
  assert.throws(() =>
    previewExtension(
      empty,
      { ...pkg, controls: [], commands: [{ action: 'volume', value: -3 }, { action: 'reverse' }] },
      {},
      0,
    ),
  )
  const audio = { ...state, p: structuredClone(state.p) }
  audio.p.tracks[0].clips[0].notes = []
  const level = audio.p.tracks[0].volume
  assert.throws(
    () =>
      previewExtension(
        audio,
        { ...pkg, controls: [], commands: [{ action: 'volume', value: -3 }, { action: 'reverse' }] },
        {},
        0,
      ),
    /MIDI clip/,
  )
  assert.equal(audio.p.tracks[0].volume, level)
  assert.deepEqual(state.p, before)
})
