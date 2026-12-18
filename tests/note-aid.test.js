import assert from 'node:assert/strict'
import test from 'node:test'
import { clip, note, scales, track } from '../src/music.js'
import { inspectNotes, invalidateNoteAid, nextOutside, spelledPitch } from '../src/note-aid.js'
import { branchProject, writableNote } from '../src/revisions.js'
import { invalidateRange } from '../src/viewport.js'

function project(notes = [], scale = 'Major', root = 0, duration = 8) {
  return { root, scale, tracks: [track('Keys', 'piano', 0, [clip('Verse', 12, duration, notes)])] }
}
const selected = (p, index = 0) => inspectNotes(p, 0, 0, index).selected

test('a clip summary never selects or changes a note', () => {
  const p = project([note(60, 1, 1), note(62, 0, 1)])
  const before = structuredClone(p)
  const result = inspectNotes(p, 0, 0)
  assert.equal(result.available, true)
  assert.equal(result.reason, '')
  assert.equal(result.key, 'C major')
  assert.deepEqual(
    result.scaleNotes.map((n) => n.name),
    ['C', 'D', 'E', 'F', 'G', 'A', 'B'],
  )
  assert.deepEqual(result.scaleNotes[6], { name: 'B', pitch: 71, degree: 7 })
  assert.equal(result.total, 2)
  assert.equal(result.outside, 0)
  assert.equal(result.firstOutside, -1)
  assert.equal(result.selected, null)
  assert.equal(nextOutside(p, 0, 0), -1)
  for (const ni of [-1, 1.5, '1', 2]) assert.equal(selected(p, ni), null)
  result.scaleNotes[0].name = 'edited'
  selected(p).chords[0].pitches[0] = 0
  assert.equal(inspectNotes(p, 0, 0).scaleNotes[0].name, 'C')
  assert.equal(selected(p).chords[0].pitches[0], 48)
  assert.deepEqual(p, before)
})

test('only audible note spans within the clip count, even on unsorted takes', () => {
  const p = project([
    note(61, 3, 0.5),
    note(62, 1, 1),
    note(63, 2, 1),
    note(66, 2, 0.5),
    note(61, 8, 1),
    note(66, 0, 1, 0),
    { ...note(68, 0, 1), start: -1 },
    { ...note(69, 0, 1), start: -0.5 },
    note(60, 7.99, 2),
  ])
  const result = inspectNotes(p, 0, 0)
  assert.equal(result.total, 6)
  assert.equal(result.outside, 3)
  assert.equal(result.firstOutside, 2)
  for (const i of [4, 5, 6]) assert.equal(selected(p, i), null)
  assert.equal(selected(p, 7).prior, null)
  assert.equal(nextOutside(p, 0, 0), 2)
  assert.equal(nextOutside(p, 0, 0, 1), 2)
  assert.equal(nextOutside(p, 0, 0, 2), 3)
  assert.equal(nextOutside(p, 0, 0, 3), 0)
  assert.equal(nextOutside(p, 0, 0, 0), 2)
  assert.equal(nextOutside(p, 0, 0, 8), 2)
  assert.equal(nextOutside(project([note(61, 0, 1)]), 0, 0, 0), 0)
})

test('empty pitched clips are inspectable, uneditable sources have a reason', () => {
  const empty = inspectNotes(project(), 0, 0)
  assert.equal(empty.available, true)
  assert.equal(empty.total, 0)
  for (const setup of [
    (p) => (p.tracks = []),
    (p) => (p.tracks[0].clips = []),
    (p) => (p.tracks[0].instrument = 'drums'),
    (p) => (p.tracks[0].instrument = 'audio'),
    (p) => (p.tracks[0].frozen = {}),
    (p) => (p.tracks[0].clips[0].audioId = 'take'),
    (p) => (p.tracks[0].clips[0].offline = 'take.wav'),
  ]) {
    const p = project([note(61, 0, 1)])
    setup(p)
    const result = inspectNotes(p, 0, 0, 0)
    assert.equal(result.available, false)
    assert.ok(result.reason)
    assert.equal(result.total, 0)
    assert.equal(result.selected, null)
    assert.equal(nextOutside(p, 0, 0), -1)
  }
})

test('pitch spelling, degrees and intervals use the written key and printed octaves', () => {
  const sharp = project([note(60, 0, 1), note(61, 1, 1)], 'Harmonic minor', 1)
  assert.equal(spelledPitch(sharp, 60), 'B♯3')
  assert.equal(selected(sharp).name, 'B♯3')
  assert.equal(selected(sharp).degree, 7)
  assert.deepEqual(selected(sharp, 1).prior, { name: 'B♯3', interval: 'Minor second up', semitones: 1 })
  assert.equal(spelledPitch(project([], 'Minor', 3), 59), 'C♭4')
  const p = project(
    [note(60, 0, 1), note(65, 0, 1), note(68, 1, 1), note(57, 1, 1), note(68, 2, 1), note(64, 3, 1)],
    'Harmonic minor',
    9,
  )
  assert.equal(selected(p, 1).prior, null)
  assert.deepEqual(selected(p, 2).prior, { name: 'F4', interval: 'Augmented second up', semitones: 3 })
  assert.deepEqual(selected(p, 4).prior, { name: 'G♯4', interval: 'Perfect unison', semitones: 0 })
  assert.deepEqual(selected(p, 5).prior, { name: 'G♯4', interval: 'Major third down', semitones: -4 })
})

test('in-key notes suggest real triads and available diatonic intervals', () => {
  const x = selected(project([note(60, 0, 1)]))
  assert.equal(x.inScale, true)
  assert.equal(x.degree, 1)
  assert.equal(x.index, 0)
  assert.deepEqual(x.neighbors, [])
  assert.deepEqual(x.chords, [
    { label: 'C', roman: 'I', degree: 1, pitches: [48, 52, 55] },
    { label: 'F', roman: 'IV', degree: 4, pitches: [53, 57, 60] },
    { label: 'Am', roman: 'vi', degree: 6, pitches: [57, 60, 64] },
  ])
  assert.deepEqual(x.harmonies, [
    { label: '3rd above', pitch: 64, name: 'E4', interval: 'Major third' },
    { label: '3rd below', pitch: 57, name: 'A3', interval: 'Minor third' },
    { label: '5th above', pitch: 67, name: 'G4', interval: 'Perfect fifth' },
  ])
})

test('recognition uses the onset, duplicate avoidance uses the whole candidate note', () => {
  const p = project([note(64, 0, 2), note(67, 1, 1), note(72, 1, 2), note(70, 1.5, 1)])
  assert.equal(selected(p, 0).chord, null)
  assert.deepEqual(selected(p, 2).chord, { label: 'C/E', roman: 'I' })
  const melody = project([note(60, 0, 1), note(64, 1, 1), note(67, 2, 1)])
  assert.equal(selected(melody, 2).chord, null)
  const full = project([
    note(60, 1, 2),
    note(64, 0, 2),
    note(67, 2, 1),
    note(57, 0, 1),
    note(57, 3, 1),
    note(57, 1, 1, 0),
  ])
  assert.equal(selected(full).chord, null)
  assert.deepEqual(
    selected(full).harmonies.map((h) => h.pitch),
    [57],
  )
})

test('outside notes offer lower and upper neighbors without overlaps or wrapping past MIDI limits', () => {
  const x = selected(project([note(61, 0, 2)]))
  assert.equal(x.degree, null)
  assert.equal(x.inScale, false)
  assert.deepEqual(x.harmonies, [])
  assert.deepEqual(x.chords, [])
  assert.deepEqual(x.neighbors, [
    { pitch: 60, name: 'C4', degree: 1 },
    { pitch: 62, name: 'D4', degree: 2 },
  ])
  assert.deepEqual(selected(project([note(61, 0, 2), note(62, 1, 1)])).neighbors, [x.neighbors[0]])
  assert.deepEqual(
    selected(project([note(0, 0, 1)], 'Major', 2)).neighbors.map((n) => n.pitch),
    [1],
  )
  assert.deepEqual(
    selected(project([note(127, 0, 1)], 'Major', 6)).neighbors.map((n) => n.pitch),
    [126],
  )
})

test('pentatonic and blues collections use actual intervals and triads', () => {
  const pent = selected(project([note(60, 0, 1)], 'Major pentatonic'))
  assert.deepEqual(pent.harmonies[1], {
    label: '4th below',
    pitch: 55,
    name: 'G3',
    interval: 'Perfect fourth',
  })
  assert.deepEqual(
    pent.chords.map((c) => c.label),
    ['C', 'Am'],
  )
  const blue = selected(project([note(66, 0, 1)], 'Blues'))
  assert.deepEqual(
    blue.chords.map((c) => c.label),
    ['Cdim', 'E♭m'],
  )
  for (const scale of Object.keys(scales)) {
    for (let root = 0; root < 12; root++) {
      const p = project([], scale, root)
      const pitches = inspectNotes(p, 0, 0).scaleNotes.map((n) => n.pitch)
      const inScale = (n) => scales[scale].includes((n + 12 - root) % 12)
      for (const pitch of pitches) {
        p.tracks[0].clips[0].notes = [note(pitch, 0, 1)]
        const x = selected(p)
        assert.ok(x.inScale)
        for (const h of x.harmonies) {
          assert.ok(inScale(h.pitch))
          assert.ok(h.pitch !== x.pitch)
          assert.ok(h.interval && h.name && h.label)
        }
        if (scales[scale].length === 7) assert.equal(x.chords.length, 3)
        for (const c of x.chords) {
          assert.equal(c.pitches.length, 3)
          assert.ok(c.pitches.every(inScale))
          assert.ok(c.pitches.some((n) => n % 12 === pitch % 12))
        }
      }
    }
  }
})

test('trims, key changes, edits, drag invalidation and undo update the count and navigation', () => {
  const p = project([note(60, 0, 1), note(66, 2, 1)])
  const c = p.tracks[0].clips[0]
  assert.equal(nextOutside(p, 0, 0), 1)
  c.duration = 2
  assert.equal(inspectNotes(p, 0, 0).total, 1)
  assert.equal(nextOutside(p, 0, 0), -1)
  c.duration = 4
  p.root = 7
  assert.equal(nextOutside(p, 0, 0), -1)
  const before = branchProject(p)
  const moved = writableNote(c, 0)
  moved.pitch = 61
  assert.equal(nextOutside(p, 0, 0), 0)
  assert.equal(nextOutside(before, 0, 0), -1)
  moved.pitch = 64
  invalidateRange(c.notes)
  invalidateNoteAid(c.notes)
  assert.equal(nextOutside(p, 0, 0), -1)
  assert.equal(selected(before).pitch, 60)
})

test('changing selection in a large clip reuses the chronological and visibility indexes', () => {
  let reads = 0
  const notes = new Proxy(
    Array.from({ length: 10000 }, (_, i) => note(i % 2 ? 61 : 60, i, 0.5)),
    {
      get(target, key) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads++
        return target[key]
      },
    },
  )
  const p = project(notes, 'Major', 0, notes.length)
  assert.equal(inspectNotes(p, 0, 0, 9001).outside, 5000)
  reads = 0
  assert.equal(selected(p, 8888).index, 8888)
  assert.equal(nextOutside(p, 0, 0, 8888), 8889)
  assert.ok(reads < 600, `Read ${reads} of ${notes.length} notes on a selection change`)
})
