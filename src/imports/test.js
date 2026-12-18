import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, unlink, rmdir, readdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { crc32, deflateSync, gzipSync } from 'node:zlib'
import { importProject, exportMidi } from './index.js'

async function folder(t) {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'cure8-import-')))
  t.after(async () => {
    for (const file of await readdir(root)) await unlink(path.join(root, file))
    await rmdir(root)
  })
  return async (name, data) => {
    if (!name) return root
    const file = path.join(root, name)
    await writeFile(file, data)
    return file
  }
}

const liveClip =
  '<MidiClip Time="4"><Name Value="Echo &amp; tide"/><CurrentStart Value="4"/><CurrentEnd Value="10"/>' +
  '<Loop><LoopStart Value="0"/><LoopEnd Value="2"/><StartRelative Value="1"/><LoopOn Value="true"/></Loop>' +
  '<Notes><KeyTracks><KeyTrack><Notes><MidiNoteEvent Time="1" Duration="1.5" Velocity="104"/>' +
  '<MidiNoteEvent Time="0" Duration=".5" Velocity="99" IsEnabled="false"/></Notes><MidiKey Value="60"/>' +
  '</KeyTrack></KeyTracks></Notes></MidiClip>'
function liveSet(clips, type = 'MidiTrack') {
  return (
    '<Ableton><LiveSet><Tracks><' +
    type +
    '><Name><EffectiveName Value="Keys"/></Name>' +
    '<DeviceChain><MainSequencer>' +
    clips +
    '</MainSequencer></DeviceChain></' +
    type +
    '></Tracks>' +
    '<MasterTrack><DeviceChain><Mixer><Tempo><Manual Value="135"/></Tempo></Mixer></DeviceChain></MasterTrack>' +
    '</LiveSet></Ableton>'
  )
}

test('Live arrangement chooses the arranger over duplicate session clips and renders loop boundaries', async (t) => {
  const save = await folder(t)
  const xml = liveSet(
    '<ClipSlotList><ClipSlot>' +
      liveClip +
      '</ClipSlot></ClipSlotList>' +
      '<ClipTimeable><ArrangerAutomation><Events>' +
      liveClip +
      '</Events></ArrangerAutomation></ClipTimeable>',
  )
  const v = await importProject(await save('demo.als', gzipSync(xml)))
  assert.equal(v.bpm, 135)
  assert.equal(v.tracks[0].clips.length, 1)
  const c = v.tracks[0].clips[0]
  assert.equal(c.name, 'Echo & tide')
  assert.deepEqual([c.start, c.duration], [4, 6])
  assert.deepEqual(
    c.notes.map((n) => [n.pitch, n.start, n.duration]),
    [
      [60, 0, 1],
      [60, 2, 1],
      [60, 4, 1],
    ],
  )
})

test('Live session-only clips form consecutive scenes', async (t) => {
  const save = await folder(t)
  const xml = liveSet(
    '<ClipSlotList>' + ('<ClipSlot>' + liveClip + '</ClipSlot>').repeat(2) + '</ClipSlotList>',
  )
  const v = await importProject(await save('clip.alc', xml))
  assert.deepEqual(
    v.tracks[0].clips.map((c) => c.start),
    [0, 6],
  )
})

test('Live project scale metadata survives common textual and numeric encodings', async (t) => {
  const save = await folder(t)
  for (const [field, scale] of [
    ['RootNote', 'Minor'],
    ['Root', '1'],
    ['RootNote', 'Harmonic Major'],
  ]) {
    const xml = liveSet(liveClip).replace(
      '</LiveSet>',
      '<ScaleInformation><' +
        field +
        ' Value="6"/><Name Value="' +
        scale +
        '"/></ScaleInformation><InKey Value="true"/></LiveSet>',
    )
    const v = await importProject(await save('key.als', xml))
    assert.deepEqual([v.root, v.scale], [6, scale === 'Harmonic Major' ? 'Harmonic major' : 'Minor'])
  }
})

function audioSet(ref) {
  return liveSet(
    '<Sample><ArrangerAutomation><Events><AudioClip Time="1"><CurrentEnd Value="5"/>' +
      '<SampleRef><FileRef><RelativePath Value="' +
      ref +
      '"/></FileRef></SampleRef></AudioClip></Events>' +
      '</ArrangerAutomation></Sample>',
    'AudioTrack',
  )
}

test('Audio is linked only in the project folder, and external audio remains offline', async (t) => {
  const save = await folder(t),
    external = await folder(t)
  const file = await save('part.wav', 'RIFF')
  const input = await save('part.als', audioSet('part.wav'))
  const c = (await importProject(input)).tracks[0].clips[0]
  assert.equal(c.audioPath, file)
  const other = await external('outside.wav', 'RIFF')
  const rel = path.relative(await save(), other)
  for (const ref of [other, rel, '//example.invalid/share/sample.wav', 'x.exe']) {
    const off = await importProject(await save('part.als', audioSet(ref)))
    assert.equal(off.tracks[0].clips[0].offline, true)
  }
})

test('LMMS legacy beat patterns and current direct clips retain placement and octave', async (t) => {
  const save = await folder(t)
  const xml = Buffer.from(
    '<!DOCTYPE lmms-project><lmms-project version="1.0"><head bpm="98"/><song><trackcontainer>' +
      '<track type="1"><bbtrack><trackcontainer><track type="0" name="Snare"><instrumenttrack basenote="57"/>' +
      '<pattern pos="0" len="192"><note pos="48" len="-192" vol="110" key="57"/></pattern></track></trackcontainer>' +
      '</bbtrack><bbtco pos="96" len="384"/></track>' +
      '<track type="0" name="Bass"><instrumenttrack basenote="57"/><pattern pos="192" len="192">' +
      '<note key="36" len="48" pos="24" vol="100"/></pattern></track></trackcontainer></song></lmms-project>',
  )
  const sz = Buffer.alloc(4)
  sz.writeUInt32BE(xml.length)
  const result = await importProject(await save('demo.mmpz', Buffer.concat([sz, deflateSync(xml)])))
  assert.equal(result.bpm, 98)
  assert.equal(result.tracks[0].clips[0].notes[0].pitch, 48)
  assert.equal(result.tracks[1].clips[0].start, 2)
  assert.deepEqual(
    result.tracks[1].clips[0].notes.map((n) => [n.start, n.pitch]),
    [
      [1, 38],
      [5, 38],
    ],
  )
  const modern = xml
    .toString()
    .replace('version="1.0"', 'version="31"')
    .replaceAll('pattern', 'midiclip')
    .replaceAll('basenote="57"', 'basenote="69"')
  const now = await importProject(await save('demo.mmp', modern))
  assert.equal(now.tracks[0].clips[0].notes[0].pitch, 36)
})

function le(n, size = 4) {
  const bytes = Buffer.alloc(size)
  bytes.writeUIntLE(n, 0, size)
  return bytes
}
const word = (n) => le(n, 2)
const bytes = (...args) =>
  Buffer.concat(args.map((x) => (typeof x === 'number' ? Buffer.from([x]) : Buffer.from(x))))
const data = (id, payload) => bytes(id, payload.length, payload)
function flp(width, version, audio = false) {
  const note = Buffer.alloc(width === 28 ? 20 : 24)
  note.writeUInt32LE(48)
  note.writeUInt32LE(96, 8)
  note[12] = 64
  note[note.length - 3] = 100
  const item = Buffer.alloc(width)
  item.writeUInt32LE(192)
  item.writeUInt16LE(audio ? 0 : 20481, 6)
  item.writeUInt32LE(192, 8)
  if (width === 28 && !audio) {
    item.writeUInt16LE(20480, 6)
    item.writeUInt16LE(2278, 12)
  } else item.writeUInt16LE(20480, 4)
  if (width >= 32) item.writeUInt32LE(audio ? 0 : 24, 24)
  const event = bytes(
    data(199, version + '\0'),
    156,
    le(99000),
    65,
    word(1),
    data(224, note),
    64,
    word(0),
    21,
    4,
    0,
    1,
    audio ? data(196, Buffer.from('sample.wav\0', 'utf16le')) : '',
    width === 88 ? bytes(172, le(0xc0000101), 2, 10, 0) : '',
    99,
    word(0),
    data(233, item),
  )
  return bytes('FLhd', le(6), word(0), word(1), word(96), 'FLdt', le(event.length), event)
}

for (const [width, version] of [
  [28, '7.0.0'],
  [32, '20.9.0'],
  [60, '21.2.0'],
  [80, '25.0.0'],
  [88, '26.1.0'],
]) {
  test('FL Studio ' + version + ' synthetic ' + width + '-byte playlist item and pattern trim', async (t) => {
    const save = await folder(t)
    const v = await importProject(await save('part.flp', flp(width, version)))
    const c = v.tracks[0].clips[0]
    assert.equal(v.bpm, 99)
    assert.equal(c.start, 2)
    assert.equal(c.notes[0].pitch, 64)
    assert.equal(c.notes[0].start, width === 28 ? 0.5 : 0.25)
  })
}

test('FL 9 legacy pattern blocks map reverse indices and channel step data', async (t) => {
  const save = await folder(t)
  const item = Buffer.alloc(32)
  item.writeUInt32LE(384)
  item.writeUInt16LE(24576, 6)
  item.writeUInt32LE(384, 8)
  item.writeUInt16LE(998, 12)
  const events = bytes(
    data(199, '9.0.3\0'),
    64,
    word(0),
    data(192, 'Kick\0'),
    65,
    word(1),
    91,
    word(256),
    91,
    word(260),
    data(233, item),
  )
  const project = bytes('FLhd', le(6), word(0), word(1), word(96), 'FLdt', le(events.length), events)
  const v = await importProject(await save('step.flp', project))
  assert.equal(v.tracks[0].instrument, 'drums')
  const c = v.tracks[0].clips[0]
  assert.equal(c.start, 4)
  assert.deepEqual(
    c.notes.map((n) => [n.pitch, n.start]),
    [
      [36, 0],
      [36, 1],
    ],
  )
})

// Minimal uncompressed ZIP writer for test fixtures only.
function zip(entries) {
  const files = [],
    dir = []
  let offset = 0
  for (const [name, payload] of entries) {
    const details = bytes(
      word(20),
      word(0),
      word(0),
      le(0),
      le(crc32(payload)),
      le(payload.length),
      le(payload.length),
      word(name.length),
      word(0),
    )
    const local = bytes(le(0x04034b50), details, name, payload)
    files.push(local)
    dir.push(bytes(le(0x02014b50), word(20), details, word(0), word(0), word(0), le(0), le(offset), name))
    offset += local.length
  }
  const idx = Buffer.concat(dir)
  return bytes(
    ...files,
    idx,
    le(0x06054b50),
    le(0),
    word(files.length),
    word(files.length),
    le(idx.length),
    le(offset),
    word(0),
  )
}

test('ZIP FLP resolves only referenced sound data into a hashed cache name', async (t) => {
  const save = await folder(t),
    cache = await folder(t)
  const sample = Buffer.from('RIFF placeholder')
  const data = zip([
    ['folder/mix.flp', flp(88, '26.1.0', true)],
    ['folder/sample.wav', sample],
    ['folder/other.wav', sample],
  ])
  const v = await importProject(await save('mix.zip', data), await cache())
  const c = v.tracks[0].clips[0]
  assert.equal(c.fileName, 'sample.wav')
  assert.match(path.basename(c.audioPath), /^[a-f0-9]{64}\.wav$/)
  assert.equal(path.dirname(c.audioPath), await cache())
  assert.deepEqual(await readFile(c.audioPath), sample)
  assert.equal((await readdir(await cache())).length, 1)
})

test('MIDI export round-trips tempo, channels, UTF-8 track names, boundaries and velocity', async (t) => {
  const save = await folder(t)
  const source = {
    name: 'Song',
    bpm: 125,
    root: 5,
    scale: 'Minor',
    tracks: ['piano', 'bass', 'drums'].map((instrument, i) => ({
      name: 'Écho ' + i,
      instrument,
      volume: 0,
      pan: 0,
      clips: [
        {
          start: 4,
          duration: 4,
          notes: [
            { pitch: 60, start: 0.5, duration: 1, velocity: 100 / 127 },
            { pitch: 60, start: 1.5, duration: 3, velocity: 90 / 127 },
          ],
        },
      ],
    })),
  }
  const v = await importProject(await save('song.mid', exportMidi(source)))
  assert.equal(v.bpm, 125)
  assert.deepEqual([v.root, v.scale], [5, 'Minor'])
  assert.deepEqual(
    v.tracks.map((t) => t.instrument),
    ['piano', 'bass', 'drums'],
  )
  assert.equal(v.tracks[2].name, 'Écho 2')
  assert.equal(v.tracks[0].clips[0].notes[1].duration, 2.5)
  assert.equal(v.tracks[0].clips[0].notes[0].velocity, 100 / 127)
})

test('MIDI running status, sustain and RIFF wrapping decode without losing note length', async (t) => {
  const save = await folder(t)
  const m = bytes(
    0,
    0x90,
    60,
    95,
    0,
    64,
    90,
    12,
    0xb0,
    64,
    127,
    12,
    0x80,
    60,
    0,
    0,
    64,
    0,
    24,
    0xb0,
    64,
    0,
    0,
    255,
    47,
    0,
  )
  const song = bytes('MThd', 0, 0, 0, 6, 0, 0, 0, 1, 0, 48, 'MTrk', 0, 0, 0, m.length, m)
  const v = await importProject(
    await save('tune.rmi', bytes('RIFF', le(song.length + 12), 'RMIDdata', le(song.length), song)),
  )
  assert.deepEqual(
    v.tracks[0].clips[0].notes.map((n) => n.duration),
    [1, 1],
  )
})

test('Malformed archives, truncated project data, XML declarations and MIDI error paths fail safely', async (t) => {
  const save = await folder(t)
  for (const [name, payload] of [
    ['x.zip', zip([['../x.flp', flp(32, '20.0.0')]])],
    ['x.mid', 'MThd'],
    ['x.flp', flp(32, '20.9.0').subarray(0, -1)],
    ['x.als', '<!DOCTYPE x [<!ENTITY e "1">]><Ableton/>'],
    ['x.mmpz', Buffer.from([0, 0, 0, 4, 120, 2])],
  ]) {
    await assert.rejects(importProject(await save(name, payload)))
  }
  assert.throws(() => exportMidi({ tracks: [] }), /No MIDI notes/)
})

test('LMMS pattern store rounds partial bars, trims hidden notes and repeats sample lanes', async (t) => {
  const save = await folder(t)
  const path = await save('pulse.wav', 'RIFF placeholder')
  const xml =
    '<lmms-project version="31"><head bpm="120"/><song><trackcontainer type="song">' +
    '<track type="1" name="Loop"><patterntrack><trackcontainer type="patternstore">' +
    '<track type="0" name="Keys"><midiclip len="240">' +
    '<note key="60" pos="0" len="24"/><note key="61" pos="216" len="96"/><note key="65" pos="264" len="48"/></midiclip></track>' +
    '<track type="2" name="Tape"><sampleclip len="576" src="local:pulse.wav"/></track>' +
    '</trackcontainer></patterntrack><patternclip pos="96" len="576" off="-48"/></track></trackcontainer></song></lmms-project>'
  const project = await importProject(await save('pulse.mmp', xml))
  assert.deepEqual(
    project.tracks.map((t) => t.name),
    ['Keys', 'Tape'],
  )
  const [keys, audio] = project.tracks
  assert.deepEqual(
    keys.clips[0].notes.map((n) => [n.pitch, n.start, n.duration]),
    [
      [61, 3.5, 0.5],
      [60, 7, 0.5],
      [61, 11.5, 0.5],
    ],
  )
  assert.deepEqual(
    audio.clips.map((c) => [c.start, c.duration, c.offset, c.audioPath]),
    [
      [2, 7, 0.5, path],
      [9, 5, 0, path],
    ],
  )
})

test('LMMS local bundle resolves the correct subfolder even with duplicate filenames in a ZIP', async (t) => {
  const save = await folder(t),
    cache = await folder(t)
  const xml = Buffer.from(
    '<lmms-project version="31"><song><trackcontainer><track type="2"><sampletrack vol="100"/>' +
      '<sampleclip pos="0" len="96" off="24" src="local:resources/take.wav"/>' +
      '<sampleclip pos="96" len="96" off="-24" src="local:resources/take.wav"/>' +
      '</track></trackcontainer></song></lmms-project>',
  )
  const payload = Buffer.from('RIFF bundle')
  const z = zip([
    ['mix/song.mmp', xml],
    ['mix/resources/take.wav', payload],
    ['other/take.wav', Buffer.from('wrong')],
  ])
  const project = await importProject(await save('bundle.zip', z), await cache())
  const [a, b] = project.tracks[0].clips
  assert.deepEqual([a.start, a.duration, b.start, b.offset], [0.5, 1.5, 2, 0.25])
  assert.equal(a.audioPath, b.audioPath)
  assert.deepEqual(await readFile(a.audioPath), payload)
  assert.equal((await readdir(await cache())).length, 1)
})

test('LMMS automation child values initialize pitch, solo and mute without enabling later automation', async (t) => {
  const save = await folder(t)
  const voice = '<midiclip len="192"><note key="60" len="48"/></midiclip>'
  const xml =
    '<lmms-project version="31"><head><masterpitch value="3"/></head><song><trackcontainer>' +
    '<track type="0"><instrumenttrack basenote="69"/><solo value="1"/>' +
    voice +
    '</track>' +
    '<track type="0"><instrumenttrack><usemasterpitch value="0"/></instrumenttrack><muted value="1"/>' +
    voice +
    '</track>' +
    '</trackcontainer></song></lmms-project>'
  const p = await importProject(await save('values.mmp', xml))
  assert.deepEqual(
    p.tracks.map((t) => [t.clips[0].notes[0].pitch, t.mute, t.solo]),
    [
      [63, false, true],
      [60, true, false],
    ],
  )
})

test('LMMS pattern period follows the source meter and sample lengths never extend it', async (t) => {
  const save = await folder(t)
  const xml =
    '<lmms-project version="31"><head timesig_numerator="3" timesig_denominator="4"/><song><trackcontainer>' +
    '<track type="1" name="Beat"><patterntrack><trackcontainer type="patternstore">' +
    '<track type="2" name="Pulse"><sampleclip len="480" src="local:missing.wav"/></track>' +
    '</trackcontainer></patterntrack><patternclip len="336"/></track></trackcontainer></song></lmms-project>'
  const p = await importProject(await save('meter.mmp', xml))
  assert.deepEqual(
    p.tracks[0].clips.map((c) => [c.start, c.duration, c.offline]),
    [
      [0, 3, true],
      [3, 3, true],
      [6, 1, true],
    ],
  )
  assert.ok(p.warnings.some((s) => s.includes('3 offline audio clips')))
})

test('FL Studio ignores dangling audio references when choosing a playable arrangement', async (t) => {
  const save = await folder(t)
  const source = flp(32, '20.9.0')
  const item = Buffer.alloc(32)
  item.writeUInt16LE(20480, 4)
  item.writeUInt16LE(77, 6)
  item.writeUInt32LE(192, 8)
  const project = bytes(source, 99, word(1), data(233, item), 100, word(1))
  project.writeUInt32LE(project.length - 22, 18)
  const v = await importProject(await save('alternate.flp', project))
  assert.equal(v.tracks[0].clips[0].start, 2)
  assert.equal(v.tracks[0].clips[0].notes[0].pitch, 64)
})

test('MIDI export preserves large deltas, status order and seven-bit pitch and velocity extremes', async (t) => {
  const save = await folder(t)
  const notes = [0, 128, 32768, 4194304, 200000000].map((tick, i) => ({
    start: tick / 960,
    duration: 1 / 960,
    pitch: i % 2 ? 0 : 127,
    velocity: i % 2 ? 1 / 127 : 1,
  }))
  const source = {
    bpm: 128,
    tracks: [{ name: 'Bounds', instrument: 'piano', clips: [{ start: 0, duration: 240000, notes }] }],
  }
  const v = await importProject(await save('limits.mid', exportMidi(source)))
  assert.deepEqual(v.tracks[0].clips[0].notes, notes)
  const boundary = exportMidi({
    tracks: [
      {
        name: 'Piano',
        clips: [
          {
            start: 0,
            duration: 4,
            notes: [
              { start: 0, duration: 1, pitch: 60, velocity: 1 },
              { start: 1, duration: 1, pitch: 60, velocity: 1 },
            ],
          },
        ],
      },
    ],
  })
  assert.ok(boundary.includes(bytes(0x80, 60, 0, 0, 0x90, 60, 127)))
  notes.push({ start: 1e6, duration: 1, pitch: 60, velocity: 1 })
  source.tracks[0].clips[0].duration = 2e6
  assert.throws(() => exportMidi(source), /too far/)
})

test('MIDI controller reset releases sustained keys without cutting held notes', async (t) => {
  const save = await folder(t)
  const m = bytes(
    0,
    0x90,
    60,
    100,
    0,
    64,
    100,
    0,
    0xb0,
    64,
    127,
    12,
    0x80,
    60,
    0,
    12,
    0xb0,
    121,
    0,
    24,
    0x80,
    64,
    0,
    0,
    255,
    47,
    0,
  )
  const song = bytes('MThd', 0, 0, 0, 6, 0, 0, 0, 1, 0, 48, 'MTrk', 0, 0, 0, m.length, m)
  const p = await importProject(await save('reset.mid', song))
  assert.deepEqual(
    p.tracks[0].clips[0].notes.map((n) => n.duration),
    [0.5, 1],
  )
})

test('ZIP and zipped Logic bundles recover local media without escaping their package', async (t) => {
  const save = await folder(t),
    cache = await (await folder(t))()
  const audio = Buffer.from('test recording')
  const zipped = zip([
    ['__MACOSX/Foo.logicx/Alternatives/000/ProjectData', Buffer.from('skip')],
    ['Song/Foo.logicx/Alternatives/001/ProjectData', Buffer.from('legacy project')],
    ['Song/Foo.logicx/Media/Audio Files/Voice.wav', audio],
    ['Elsewhere/Audio Files/Voice.wav', Buffer.from('wrong recording')],
  ])
  for (const name of ['song.zip', 'draft.logicx']) {
    const p = await importProject(await save(name, zipped), cache)
    assert.equal(p.name, 'Foo')
    assert.equal(p.tracks.length, 1)
    const clip = p.tracks[0].clips[0]
    assert.equal(clip.start, 0)
    assert.deepEqual(await readFile(clip.audioPath), audio)
    assert.equal(path.dirname(clip.audioPath), cache)
    assert.match(p.warnings.join(' '), /Media recovery only/)
  }
})
