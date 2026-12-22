import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { desktopAudioExporter } from '../src/audio-exports-desktop.js'
import { browserAudioExporter } from '../browser-studio/audio-downloads.js'

const utf8 = (s) => new TextEncoder().encode(s)
const ogg = (packet) => utf8('OggS' + '\0'.repeat(22) + '\x01' + String.fromCharCode(packet.length) + packet)
const headers = {
  wav: utf8('RIFF1234WAVEfmt '),
  aiff: utf8('FORM1234AIFFCOMM'),
  mp3: utf8('ID3' + '\0'.repeat(12)),
  flac: utf8('fLaC' + '\0'.repeat(12)),
  ogg: ogg('\x01vorbis'),
  opus: ogg('OpusHead'),
  aac: Uint8Array.of(255, 241, 80, 128, 4, 95, 252, 0, 0, 0, 0, 0),
}
const request = { name: 'Mix', format: 'wav', bytes: headers.wav }

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'cure8-converted-'))
  t.after(async () => {
    assert.equal(dirname(root), tmpdir())
    await rm(root, { recursive: true, force: true })
  })
  const folder = join(root, 'Music')
  await mkdir(folder)
  const save = desktopAudioExporter({
    saveAs: (stem, format) => join(folder, stem + '.' + format),
    chooseFolder: () => folder,
  })
  return { root, folder, save }
}

test('Both hosts reject unsupported containers and validate each audio header before saving', async () => {
  const calls = []
  const save = browserAudioExporter({
    download(leaf, format, bytes, type) {
      calls.push(leaf)
      assert.equal(leaf, 'CURE8 COM¹.' + format)
      assert.match(type, /^audio\//)
      assert.deepEqual(bytes, headers[format])
      return leaf
    },
  })
  for (const [format, bytes] of Object.entries(headers)) {
    await save('single', { name: 'COM¹', format, bytes: bytes.buffer })
    await assert.rejects(save('single', { name: 'bad', format, bytes: new Uint8Array(45) }), /Invalid audio/)
  }
  for (const format of ['__proto__', 'dll', 'mp3.exe', 'wav.exe', ['wav']])
    await assert.rejects(save('single', { ...request, format }), /Invalid audio/)
  await assert.rejects(save('single', { ...request, format: 'opus', bytes: headers.ogg }), /Invalid audio/)
  await assert.rejects(save('single', { ...request, format: 'mp3', bytes: headers.aac }), /Invalid audio/)
  assert.equal(calls.length, 7)
})

test('Desktop saves use the native dialog selection only, with no implicit overwrites', async (t) => {
  const { folder, save } = await fixture(t)
  const source = join(folder, 'Mix.wav')
  await writeFile(source, 'original')
  assert.equal(await save('single', { ...request, name: 'Mix.WAV' }), 'Mix (2).wav')
  const batch = await save('begin', { count: 3 })
  const { id } = batch
  assert.equal(batch.kind, 'folder')
  assert.deepEqual(Object.keys(batch).sort(), ['id', 'kind'])
  for (const i of [3, 4]) {
    const name = await save('add', { ...request, id, path: './do-not-use' })
    assert.equal(name, 'Mix (' + i + ').wav')
    assert.deepEqual(await readFile(join(folder, name)), Buffer.from(headers.wav))
  }
  assert.equal(await save('add', { ...request, id, name: '../../\u202eCON' }), 'CURE8 CON.wav')
  await assert.rejects(save('add', { ...request, id }), /No more files/)
  assert.deepEqual(await save('finish', { id }), { count: 3, download: null })
  assert.equal(await readFile(source, 'utf8'), 'original')
  assert.equal((await readdir(folder)).length, 5)
  await assert.rejects(save('add', { ...request, id }), /Start a new/)
})

test('A folder replaced between the chooser and a batch write does not receive the output', async (t) => {
  const { folder, save, root } = await fixture(t)
  const { id } = await save('begin', { count: 2 })
  await save('add', { ...request, id })
  await rename(folder, join(root, 'Original'))
  await mkdir(folder)
  await assert.rejects(save('add', { ...request, id }), /folder changed/)
  assert.deepEqual(await save('finish', { id }), { count: 1, download: null })
  assert.deepEqual(await readdir(folder), [])
})

test('Canceled or overlapping pickers, invalid counts and mismatched sessions grant no new writes', async () => {
  const gate = Promise.withResolvers()
  let picks = 0
  const save = desktopAudioExporter({
    saveAs: () => null,
    chooseFolder() {
      picks++
      return gate.promise
    },
  })
  for (const count of [0, -2, 501, 2.5, NaN, '1'])
    await assert.rejects(save('begin', { count }), /1 to 500/)
  assert.equal(await save('single', request), null)
  const pending = save('begin', { count: 1 })
  await assert.rejects(save('begin', { count: 1 }), /Wait for/)
  gate.resolve(null)
  assert.equal(await pending, null)
  assert.equal(picks, 1)
  await assert.rejects(save('add', request), /Start a new/)
  const web = browserAudioExporter({ download: assert.fail, run: assert.fail })
  const { id } = await web('begin', { count: 2 })
  await assert.rejects(web('begin', { count: 2 }), /Finish/)
  await assert.rejects(web('add', { id: 'not-the-id', ...request }), /Start a new/)
  await web('add', { id, ...request })
  await web('discard', { id })
  await assert.rejects(web('finish', { id }), /Start a new/)
  const empty = await web('begin', { count: 1 })
  assert.deepEqual(await web('finish', empty), { count: 0, download: null })
})
