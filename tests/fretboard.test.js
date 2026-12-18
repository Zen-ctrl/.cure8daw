import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assignTab, tunings } from '../src/fretboard.js'

const note = (pitch, start = 0, duration = 1, velocity = 0.8) => ({ pitch, start, duration, velocity })
const chord = (...pitches) => pitches.map((p) => note(p))
const frets = (tab) => tab.notes.map((n) => n.fret)

function verify(source, options = {}) {
  const before = structuredClone(source)
  const tab = assignTab(source, options)
  assert.deepEqual(source, before)
  const ends = Array(tab.strings.length).fill(0)
  assert.equal(tab.notes.length, source.length)
  for (const n of tab.notes.slice().sort((a, b) => a.start - b.start)) {
    const { index, string, fret, warning, ...original } = n
    assert.deepEqual(original, source[index])
    assert.equal(tab.notes[index], n)
    if (string == null) {
      assert.equal(fret, null)
      assert.ok(warning && tab.warnings.includes(warning))
      continue
    }
    assert.ok(Number.isInteger(string) && string >= 1 && string <= tab.strings.length)
    assert.ok(Number.isInteger(fret) && fret >= 0 && fret + (options.capo ?? 0) <= (options.maxFret ?? 24))
    assert.equal(tab.strings[string - 1] + fret, n.pitch)
    assert.ok(n.start + 1e-8 >= ends[string - 1], 'No string may play two overlapping notes')
    ends[string - 1] = n.start + n.duration
  }
  return tab
}

test('standard E, Drop D and four-string bass use sounding pitches with high string first', () => {
  for (const [tuning, open] of Object.entries({
    standard: [40, 45, 50, 55, 59, 64],
    dropD: [38, 45, 50, 55, 59, 64],
    bass: [28, 33, 38, 43],
  })) {
    assert.deepEqual(tunings[tuning].open, open)
    const tab = verify(chord(...open), { tuning })
    assert.deepEqual(tab.strings, open.slice().reverse())
    assert.deepEqual(
      frets(tab),
      open.map(() => 0),
    )
    assert.deepEqual(tab.warnings, [])
  }
})

test('typical six- and five-string voicings choose familiar first-position chord shapes', () => {
  assert.deepEqual(frets(verify(chord(40, 47, 52, 56, 59, 64))), [0, 2, 2, 1, 0, 0])
  assert.deepEqual(frets(verify(chord(48, 52, 55, 60, 64))), [3, 2, 0, 1, 0])
  assert.deepEqual(frets(verify(chord(45, 52, 57, 60, 64))), [0, 2, 2, 1, 0])
  assert.deepEqual(frets(verify(chord(43, 47, 50, 55, 59, 67))), [3, 2, 0, 0, 0, 3])
  assert.deepEqual(frets(verify(chord(50, 57, 62, 66))), [0, 2, 3, 2])
})

test('capos change open pitches and reduce the last available fret, without retuning the clip', () => {
  const tab = verify(chord(42, 47, 52, 57, 61, 66), { capo: 2 })
  assert.deepEqual(tab.strings, [66, 61, 57, 52, 47, 42])
  assert.deepEqual(frets(tab), [0, 0, 0, 0, 0, 0])
  const edges = verify(chord(41, 84, 85), { maxFret: 20, capo: 2 })
  assert.deepEqual(frets(edges), [null, 18, null])
  assert.equal(edges.warnings.length, 2)
  assert.match(edges.notes[0].warning, /out of range/)
  assert.deepEqual(frets(verify(chord(38), { tuning: 'dropD' })), [0])
  assert.deepEqual(frets(verify(chord(38))), [null])
})

test('lookahead preserves an upcoming high string while an earlier note rings', () => {
  const notes = [note(88, 1, 1), note(64, 0, 2), note(88, 2, 1)]
  const tab = verify(notes)
  assert.equal(tab.notes[0].string, 1)
  assert.notEqual(tab.notes[1].string, 1)
  assert.ok(tab.notes.every((n) => n.string !== null))
  assert.deepEqual(tab, assignTab(notes))
})

test('sustain and unison collisions never overwrite a held note or invent a pitch', () => {
  const tab = verify([note(40, 0, 1), note(40, 0.5, 0.25), note(40, 1, 1)])
  assert.deepEqual(frets(tab), [0, null, 0])
  assert.match(tab.notes[1].warning, /sustaining/)
  const doubled = verify(chord(60, 60))
  assert.equal(new Set(doubled.notes.map((n) => n.string)).size, 2)
  assert.ok(doubled.notes.every((n) => n.string))
  const full = verify(chord(40, 45, 50, 55, 59, 64, 68))
  assert.equal(full.notes.filter((n) => n.string).length, 6)
  assert.ok(full.warnings.some((w) => w.includes('no free string')))
})

test('a descending passage can stay high on the neck and leave first position for later', () => {
  const tab = verify([76, 74, 72, 71, 69, 67, 65].map((p, i) => note(p, i / 2, 0.5)))
  assert.ok(tab.notes.every((n) => n.fret >= 9 && n.fret <= 14))
  assert.deepEqual(tab.warnings, [])
  const repeated = verify([note(40, 0, 0.1 + 0.2), note(40, 0.3, 0.4)])
  assert.deepEqual(frets(repeated), [0, 0])
})

test('hand stretches are flagged separately from out-of-range notes', () => {
  const tab = verify(chord(41, 88))
  assert.deepEqual(frets(tab), [1, 24])
  assert.ok(tab.warnings.some((w) => w.includes('stretch')))
  assert.ok(tab.notes.every((n) => !n.warning))
})

test('bad input never silently selects a different instrument or rounds notes', () => {
  assert.throws(() => assignTab([], { tuning: 'not-a-tuning' }), RangeError)
  assert.throws(() => assignTab([], { capo: 1.5 }), RangeError)
  assert.throws(() => assignTab([], { capo: 21, maxFret: 20 }), RangeError)
  const bad = verify([note(60.5), note(120), note(60, 0, 0), note(60, -1)])
  assert.deepEqual(frets(bad), [null, null, null, null])
  assert.deepEqual(assignTab([]).notes, [])
})

test('dense unsorted polyphony keeps pitch, capo offset, timing and string occupancy exact', () => {
  let seed = 12345
  const rand = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 2 ** 32
  for (const tuning of Object.keys(tunings)) {
    const notes = Array.from({ length: 120 }, () =>
      note(
        30 + Math.floor(rand() * 60),
        Math.floor(rand() * 48) / 4,
        (1 + Math.floor(rand() * 6)) / 4,
        rand(),
      ),
    )
    const tab = verify(notes, { tuning, capo: 3 })
    assert.ok(tab.notes.some((n) => n.string))
  }
})

test('thousands of layered unisons use only eligible strings and favor the strongest attack', () => {
  const notes = Array.from({ length: 2000 }, (_, i) => note(88, 0, 1, i / 2000))
  const tab = verify(notes)
  assert.equal(tab.warnings.length, 1999)
  assert.equal(tab.notes.at(-1).fret, 24)
})

test('position search retains the last played string even after a release', () => {
  // The open D and the fifth fret on the A string share a hand position.
  // Keeping both paths avoids a needless excursion from A to D and back to low E.
  const tab = verify([71, 58, 49, 50, 43, 46].map((n, i) => note(n, i, 1)))
  assert.deepEqual(
    tab.notes.slice(2, 5).map((n) => n.string),
    [5, 5, 6],
  )
  assert.deepEqual(tab.warnings, [])
})
