import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  writtenKey,
  staffPitch,
  drumKey,
  drumName,
  autoPart,
  scoreSource,
  pageNotes,
  parts,
} from '../src/notation.js'
import { scales, note, clip } from '../src/music.js'

test('concert C maps to written pitch and key for saxophones and fretted instruments', () => {
  const p = { root: 0, scale: 'Major' }
  for (const [part, sig, expected] of [
    ['piano', 'C', 'c/4'],
    ['viola', 'C', 'c/4'],
    ['altoSax', 'A', 'a/4'],
    ['tenorSax', 'D', 'd/5'],
    ['sopranoSax', 'D', 'd/4'],
    ['bariSax', 'A', 'a/5'],
    ['guitar', 'C', 'c/5'],
    ['bassTab', 'C', 'c/5'],
  ]) {
    const key = writtenKey(p, part)
    assert.equal(key.signature, sig)
    assert.equal(staffPitch(key, 60), expected)
  }
  assert.deepEqual(p, { root: 0, scale: 'Major' })
})
test('staff spellings keep octave crossings and harmonic alterations', () => {
  const pitch = (root, scale, n) => staffPitch(writtenKey({ root, scale }, 'piano'), n)
  assert.equal(pitch(1, 'Harmonic minor', 60), 'b#/3')
  assert.equal(pitch(3, 'Minor', 59), 'cb/4')
  assert.equal(pitch(0, 'Harmonic major', 68), 'ab/4')
  assert.equal(pitch(9, 'Harmonic minor', 68), 'g#/4')
  assert.equal(writtenKey({ root: 5, scale: 'Harmonic minor' }, 'altoSax').signature, 'F')
  assert.equal(writtenKey({ root: 11, scale: 'Lydian' }, 'treble').signature, 'F#')
  assert.equal(writtenKey({ root: 3, scale: 'Minor' }, 'treble').signature, 'Gb')
})
test('every written pitch decodes to the original MIDI value plus the part transposition', () => {
  const pitchClasses = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
  for (let root = 0; root < 12; root++)
    for (const scale of Object.keys(scales))
      for (const part of Object.keys(parts)) {
        const key = writtenKey({ root, scale }, part)
        for (let note = 0; note <= 127; note++) {
          const str = staffPitch(key, note)
          const [, letter, acc, oct] = str.match(/^([a-g])([b#]{0,2})\/(-?\d+)$/)
          assert.equal(
            12 * (Number(oct) + 1) + pitchClasses[letter] + acc.length * (acc[0] === 'b' ? -1 : 1),
            note + key.shift,
          )
        }
      }
})
test('kit mapping distinguishes kick, snare, closed and open hats and fallback sounds', () => {
  assert.equal(drumKey(36), 'f/4')
  assert.equal(drumKey(38), 'c/5')
  assert.equal(drumKey(42), 'g/5/x2')
  assert.notEqual(drumKey(42), drumKey(46))
  assert.match(drumName(112), /112/)
  assert.equal(autoPart({ instrument: 'drums', name: 'Guitar drums' }), 'kit')
  assert.equal(autoPart({ name: 'Tenor sax solo' }), 'tenorSax')
  assert.equal(autoPart({ name: 'Bass guitar' }), 'bassTab')
})
test('track mode respects arrangement offsets, clip trims and audio gaps', () => {
  const a = clip('a', 3, 3, [note(60, 1, 5), note(70, 4, 1)])
  const b = clip('b', 12, 4, [note(67, 0.5, 0.5)])
  const t = { name: 'Synth', clips: [a, b, { audioId: 'id', duration: 42, start: 32, notes: [] }] }
  const s = { p: { tracks: [t] }, t: 0, c: 0, score: { scope: 'clip' } }
  const saved = structuredClone(t)
  assert.deepEqual(scoreSource(s), a)
  s.score.scope = 'track'
  const source = scoreSource(s)
  assert.equal(source.duration, 16)
  assert.deepEqual(source.notes, [note(60, 4, 2), note(67, 12.5, 0.5)])
  assert.deepEqual(pageNotes(source, 3, 1), [{ ...source.notes[1], index: 1 }])
  assert.deepEqual(t, saved)
  s.liveTake = clip('Take', 20, 4, [note(61, 0, 1)])
  assert.equal(scoreSource(s), s.liveTake)
})
test('page edges retain held notes and hide silent and disconnected notes', () => {
  const c = clip('Phrase', 0, 10, [note(54, 0, 0.5), note(56, 2, 5), note(65, 7, 1, 0), note(76, 9, 3)])
  assert.deepEqual(
    pageNotes(c, 1, 1).map((n) => n.index),
    [1],
  )
  assert.equal(pageNotes(c, 2, 1)[0].duration, 1)
  assert.equal(c.notes.at(-1).duration, 3)
})

test('indexed windows match flattened notes across trims, unsorted starts, silent notes and clip boundaries', () => {
  const data = Array.from({ length: 3200 }, (_, i) =>
    note(30 + (i % 61), ((i * 757) % 3200) / 16, ((i % 73) + 1) / 12, i % 17 === 0 ? 0 : 0.75),
  )
  const a = clip('A', 4, 175, data)
  const b = clip('B', 124, 7, [note(64, 6.5, 1), note(47, 1, 3), note(71, 9, 3)])
  const c = clip('C', 220, 8, [note(40, 3, 4)])
  const t = { name: 'Main', clips: [a, b, { ...c, offline: true }, c] }
  const state = { p: { tracks: [t] }, t: 0, c: 0, score: { scope: 'track' }, revision: 1 }
  for (const scope of ['track', 'clip']) {
    state.score.scope = scope
    const flat = scoreSource({ ...state, revision: undefined })
    for (const grid of [8, 16, 32])
      for (const bar of [0, 1, 12, 29, 30, 31, 32, 42, 44, 54, 55, 56]) {
        assert.deepEqual(pageNotes(scoreSource(state), bar, 2, grid), pageNotes(flat, bar, 2, grid))
      }
    assert.deepEqual(scoreSource(state), flat)
  }
})
test('revision, focus and undo invalidate score indexes and lazy track reads preserve note numbers', () => {
  const p = {
    tracks: [
      { name: 'One', clips: [clip('a', 0, 12, [note(60, 0, 1), note(80, 25, 2)])] },
      { name: 'Two', clips: [clip('b', 4, 12, [note(64, 1, 2)])] },
    ],
  }
  const state = { p, t: 0, c: 0, score: { scope: 'track' }, revision: 1 }
  const read = () => pageNotes(scoreSource(state), 0, 4).map((n) => [n.index, n.start, n.pitch])
  assert.deepEqual(read(), [[0, 0, 60]])
  state.t = 1
  assert.deepEqual(read(), [[0, 5, 64]])
  const saved = structuredClone(state.p)
  p.tracks[1].clips[0].notes.push(note(65, 2, 1))
  state.revision++
  assert.deepEqual(read(), [
    [0, 5, 64],
    [1, 6, 65],
  ])
  state.p = saved
  assert.deepEqual(read(), [[0, 5, 64]])
})
test('outside attacks can break ties but cannot change tab warnings or sax range on the visible page', async () => {
  const { rhythmMeasures, displayedNotes } = await import('../src/rhythm.js')
  const { assignTab } = await import('../src/fretboard.js')
  const source = clip('Edges', 0, 12, [
    note(112, 3, 1),
    note(64, 3, 2),
    note(72, 7, 1),
    note(4, 8, 1),
    note(72, 8, 1),
  ])
  const nearby = pageNotes(source, 1, 1, 16)
  const measures = rhythmMeasures(nearby, { grid: 16, startBar: 1, barCount: 1, endBeat: source.duration })
  const notes = displayedNotes(nearby, measures)
  assert.equal(measures[0].events[0].notes[0].tieIn, true)
  assert.equal(measures[0].events.at(-1).notes[0].tieOut, false)
  assert.deepEqual(
    notes.map((n) => n.index),
    [1, 2],
  )
  assert.deepEqual(assignTab(notes).warnings, [])
})
