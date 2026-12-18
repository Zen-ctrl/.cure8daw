import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { logicData } from '../src/imports/logic-data.js'

// Independent in-memory records, no project or sample redistributed.
function record(tag, id, role, payload, k = 0) {
  const b = Buffer.alloc(36)
  b.write(tag)
  b.writeUInt16LE(2, 4)
  b.writeUInt16LE(role, 6)
  b.writeUInt16LE(id * 4, 10)
  b.writeUInt16LE(k, 14)
  b.writeUInt16LE(2, 22)
  b.writeUInt16LE(2, 26)
  b.writeUInt32LE(payload.length, 28)
  return Buffer.concat([b, payload])
}
const tail = Buffer.from('f1000000ffffff3f0000000000000000', 'hex')
const seq = (id, ...events) => record('qSvE', id, 23, Buffer.concat([...events, tail]))
function song(...records) {
  const header = Buffer.alloc(24)
  header.write('2347c0abcf0903000400000001000800', 0, 'hex')
  const body = Buffer.concat([record('gnoS', 0, 1, Buffer.alloc(256)), ...records])
  header.writeUInt32LE(body.length, 16)
  return Buffer.concat([header, body])
}
function place(id, beat, lane = 1, audio = false, k = 0) {
  const b = Buffer.alloc(80)
  b[0] = audio ? 0x24 : 0x20
  b.writeUInt32LE(34560 + beat * 960, 4)
  b.writeUInt32LE(88, 16)
  b.writeUInt16LE(lane, 20)
  b[23] = 0x89
  b[55] = 0x8a
  b.writeUInt32LE(id * 4, audio ? 44 : 32)
  b.writeUInt32LE(k, 40)
  return b
}
function note(pitch, beat, length = 1, v = 93) {
  const b = Buffer.alloc(32)
  b[0] = 0x94
  b.writeUInt32LE(38400 + beat * 960, 4)
  b[11] = v
  b[12] = pitch
  b[23] = 0x89
  b.writeUInt32LE(length * 960, 28)
  return b
}
function phrase(id) {
  const b = Buffer.alloc(296)
  b.writeUInt16LE(5, 16)
  b.write('Waves', 18)
  b.writeUInt32LE(960 * 4, 84)
  return record('qeSM', id, 23, b)
}
function tempo(beat, bpm) {
  const b = Buffer.alloc(32)
  b[0] = 96
  b.writeUInt32LE(38400 + beat * 960, 4)
  b.writeUInt32LE(bpm * 10000, 16)
  return b
}
test('links repeated placements to a named MIDI region and skips automation, inactive takes and trash', () => {
  const env = Buffer.alloc(256)
  env.writeUInt16LE(8, 158)
  env.write('Pad Keys', 160)
  const control = Buffer.alloc(16)
  control[0] = 0xb2
  const flagged = place(7, 20)
  flagged[12] = 16
  const hit = note(61, 1)
  hit[1] = 64
  const extension = Buffer.alloc(16)
  extension[7] = 0xa4
  const project = logicData(
    song(
      seq(7, note(60, 1), control, hit, extension, note(72, 3.5, 2), note(136, 1), note(70, 0, 1, 0)),
      seq(0, place(7, 40)),
      seq(2, place(7, 400)),
      seq(1, place(7, 16, 257), flagged, place(7, 8, 257)),
      record('qSvE', 0, 3, Buffer.concat([tempo(0, 117.25), tempo(4, 111), tail])),
      phrase(7),
      record('ivnE', 22, 20, env),
    ),
    'Session.logicx',
  )
  assert.equal(project.name, 'Session')
  assert.equal(project.bpm, 117.25)
  assert.equal(project.tracks.length, 1)
  const [t] = project.tracks
  assert.equal(t.name, 'Pad Keys')
  assert.deepEqual(
    t.clips.map((c) => c.start),
    [8, 16],
  )
  for (const c of t.clips) {
    assert.equal(c.name, 'Waves')
    assert.equal(c.duration, 4)
    assert.deepEqual(
      c.notes.map((n) => [n.start, n.duration, n.pitch, n.velocity]),
      [
        [1, 1, 60, 93 / 127],
        [1, 1, 61, 93 / 127],
        [3.5, 0.5, 72, 93 / 127],
      ],
    )
  }
  assert.match(project.warnings.join(' '), /tempo changes/)
})
function audio(name, k = 1) {
  const b = Buffer.alloc(610)
  b.writeUInt16LE(name.length, 8)
  b.write(name, 10, 'utf16le')
  b.write('EVAW', 480)
  b.writeUInt32LE(144000, 492)
  b.writeUInt32LE(48000, 500)
  function region(k, offset) {
    const body = Buffer.alloc(210)
    body.writeUInt32LE(offset, 6)
    body.writeUInt32LE(48000, 22)
    body.writeUInt16LE(4, 74)
    body.write('Take', 76)
    return record('gRuA', 3, 11, body, k)
  }
  return song(seq(1, place(3, 12, 5, true, k)), region(1, 24000), region(0, 0), record('lFuA', 3, 12, b))
}
test('audio resolves a trim within the correct file and ordinal, refusing unsafe names and missing siblings', () => {
  const [c] = logicData(audio('swell.wav')).tracks[0].clips
  assert.deepEqual(c, {
    audioPath: 'swell.wav',
    name: 'Take',
    start: 12,
    duration: 2,
    offset: 0.5,
    notes: [],
  })
  assert.equal(logicData(audio('swell.wav', 2)), null)
  for (const file of ['../bad.wav', 'bad.wav:stream.wav', 'C:\\Users\\name.wav', 'NUL.wav', 'run.exe'])
    assert.equal(logicData(audio(file)), null)
})
test('reject malformed lengths and ignore MIDI bytes embedded in opaque state', () => {
  const good = song(seq(1, place(7, 4)), phrase(7), seq(7, note(49, 1)))
  assert.ok(logicData(new Uint8Array(good)))
  assert.equal(logicData(song(record('UCuA', 7, 0, good))), null)
  assert.equal(logicData(good.subarray(0, -4)), null)
  const invalid = Buffer.from(good)
  invalid.writeUInt32LE(0xffffffff, 24 + 28)
  assert.equal(logicData(invalid), null)
  const bad = Buffer.from(good)
  bad[bad.length - 16] = 1
  assert.equal(logicData(bad), null)
  assert.equal(logicData(null), null)
  assert.equal(logicData(Buffer.alloc(150)), null)
})
test('empty projects require a recognized song, meter, tempo and clean arrangement streams', () => {
  const header = Buffer.from('2347c0abcf09030004000000010008000000000000000000', 'hex')
  const root = record('gnoS', 0, 65535, Buffer.alloc(1024))
  root.writeUInt16LE(6, 4)
  root.writeUInt32LE(0xffffffff, 8)
  const meter = Buffer.alloc(80)
  meter[0] = 48
  meter[11] = 2
  meter[12] = 4
  const timed = [
    record('qSvE', 0, 1, Buffer.concat([meter, tail])),
    record('qSvE', 0, 3, Buffer.concat([tempo(0, 123.5), tail])),
  ]
  const housekeeping = [
    'TRASH',
    'Song',
    'Track Automation Root Folder',
    'Track Alternatives',
    'Global Harmonies',
  ].flatMap((name, id) => {
    const body = Buffer.alloc(300)
    body.writeUInt16LE(name.length, 16)
    body.write(name, 18)
    return [record('qeSM', id, 23, body), seq(id)]
  })
  const layout = (...rows) => {
    const result = Buffer.concat([header, root, ...rows])
    result.writeUInt32LE(result.length - 24, 16)
    return logicData(result)
  }
  const project = layout(...timed, ...housekeeping)
  assert.equal(project._logicEmpty, true)
  assert.equal(project.bpm, 123.5)
  assert.deepEqual(project.tracks, [])
  assert.equal(layout(...timed), null)
  assert.equal(layout(...housekeeping), null)
  assert.equal(layout(...timed, ...housekeeping, seq(7, note(61, 0))), null)
  assert.equal(layout(...timed, ...housekeeping, record('????', 7, 1, Buffer.alloc(20))), null)
})
test('expansion guard limits repeated regions', () => {
  const clip = seq(7, ...Array(1000).fill(note(64, 0)))
  const arrangement = seq(1, ...Array(301).fill(place(7, 0)))
  assert.throws(() => logicData(song(clip, phrase(7), arrangement)), /300,000 notes/)
})

// Optional real-world validation with Jon Kubis's MIT-licensed test sessions.
// Set CURE8_LOGIC_FIXTURES to the fixtures directory of LogicProFormatWriter.
const root = process.env.CURE8_LOGIC_FIXTURES
if (root)
  test('published Logic 12.0.1 sessions decode to known pitches and move by exactly one bar', async () => {
    const load = async (key) =>
      logicData(await readFile(join(root, key + '.logicx', 'Alternatives', '000', 'ProjectData')), key)
    for (const [name, start] of [
      ['F4b_midinotes', 0],
      ['F4c_midinotes_bar2', 4],
    ]) {
      const song = await load(name)
      assert.equal(song.bpm, 120)
      const [clip] = song.tracks[0].clips
      assert.equal(clip.start, start)
      assert.deepEqual(
        clip.notes.map((n) => [n.start, n.pitch, n.duration, n.velocity]),
        [
          [0, 36, 0.25, 32 / 127],
          [1, 60, 0.5, 64 / 127],
          [2, 84, 1, 100 / 127],
        ],
      )
    }
    const mix = await load('F23_av')
    assert.equal(mix.tracks.length, 7)
    assert.deepEqual(
      mix.tracks.slice(4).map((t) => t.clips[0].audioPath),
      ['047.wav', '048.wav', '049.wav'],
    )
    assert.equal((await load('F21_multitrack_regions')).tracks.length, 3)
    assert.equal((await load('F22_multimidi')).tracks.length, 4)
    assert.equal((await load('F6_audio')).tracks[0].clips[0].audioPath, 'ZZAUDIOZZ.wav')
    const empty = await load('F2_tempomap')
    assert.equal(empty?._logicEmpty, true)
    assert.deepEqual(empty.tracks, [])
    assert.equal(empty.bpm, 120)
    assert.match(empty.warnings.join(' '), /tempo changes/)
    const original = await readFile(join(root, 'F2_tempomap.logicx', 'Alternatives', '000', 'ProjectData'))
    for (const extra of [
      record('????', 0, 1, Buffer.alloc(10)),
      seq(12, note(45, 0)),
      seq(1, place(7, 0)),
      record('gRuA', 1, 11, Buffer.alloc(140)),
    ]) {
      const changed = Buffer.concat([original, extra])
      changed.writeUInt32LE(changed.length - 24, 16)
      assert.equal(logicData(changed), null)
    }
    original.writeUInt16LE(0xffff, 4)
    assert.equal(logicData(original), null)
  })

// Optional, with unmodified .logicx directories from the MIT-licensed Packt
// Jumpstart-Logic-Pro-10.6 repository. No audio files are read for these checks.
const packt = process.env.CURE8_LOGIC_PACKT
if (packt)
  test('Logic 10.5.1 and 10.6.1 layouts accept extended words and old event tails', async () => {
    for (const [n, variant, tempo, notes, audio] of [
      [3, '000', 114, 165, 0],
      [4, '001', 110, 0, 5],
      [11, '000', 96, 0, 4],
      [12, '005', 130, 0, 21],
      [14, '000', 67.0001, 0, 4],
      [15, '000', 128, 927, 4],
    ]) {
      const name = 'Chapter ' + n + '.logicx'
      const p = logicData(await readFile(join(packt, name, 'Alternatives', variant, 'ProjectData')), name)
      const clips = p.tracks.flatMap((t) => t.clips)
      assert.equal(p.bpm, tempo)
      assert.equal(
        clips.reduce((total, c) => total + c.notes.length, 0),
        notes,
      )
      assert.equal(clips.filter((c) => c.audioPath).length, audio)
    }
  })
