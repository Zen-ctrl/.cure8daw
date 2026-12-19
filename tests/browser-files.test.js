import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, unlink, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import { deflateSync, gzipSync } from 'node:zlib'
import { pack, unpack } from '../src/files.js'
import { exportMidi, midi } from '../src/imports/midi.js'
import { normalize, project, clip, note, track } from '../src/music.js'
import { prepareImports } from '../browser-studio/files-build.js'
import { assemble, packProject, unpackProject, MB } from '../browser-studio/files-codec.js'
import { browserIO, fileName } from '../browser-studio/io.js'

const sample = Buffer.from([255, 128, 42, 7, 0, 45, 255, 0, 80])
function song() {
  const p = project('Mélodie 🎵')
  p.tracks = [
    track('三味線', 'piano', 0, [clip('Pattern', 2, 8, [note(63, 0, 1), note(67, 3, 1.25)])]),
    track('Loop', 'audio', 1, [
      { ...clip('Voice', 0, 2), audioId: 'take', offset: 0.2 },
      { ...clip('Echo', 2, 4), audioId: 'take', reversed: true },
      { ...clip('Offline', 6, 4), audioPath: 'file:///never/read/a.wav' },
    ]),
  ]
  return p
}

test('Browser and desktop .cure8 sessions interchange with one copy of each sample', async () => {
  const p = song()
  const desktop = pack(p, new Map([['take', sample]]))
  const opened = await unpackProject(new Blob([desktop]))
  assert.deepEqual(opened.project, normalize(p))
  assert.equal(opened.media.size, 1)
  assert.deepEqual(Buffer.from(await opened.media.get('take').arrayBuffer()), sample)
  const offline = opened.project.tracks[1].clips[2]
  assert.equal(offline.offline, true)
  assert.equal(offline.fileName, 'a.wav')
  assert.equal(offline.audioPath, undefined)
  const layout = await packProject(opened.project, opened.media)
  assert.deepEqual(layout.ids, ['take'])
  const data = assemble(layout, opened.media)
  assert.equal(data.size, layout.header.size + sample.length)
  assert.deepEqual(unpack(Buffer.from(await data.arrayBuffer())), unpack(desktop))
  assert.throws(() => assemble(layout, new Map()), /Incomplete/)
})

test('Browser refuses corrupt native sessions, untracked audio and oversize files', async () => {
  const desktop = pack(song(), new Map([['take', sample]]))
  await assert.rejects(unpackProject(new Blob(['not a song'])), /cure8/)
  await assert.rejects(unpackProject(new Blob([desktop, 'extra'])), /trailing/)
  await assert.rejects(unpackProject(new Blob([desktop.subarray(0, -1)])), /media/)
  await assert.rejects(unpackProject({ size: 512 * MB + 1 }), /512 MB/)
  await assert.rejects(packProject(song(), new Map()), /Missing audio/)
  await assert.rejects(packProject(song(), new Map([['take', new Blob()]])), /Invalid audio/)
  await assert.rejects(packProject(song(), new Map([['take', { size: 512 * MB }]])), /512 MB/)
  await assert.rejects(packProject({ ...song(), version: 2 }, new Map()), /newer/)
})

test('Download names preserve Unicode and force a single trusted terminal extension', () => {
  assert.equal(fileName('Mélodie 🎵.MID', 'mid'), 'Mélodie 🎵.mid')
  assert.equal(fileName('CON', 'wav'), 'CURE8 CON.wav')
  assert.equal(fileName('..\\..//\u202Esetup.exe', 'cure8'), 'setup.exe.cure8')
  assert.equal(fileName('..', 'png'), 'CURE8.png')
  assert.ok(Buffer.byteLength(fileName('🎵'.repeat(200), 'cure8')) < 255)
  assert.throws(() => fileName('file', 'mid.exe'), /format/)
})

test('The browser clipboard keeps samples alive across tab closure and releases them safely', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'addEventListener')
  const events = new EventTarget()
  globalThis.addEventListener = events.addEventListener.bind(events)
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'addEventListener', original)
    else delete globalThis.addEventListener
  })
  const api = browserIO()
  const canLeave = () => events.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  assert.ok(canLeave())
  await api.changed(true, 'home')
  assert.ok(!canLeave())
  await api.changed(false, 'home')
  await api.guard(true)
  assert.ok(!canLeave())
  await api.guard(false)
  assert.ok(canLeave())
  const { audio } = await api.drop(new File([sample], 'sample.WAV'), 'home')
  audio.bytes.fill(0)
  assert.deepEqual(Buffer.from(await api.load(audio.id)), sample)
  await api.share('clipboard', [audio.id])
  assert.deepEqual(await api.closeDoc('home'), [])
  const next = await api.project('new')
  await api.share(next.id, [audio.id])
  assert.deepEqual(await api.share('clipboard', []), [])
  assert.deepEqual(Buffer.from(await api.load(audio.id)), sample)
  assert.deepEqual(await api.closeDoc(next.id), [audio.id])
  assert.equal(await api.load(audio.id), undefined)
  await assert.rejects(api.stash(sample, next.id), /no longer open/)
  await assert.rejects(api.drop(new File(['invalid'], 'unknown.exe'), next.id), /desktop/)
  await assert.rejects(api.drop(new File([], 'empty.wav'), next.id), /nonempty/)
})

// Exercise the generated browser modules without Electron or a pre-existing build.
async function readers(t) {
  const sources = await prepareImports()
  const dir = await mkdtemp(join(tmpdir(), 'cure8-browser-files-'))
  const made = []
  t.after(async () => {
    for (const path of made) await unlink(path)
    await rmdir(dir)
  })
  const save = async (name, body) => {
    const path = join(dir, basename(name))
    await writeFile(path, body)
    made.push(path)
  }
  await save('package.json', '{"type":"module"}')
  for (const [name, body] of sources) await save(name, body)
  for (const name of ['files-codec.js', 'files-bytes.js']) {
    const body = await readFile(new URL('../browser-studio/' + name, import.meta.url), 'utf8')
    await save(name, body.replace('../src/music.js', new URL('../src/music.js', import.meta.url).href))
  }
  const { importExternal } = await import(pathToFileURL(join(dir, 'files-codec.js')).href)
  const { exportMidi } = await import(pathToFileURL(join(dir, 'files-midi.js')).href)
  return { importExternal, exportMidi }
}

test('Browser MIDI export matches desktop bytes and both readers preserve notes', async (t) => {
  const browser = await readers(t)
  const bytes = browser.exportMidi(song())
  assert.deepEqual(Buffer.from(bytes), exportMidi(song()))
  const res = await browser.importExternal(new File([bytes], 'Song.mid'), 'mid')
  assert.equal(res.imported, 'Song.mid')
  assert.deepEqual(res.project, normalize(midi(Buffer.from(bytes), 'Song')))
  assert.equal(res.project.tracks[0].clips[0].notes.length, 2)
  await assert.rejects(browser.importExternal(new File(['bad'], 'x.mid'), 'mid'))
  await assert.rejects(browser.importExternal({ size: 129 * MB }, 'mid'), /128 MB/)
  await assert.rejects(browser.importExternal({}, 'zip'), /desktop/)
})

test('Browser readers decode compressed Live Sets and LMMS without resolving external paths', async (t) => {
  const { importExternal } = await readers(t)
  const live =
    '<Ableton><LiveSet><Tracks><MidiTrack><DeviceChain><MainSequencer><ClipTimeable>' +
    '<ArrangerAutomation><Events><MidiClip Time="4"><Name Value="Echo &amp; tide"/>' +
    '<CurrentStart Value="4"/><CurrentEnd Value="10"/><Loop><LoopStart Value="0"/>' +
    '<LoopEnd Value="2"/><StartRelative Value="1"/><LoopOn Value="true"/></Loop><Notes><KeyTracks>' +
    '<KeyTrack><Notes><MidiNoteEvent Time="1" Duration="1.5" Velocity="104"/></Notes>' +
    '<MidiKey Value="60"/></KeyTrack></KeyTracks></Notes></MidiClip></Events></ArrangerAutomation>' +
    '</ClipTimeable></MainSequencer></DeviceChain></MidiTrack></Tracks></LiveSet></Ableton>'
  const set = await importExternal(new File([gzipSync(live)], 'Live.als'), 'als')
  const c = set.project.tracks[0].clips[0]
  assert.equal(c.name, 'Echo & tide')
  assert.equal(c.start, 4)
  assert.equal(c.notes[0].pitch, 60)
  const xml = Buffer.from(
    '<lmms-project version="31"><song><trackcontainer><track type="2"><sampletrack vol="100"/>' +
      '<sampleclip pos="0" len="96" off="24" src="https://example.invalid/sample.wav"/>' +
      '</track></trackcontainer></song></lmms-project>',
  )
  const size = Buffer.alloc(4)
  size.writeUInt32BE(xml.length)
  const res = await importExternal(new File([size, deflateSync(xml)], 'LMMS.mmpz'), 'mmpz')
  const audio = res.project.tracks[0].clips[0]
  assert.equal(audio.fileName, 'sample.wav')
  assert.ok(audio.offline)
  assert.equal(res.media.size, 0)
  assert.ok(!JSON.stringify(res.project).includes('example.invalid'))
  size.writeUInt32BE(193 * MB)
  await assert.rejects(importExternal(new File([size, deflateSync(xml)], 'too-big.mmpz'), 'mmpz'), /192 MB/)
  size.writeUInt32BE(xml.length - 1)
  await assert.rejects(importExternal(new File([size, deflateSync(xml)], 'bad-size.mmpz'), 'mmpz'), /exceeds/)
  const declaration = '<!DOCTYPE test SYSTEM "https://example.invalid/test.dtd">'
  await assert.rejects(importExternal(new File([declaration, live], 'x.als'), 'als'), /declarations/)
})

test('Browser reads an FL piano roll with little-endian note timing', async (t) => {
  const { importExternal } = await readers(t)
  const note = Buffer.alloc(24)
  note.writeUInt32LE(48)
  note.writeUInt32LE(96, 8)
  note[12] = 64
  note[21] = 100
  const data = Buffer.concat([
    Buffer.from([199, 7]),
    Buffer.from('20.9.0\0'),
    Buffer.from([65, 1, 0, 224, 24]),
    note,
  ])
  const head = Buffer.from('464c686406000000000001006000464c647400000000', 'hex')
  head.writeUInt32LE(data.length, 18)
  const res = await importExternal(new File([head, data], 'Song.flp'), 'flp')
  const n = res.project.tracks[0].clips[0].notes[0]
  assert.equal(n.pitch, 64)
  assert.equal(n.duration, 1)
  assert.equal(n.start, 0.5)
})
