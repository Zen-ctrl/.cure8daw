import { test } from 'node:test'
import assert from 'node:assert/strict'
import { project, track, clip, note, normalize, fxRanges, scales } from '../src/music.js'
import { editTools, projectEdit } from '../src/edits.js'
import { events } from '../src/sound.js'

function fixture() {
  const p = project()
  p.bpm = 120
  p.tracks = [
    track('Keys', 'piano', 0, [
      clip('Intro', 0, 8, [note(48, 1, 4)]),
      clip('Hook', 8, 4, [note(60, 0, 1), note(64, 1, 1), note(67, 2, 1)]),
    ]),
    track('Sample', 'audio', 1, [
      { ...clip('Atmosphere', 4, 8), offset: 0.3, offline: true, fileName: 'atmosphere.wav', audioId: '' },
    ]),
    track('Bass', 'bass', 2, [clip('Anchor', 0, 16, [note(36, 0, 4)])]),
  ]
  return p
}
// The UI can discard a plan. Preparing a plan must leave the model untouched.
// Applying it should never need the native project reader to repair its state.
function apply(p, command, t = 0, c = 0, at = 7) {
  const previous = structuredClone(p)
  const edit = projectEdit(p, t, c, at, command)
  assert.equal(typeof edit.label, 'string')
  assert.ok(edit.label.length > 0)
  assert.deepEqual(p, previous)
  const next = edit.apply()
  assert.deepEqual(p, normalize(p))
  return next
}
test('project tempo preserves source seconds, with numeric and enharmonic roots', () => {
  const p = fixture()
  assert.equal(
    apply(p, {
      action: 'setProject',
      name: 'Suite',
      root: 'D♭',
      scale: 'harmonic MINOR',
      bpm: 180,
      master: -9,
    }),
    undefined,
  )
  assert.deepEqual([p.name, p.root, p.scale, p.bpm, p.master], ['Suite', 1, 'Harmonic minor', 180, -9])
  assert.equal(p.tracks[0].clips[0].duration, 8)
  assert.equal(p.tracks[1].clips[0].duration, 12)
  for (const [root, value] of [
    ['C#', 1],
    ['Bb', 10],
    ['C♭', 11],
    ['B♯', 0],
    [9, 9],
  ]) {
    apply(p, { action: 'setProject', root })
    assert.equal(p.root, value)
  }
})
test('track creation and partial updates preserve effect defaults and every range boundary', () => {
  const p = project()
  const low = Object.fromEntries(Object.entries(fxRanges).map(([k, [l]]) => [k, l]))
  const high = Object.fromEntries(Object.entries(fxRanges).map(([k, [, h]]) => [k, h]))
  assert.deepEqual(
    apply(p, {
      action: 'addTrack',
      instrument: 'pad',
      name: 'Rain',
      pan: -1,
      volume: -60,
      color: '#aAbBcC',
      mute: true,
      fx: low,
    }),
    [0, 0],
  )
  const t = p.tracks[0]
  assert.deepEqual(t.fx, low)
  assert.equal(t.color, '#aAbBcC')
  assert.equal(t.mute, true)
  assert.deepEqual(
    apply(p, {
      action: 'setTrack',
      track: 1,
      solo: true,
      mute: false,
      pan: 1,
      volume: 12,
      instrument: 'lead',
      fx: high,
    }),
    [0, 0],
  )
  assert.deepEqual(t.fx, high)
  apply(p, { action: 'setTrack', name: 'Top', fx: { cutoff: 9000 } })
  assert.deepEqual(t.fx, { ...high, cutoff: 9000 })
  assert.deepEqual(
    [t.name, t.instrument, t.mute, t.solo, t.volume, t.pan],
    ['Top', 'lead', false, true, 12, 1],
  )
})
test('track edits keep selections in range, copy independently and can return to a blank song', () => {
  const p = fixture()
  assert.deepEqual(apply(p, { action: 'duplicateTrack' }, 0, 1), [1, 1])
  assert.equal(p.tracks[1].name, 'Keys copy')
  apply(p, { action: 'setNote', track: 2, clip: 2, note: 2, pitch: 99 })
  assert.equal(p.tracks[0].clips[1].notes[1].pitch, 64)
  assert.deepEqual(apply(p, { action: 'moveTrack', track: 2, toTrack: 4 }), [3, 0])
  assert.deepEqual(
    p.tracks.map((t) => t.name),
    ['Keys', 'Sample', 'Bass', 'Keys copy'],
  )
  assert.deepEqual(apply(p, { action: 'moveTrack', track: 4, toTrack: 1 }), [0, 0])
  assert.equal(p.tracks[0].name, 'Keys copy')
  while (p.tracks.length) {
    assert.deepEqual(apply(p, { action: 'removeTrack', track: p.tracks.length }), [
      Math.max(0, p.tracks.length - 1),
      0,
    ])
  }
  assert.deepEqual(apply(p, { action: 'addTrack' }), [0, 0])
  assert.equal(p.tracks[0].instrument, 'piano')
})
test('MIDI clip placement, move, trim, splitting through held notes and deletion use song beats', () => {
  const p = fixture()
  assert.deepEqual(
    apply(p, { action: 'addClip', name: 'End', duration: 4, notes: [note(80, 0.25, 3)] }),
    [0, 2],
  )
  assert.equal(p.tracks[0].clips[2].start, 4)
  assert.deepEqual(
    apply(p, { action: 'setClip', clip: 3, start: 12, duration: 3.5, name: 'End II', toTrack: 3 }),
    [2, 1],
  )
  assert.equal(p.tracks[0].clips.length, 2)
  assert.equal(events(p).find((e) => e.n.pitch === 80).start, 12.25)
  assert.deepEqual(apply(p, { action: 'splitClip', track: 3, clip: 2, beat: 14 }), [2, 2])
  const [left, right] = p.tracks[2].clips.slice(1)
  assert.deepEqual(left.notes, [note(80, 0.25, 1.75)])
  assert.deepEqual(right.notes, [note(80, 0, 1.25)])
  assert.equal(right.name, 'End II')
  assert.deepEqual(apply(p, { action: 'removeClip' }, 2, 2), [2, 1])
  assert.equal(p.tracks[2].clips.length, 2)
})
test('audio offsets and splits use seconds for both offline and linked audio, and forbid note patches', () => {
  for (const linked of [false, true]) {
    const p = fixture()
    const clips = p.tracks[1].clips
    if (linked) Object.assign(clips[0], { offline: false, audioId: 'saved' })
    apply(p, { action: 'setClip', track: 2, offset: 2.5 })
    assert.deepEqual(apply(p, { action: 'splitClip', track: 2 }, 0, 0, 6), [1, 1])
    assert.equal(clips[0].offset, 2.5)
    assert.equal(clips[1].offset, 3.5)
    assert.equal(clips[1].duration, 6)
    assert.equal(clips[1].fileName, 'atmosphere.wav')
    for (const cmd of [
      { action: 'addNotes', notes: [note(48, 0, 0.25)] },
      { action: 'removeNotes', notes: [1] },
      { action: 'replaceNotes', notes: [] },
      { action: 'setNote', note: 1, velocity: 0 },
    ]) {
      assert.throws(() => projectEdit(p, 1, 0, 0, cmd), /MIDI/)
    }
  }
})
test('note batches use 1-based indices, preserve order and capture values at proposal time', () => {
  const p = fixture()
  const c = p.tracks[0].clips[1]
  const command = { action: 'addNotes', notes: [{ pitch: 127, start: 1.25, duration: 0.005 }] }
  const edit = projectEdit(p, 0, 1, 0, command)
  command.notes[0].pitch = 3
  assert.deepEqual(edit.apply(), [0, 1])
  assert.deepEqual(c.notes.at(-1), note(127, 1.25, 0.005))
  assert.deepEqual(
    apply(p, { action: 'setNote', clip: 2, note: 2, pitch: 0, start: 0.125, duration: 1.5, velocity: 0 }),
    [0, 1],
  )
  assert.deepEqual(c.notes[1], note(0, 0.125, 1.5, 0))
  apply(p, { action: 'removeNotes', notes: [3, 1] }, 0, 1)
  assert.deepEqual(
    c.notes.map((n) => n.pitch),
    [0, 127],
  )
  apply(p, { action: 'replaceNotes', notes: [note(30, 0.5, 1, 1)] }, 0, 1)
  assert.deepEqual(c.notes, [note(30, 0.5, 1, 1)])
  apply(p, { action: 'replaceNotes', notes: [] }, 0, 1)
  assert.equal(c.notes.length, 0)
  assert.deepEqual(p.tracks[0].clips[0].notes, [note(48, 1, 4)])
})
test('generate 1-based chord progressions into a new or explicitly targeted track', () => {
  const p = project()
  apply(p, { action: 'setProject', root: 'A', scale: 'Harmonic minor' })
  assert.deepEqual(
    apply(p, { action: 'progression', degrees: [1, 4, 5, 1], seventh: true, beats: 2 }),
    [0, 0],
  )
  const c = p.tracks[0].clips[0]
  assert.equal(c.duration, 8)
  assert.equal(c.start, 4)
  assert.equal(c.notes.length, 16)
  assert.deepEqual(
    c.notes.filter((n) => n.start === 4).map((n) => n.pitch),
    [64, 68, 71, 74],
  )
  assert.deepEqual(
    apply(p, { action: 'progression', degrees: [5, 1], track: 1, start: 12, name: 'Cadence', velocity: 0.4 }),
    [0, 1],
  )
  assert.equal(p.tracks.length, 1)
  assert.deepEqual(p.tracks[0].clips[1].notes.at(-1), note(64, 4, 4, 0.4))
  for (const [scale, steps] of Object.entries(scales)) {
    const song = { ...project(), scale }
    apply(song, { action: 'progression', degrees: steps.map((_, index) => index + 1) })
    assert.equal(song.tracks[0].clips[0].notes.length, steps.length * 3)
  }
})

test('invalid fields, ambiguous addresses and out-of-range edits reject without touching the project', () => {
  const p = fixture()
  const before = structuredClone(p)
  const invalid = [
    null,
    [],
    true,
    'addTrack',
    {},
    { action: '__proto__' },
    { action: 'constructor' },
    { action: 'deleteFiles' },
    Object.create({ action: 'removeTrack' }),
    JSON.parse('{"action":"setTrack","__proto__":{"volume":12}}'),
    { action: 'setProject' },
    { action: 'setProject', name: '' },
    { action: 'addTrack', name: 'x'.repeat(161) },
    { action: 'setProject', name: 'song\nx' },
    { action: 'setProject', scale: 'superminor' },
    { action: 'setProject', root: 12 },
    { action: 'setProject', root: '9' },
    { action: 'setProject', bpm: Infinity },
    { action: 'setProject', master: 7 },
    { action: 'addTrack', instrument: 'constructor' },
    { action: 'removeTrack', track: 0 },
    { action: 'removeTrack', track: null },
    { action: 'setTrack', track: 4, name: 'a' },
    { action: 'setTrack', track: 2.5, name: 'b' },
    { action: 'setTrack', track: 1 },
    { action: 'setTrack', mute: 0 },
    { action: 'setTrack', pan: '0' },
    { action: 'setTrack', volume: 13 },
    { action: 'setTrack', color: '#ffffff0' },
    { action: 'setTrack', fx: { cutoff: 20001 } },
    { action: 'setTrack', fx: { open: 'a' } },
    { action: 'setTrack', fx: {} },
    { action: 'moveTrack' },
    { action: 'moveTrack', toTrack: 5 },
    { action: 'duplicateTrack', toTrack: 1 },
    { action: 'addClip', audioId: 'forged' },
    { action: 'addClip', duration: 0 },
    { action: 'setClip', duration: 1e7 },
    { action: 'setClip', start: -1 },
    { action: 'setClip', track: 1, clip: 1 },
    { action: 'setClip', toTrack: 5 },
    { action: 'setClip', offset: 1 },
    { action: 'splitClip', beat: 0 },
    { action: 'splitClip', beat: 8 },
    { action: 'splitClip', beat: 1.001 },
    { action: 'removeClip', clip: '1' },
    { action: 'removeClip', clip: 3 },
    { action: 'addNotes' },
    { action: 'addNotes', notes: [] },
    { action: 'addNotes', notes: [note(73, 1, 1), null] },
    { action: 'addNotes', notes: [{ pitch: 52, start: 1 }] },
    { action: 'addNotes', notes: [{ ...note(73, 1, 1), velocity: NaN }] },
    { action: 'addNotes', notes: [{ ...note(76, 1, 1), pitch: 128 }] },
    { action: 'addNotes', notes: [{ ...note(70, 1, 1), extra: 2 }] },
    { action: 'replaceNotes' },
    { action: 'replaceNotes', notes: [note(54, 8, 1)] },
    { action: 'setNote', pitch: 60 },
    { action: 'setNote', note: 1 },
    { action: 'setNote', note: 1, velocity: -0.1 },
    { action: 'setNote', note: 1, pitch: 1.5 },
    { action: 'removeNotes', notes: [1, 1] },
    { action: 'removeNotes', notes: [2] },
    { action: 'removeNotes', notes: [0] },
    { action: 'progression' },
    { action: 'progression', degrees: [0, 3] },
    { action: 'progression', degrees: [6], beats: 0 },
    { action: 'progression', degrees: [3], seventh: 1 },
    { action: 'progression', degrees: [1], track: 4 },
  ]
  for (const cmd of invalid) assert.throws(() => projectEdit(p, 0, 0, 0, cmd), Error, JSON.stringify(cmd))
  assert.deepEqual(p, before)
  p.scale = 'Major pentatonic'
  assert.throws(() => projectEdit(p, 0, 0, 0, { action: 'progression', degrees: [1, 6] }))
})
test('edits respect whole-project capacity and reject unsafe derived timing before applying', () => {
  const p = fixture()
  p.tracks[1].clips[0].duration = 1e6
  assert.throws(() => projectEdit(p, 0, 0, 0, { action: 'setProject', bpm: 240 }), /duration/)
  p.tracks[1].clips[0].offset = 1e6
  assert.throws(() => projectEdit(p, 1, 0, 0, { action: 'splitClip', beat: 5 }), /offset/)
  p.tracks[0].clips[0].notes = new Array(1499999)
  for (const command of [
    { action: 'addClip' },
    { action: 'addNotes', notes: [note(60, 1, 1)] },
    { action: 'duplicateTrack' },
    { action: 'progression', degrees: [1] },
  ])
    assert.throws(() => projectEdit(p, 0, 0, 0, command), /limit/)
  p.tracks = Array.from({ length: 1024 }, (_, i) => track('Track', 'piano', i))
  for (const action of ['addTrack', 'duplicateTrack'])
    assert.throws(() => projectEdit(p, 0, 0, 0, { action }), /1,024/)
  assert.equal(Object.keys(editTools).length, 15)
})
