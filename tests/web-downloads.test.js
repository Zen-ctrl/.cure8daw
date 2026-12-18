import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { link, mkdtemp, realpath, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises'
import { join, basename, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { createDownloads } from '../src/web/downloads.js'
import { Documents } from '../src/documents.js'
import { wav } from '../src/sound.js'
import { exportMidi, importProject } from '../src/imports/index.js'

const audioExt = ['wav', 'mp3', 'flac', 'ogg', 'opus', 'webm', 'm4a', 'aac', 'aif', 'aiff', 'aifc']
const samples = Buffer.from(
  wav({
    sampleRate: 44100,
    numberOfChannels: 1,
    length: 8,
    getChannelData: () => [0, 0.2, 0, -0.2, 0, 0.2, 0, -0.2],
  }),
)
const notes = exportMidi({
  bpm: 124,
  tracks: [
    {
      name: 'Rhodes',
      instrument: 'piano',
      clips: [{ duration: 4, notes: [{ pitch: 64, start: 0.5, duration: 1, velocity: 0.8 }] }],
    },
  ],
})
const web = 'https://samples.example.com/kits'

class Transfer extends EventEmitter {
  constructor(name, options) {
    super()
    this.name = name
    this.received = 0
    Object.assign(this, options)
  }
  getFilename() {
    return this.name
  }
  getMimeType() {
    return this.mime ?? 'application/octet-stream'
  }
  getURL() {
    return this.url ?? web
  }
  getURLChain() {
    return this.chain ?? [this.getURL()]
  }
  getTotalBytes() {
    return this.total ?? 0
  }
  getReceivedBytes() {
    return this.received
  }
  setSavePath(file) {
    this.file = file
  }
  getSavePath() {
    return this.file
  }
  cancel() {
    this.cancelled = true
    this.emit('done', {}, 'cancelled')
  }
  progress(count) {
    this.received = count
    this.emit('updated', {}, 'progressing')
  }
  async complete(bytes) {
    await writeFile(this.file, bytes, { flag: 'wx' })
    this.progress(bytes.length)
    // Await cleanup as well as publication, including failed content checks.
    await Promise.all(this.rawListeners('done').map((callback) => callback.call(this, {}, 'completed')))
  }
}

async function setup(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'cure8-web-')))
  const session = new EventEmitter()
  const documents = new Documents(root)
  documents.create('second')
  const messages = []
  const parsed = []
  const downloads = createDownloads({
    root,
    session,
    audioExt,
    documents,
    owner: (contents) => contents?.tab,
    notify: (tab, message) => messages.push([tab, message]),
    parse: async (path) => {
      parsed.push(path)
      return importProject(path)
    },
  })
  const request = (name, options = {}, tab = 'home') => {
    const item = new Transfer(name, options)
    session.emit(
      'will-download',
      {
        preventDefault() {
          item.blocked = true
        },
      },
      item,
      { tab },
    )
    return item
  }
  t.after(async () => {
    downloads.dispose()
    await rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 20 })
  })
  return { root, session, documents, messages, downloads, request, parsed }
}

test('browser saves checked audio under the requesting project and hands only bytes to its document', async (t) => {
  const { request, downloads, documents, root } = await setup(t)
  const item = request('Beat.WAV', { total: samples.length, mime: 'audio/wav' })
  assert.equal(dirname(item.file), root)
  assert.ok(!item.file.endsWith('.wav'))
  item.progress(9)
  const [row] = downloads.list('home')
  assert.deepEqual(row, {
    name: 'Beat.wav',
    id: row.id,
    kind: 'audio',
    status: 'downloading',
    received: 9,
    total: samples.length,
  })
  await assert.rejects(downloads.importFile('home', row.id), /completed/)
  await item.complete(samples)
  assert.equal(downloads.list('home')[0].status, 'ready')
  assert.deepEqual(downloads.list('second'), [])
  await assert.rejects(downloads.importFile('second', row.id), /this project/)
  await assert.rejects(downloads.reveal('home', '../Beat.wav'), /this project/)
  const { audio } = await downloads.importFile('home', row.id)
  assert.equal(audio.name, 'Beat.wav')
  assert.deepEqual(audio.bytes, samples)
  assert.deepEqual(documents.media.get(audio.id), samples)
  downloads.closeTab('home')
  assert.deepEqual(downloads.list('home'), [])
  await assert.rejects(downloads.importFile('home', row.id))
  assert.deepEqual(await readFile(join(root, 'Beat.wav')), samples)
})

test('simultaneous colliding downloads never overwrite a local file, even across tabs', async (t) => {
  const { root, request, downloads } = await setup(t)
  const file = join(root, 'lead.wav')
  await writeFile(file, 'existing local audio')
  const a = request('lead.wav'),
    b = request('lead.wav', {}, 'second')
  assert.notEqual(a.file, b.file)
  await Promise.all([a.complete(samples), b.complete(samples)])
  assert.deepEqual((await readdir(root)).sort(), ['lead (2).wav', 'lead (3).wav', 'lead.wav'])
  assert.equal(await readFile(file, 'utf8'), 'existing local audio')
  assert.notEqual(downloads.list('home')[0].name, downloads.list('second')[0].name)
})

test('blob MIDI is verified before reaching the existing parser and its private copy is removed', async (t) => {
  const { request, parsed, downloads, root } = await setup(t)
  const f = request('Theme.midi', { url: 'blob:https://samples.example.com/ccb1773', mime: 'audio/midi' })
  await f.complete(notes)
  assert.equal(parsed.length, 0)
  const [row] = downloads.list('home')
  assert.equal(row.kind, 'midi')
  const { midi } = await downloads.importFile('home', row.id)
  assert.equal(midi.tracks[0].clips[0].notes[0].pitch, 64)
  assert.equal(midi.bpm, 124)
  assert.notEqual(dirname(parsed[0]), root)
  assert.equal(basename(parsed[0]), 'Theme.midi')
  assert.deepEqual(await readdir(root), ['Theme.midi'])
})

test('unknown contents, unsafe filenames, local targets and unsupported payloads are blocked before saving', async (t) => {
  const { request, root, downloads, messages } = await setup(t)
  const bad = [
    request('x.wav', {}, null),
    ...[
      '../drum.wav',
      '..\\x.mid',
      'C:\\x.mid',
      'x.exe.wav',
      'track.bat',
      'NUL.wav',
      'COM¹.mp3',
      'x.mp3:abc.wav',
      'folder.zip',
      'set.als',
      'file\u202e.wav',
      'CON .mp3',
      'file.wav.exe',
    ].map((n) => request(n)),
    request('x.wav', { mime: 'text/html' }),
    request('x.wav', { url: 'file:///sample.wav' }),
    request('x.wav', { url: 'http://example.com/foo.wav' }),
    request('x.wav', { url: 'https://localhost/foo.wav' }),
    request('x.mid', { url: 'blob:http://samples.example.com/opaque' }),
    request('x.mid', { chain: ['file:///sample.mid', web] }),
    request('x.mid', { url: 'blob:null/opaque' }),
    request('x.mid', { total: 16 * 1024 ** 2 + 1 }),
    request('x.wav', { total: 128 * 1024 ** 2 + 1 }),
  ]
  for (const f of bad) {
    assert.ok(f.blocked, f.name)
    assert.equal(f.file, undefined)
  }
  assert.deepEqual(await readdir(root), [])
  assert.deepEqual(downloads.list('home'), [])
  assert.ok(messages.some(([, m]) => m?.includes('16 MiB')))
})

test('sample and MIDI header mismatches, HTML responses and renamed binaries are never published', async (t) => {
  const { request, root, downloads, parsed } = await setup(t)
  for (const [name, bytes] of [
    ['bad.wav', notes],
    ['bad.mid', samples],
    ['redirect.wav', Buffer.from('<html>Please log in</html>')],
    ['redirect.mp3', Buffer.from('MZ' + 'A'.repeat(2048))],
  ]) {
    await request(name).complete(bytes)
    const [row] = downloads.list('home')
    assert.equal(row.status, 'failed')
    await assert.rejects(downloads.importFile('home', row.id))
  }
  assert.deepEqual(parsed, [])
  assert.deepEqual(await readdir(root), [])
})

test('modified and hard-linked files cannot replace an approved media entry', async (t) => {
  const { request, root, downloads, parsed } = await setup(t)
  const a = request('verified.wav')
  await a.complete(samples)
  const replaced = Buffer.from(samples)
  replaced[46] ^= 0xff
  await writeFile(join(root, 'verified.wav'), replaced)
  await assert.rejects(downloads.importFile('home', downloads.list('home')[0].id), /changed/)
  const b = request('song.mid')
  await b.complete(notes)
  const other = join(root, 'another.mid')
  await writeFile(other, notes)
  await unlink(join(root, 'song.mid'))
  try {
    await link(other, join(root, 'song.mid'))
  } catch (e) {
    // Windows app containers and non-NTFS volumes may prohibit hard links.
    // Still test a substituted MIDI payload in those environments.
    if (!['EPERM', 'ENOTSUP'].includes(e.code)) throw e
    const replacement = Buffer.from(notes)
    replacement[13] ^= 1
    await writeFile(join(root, 'song.mid'), replacement)
  }
  await assert.rejects(downloads.importFile('home', downloads.list('home')[0].id), /changed/)
  assert.deepEqual(parsed, [])
})

test('interrupted, oversized and cancelled transfers release slots and shutdown detaches listeners', async (t) => {
  const { request, session, downloads } = await setup(t)
  const transfers = Array.from({ length: 4 }, (_, i) => request(i + '.mid'))
  assert.ok(request('busy.wav').blocked)
  transfers[0].emit('done', {}, 'interrupted')
  transfers[1].progress(16 * 1024 ** 2 + 1)
  assert.ok(transfers[1].cancelled)
  assert.equal(downloads.list('home').filter((f) => f.status === 'failed').length, 2)
  const item = downloads.list('home')[0]
  assert.throws(() => downloads.cancel('second', item.id))
  downloads.cancel('home', item.id)
  assert.equal(downloads.list('home')[0].status, 'cancelled')
  assert.ok(transfers[3].cancelled)
  const next = request('test.mp3', {}, 'second')
  downloads.closeTab('home')
  assert.ok(transfers[2].cancelled)
  assert.equal(next.cancelled, undefined)
  downloads.dispose()
  assert.ok(next.cancelled)
  assert.equal(session.listenerCount('will-download'), 0)
})
