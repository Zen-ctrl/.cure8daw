import assert from 'node:assert/strict'
import test from 'node:test'
import { clip, note, scales } from '../src/music.js'
import { fitNotes, lockedPitch } from '../src/scale-lock.js'

const piano = Object.freeze({ instrument: 'piano' })
const drums = Object.freeze({ instrument: 'drums' })
const audio = Object.freeze({ instrument: 'audio' })
const C = Object.freeze({ root: 0, scale: 'Major', tracks: Object.freeze([piano, drums, audio]) })
const enabled = Object.freeze({ snap: true, p: C, t: 0 })

test('scale lock is independent of time snapping and uses the actual input instrument', () => {
  assert.equal(lockedPitch(enabled, 61), 62)
  assert.equal(lockedPitch({ ...enabled, snapMode: 'off' }, 61), 62)
  assert.equal(lockedPitch({ ...enabled, snap: false, snapMode: 'grid' }, 61), 61)
  assert.equal(lockedPitch({ ...enabled, t: 1 }, 61), 61)
  assert.equal(lockedPitch({ ...enabled, t: 1 }, 61, piano), 62)
  assert.equal(lockedPitch(enabled, 61, drums), 61)
  assert.equal(lockedPitch(enabled, 61, audio), 61)
  assert.equal(lockedPitch({ ...enabled, t: -1 }, 61), 61)
})

test('keyboard boundaries clamp before fitting, even if the next pitch is beyond MIDI', () => {
  const state = { ...enabled, p: { ...C, root: 1, scale: 'Major pentatonic' } }
  assert.equal(lockedPitch(state, -4), 1)
  assert.equal(lockedPitch(state, 130), 125)
  assert.equal(lockedPitch({ ...state, snap: false }, -4), 0)
  assert.equal(lockedPitch({ ...state, snap: false }, 130), 127)
  assert.equal(lockedPitch(state, 130, drums), 127)
})

test('fitting agrees with nearest playable pitch across all scales, roots and octaves', () => {
  const source = clip(
    'Independent notes',
    0,
    128,
    Array.from({ length: 128 }, (_, i) => note(i, i, 0.75)),
  )
  for (const [scale, steps] of Object.entries(scales)) {
    for (let root = 0; root < 12; root++) {
      const p = { ...C, scale, root }
      const allowed = source.notes
        .map((n) => n.pitch)
        .filter((n) => steps.some((step) => (root + step) % 12 === n % 12))
      const result = fitNotes(p, piano, source)
      assert.equal(result.skipped, 0)
      assert.equal(result.changed, 128 - allowed.length)
      const state = { ...enabled, p }
      for (let pitch = 0; pitch < 128; pitch++) {
        // Ascending scan with equality preferring the higher tone.
        const expected = allowed.reduce((a, b) => (Math.abs(b - pitch) <= Math.abs(a - pitch) ? b : a))
        assert.equal(lockedPitch(state, pitch), expected)
        assert.equal(result.notes[pitch].pitch, expected)
        assert.equal(source.notes[pitch].pitch, pitch)
      }
    }
  }
})

test('later chord members protect occupied pitches throughout each note, including unsorted attacks', () => {
  const c = clip('Held notes', 8, 6, [
    note(62, 3.25, 0.5),
    note(61, 0, 2),
    note(60, 3, 1),
    note(62, 1, 0.5),
    note(61, 2, 2),
    note(61, 4, 1),
  ])
  const { notes, changed, skipped } = fitNotes(C, piano, c)
  assert.deepEqual(
    notes.map((n) => n.pitch),
    [62, 60, 60, 62, 61, 62],
  )
  assert.equal(changed, 2)
  assert.equal(skipped, 1)
})

test('a simultaneous unison gets two distinct neighboring pitches before the third voice is skipped', () => {
  const c = clip('Stack', 0, 4, [note(61, 0.5, 0.5), note(61, 0, 1), note(61, 0.5, 1), note(61, 1, 1)])
  const { notes, changed, skipped } = fitNotes(C, piano, c)
  assert.deepEqual(
    notes.map((n) => n.pitch),
    [60, 62, 61, 62],
  )
  assert.equal(changed, 3)
  assert.equal(skipped, 1)
})

test('adjacent decimal note boundaries do not create fictitious pitch conflicts', () => {
  for (const pair of [
    [61, 61],
    [62, 61],
    [61, 62],
  ]) {
    const c = clip('Adjacent', 0, 1, [note(pair[0], 0.1, 0.2), note(pair[1], 0.3, 0.2)])
    assert.deepEqual(
      fitNotes(C, piano, c).notes.map((n) => n.pitch),
      [62, 62],
    )
  }
  const overlapping = clip('Overlap', 0, 1, [note(61, 0.1, 0.2001), note(61, 0.3, 0.2)])
  assert.deepEqual(
    fitNotes(C, piano, overlapping).notes.map((n) => n.pitch),
    [62, 60],
  )
})

test('fitting preserves timings, velocity, order, metadata and the original clip for undo', () => {
  const notes = [
    { ...note(61, 0, 2, 0.58), id: 'keep', articulation: 'accent' },
    note(62, 0, 0.25, 0),
    note(61, 4, 0.5),
    note(70, 1, 0.2, 0),
    { ...note(61, 0, 1), start: -1 },
    { ...note(61, 0, 1), duration: 0 },
    note(66, 3.75, 2, 0.43),
  ].map(Object.freeze)
  const c = Object.freeze(clip('Trim', 11, 4, Object.freeze(notes)))
  const result = fitNotes(C, piano, c)
  assert.deepEqual(
    result.notes,
    notes.map((n, i) => (i === 0 ? { ...n, pitch: 62 } : i === 6 ? { ...n, pitch: 67 } : n)),
  )
  assert.equal(result.changed, 2)
  assert.equal(result.skipped, 0)
  assert.notEqual(result.notes, c.notes)
  assert.equal(fitNotes(C, piano, { ...c, notes: result.notes }).changed, 0)
})

test('uneditable sources are rejected, while empty pitched clips are valid no-ops', () => {
  const c = clip('Empty', 0, 4)
  for (const [t, source] of [
    [piano, null],
    [null, c],
    [audio, c],
    [drums, c],
    [{ ...piano, frozen: {} }, c],
    [piano, { ...c, audioId: 'sample' }],
    [piano, { ...c, offline: true }],
  ])
    assert.throws(() => fitNotes(C, t, source), /MIDI/)
  assert.deepEqual(fitNotes(C, piano, c), { notes: [], changed: 0, skipped: 0 })
})
