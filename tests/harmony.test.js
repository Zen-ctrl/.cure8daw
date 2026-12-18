import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyzeChord, analyzeArrangement, analyzeClip, progression } from '../src/harmony.js'
import { scales, keys, spell, scaleDegree, chord, clip, track, note, demo } from '../src/music.js'

const C = { root: 0, scale: 'Major' }
const build = (notes, offset = 0, duration = 4, voice = 'piano') =>
  track(voice, voice, 0, [clip('Voicing', offset, duration, notes)])
const block = (pitches, start = 0, duration = 4) => pitches.map((p) => note(p, start, duration))
const names = (p) => scales[p.scale].map((n) => spell(p, p.root + n))
const scaleChords = (p, seventh = false) => scales[p.scale].map((_, i) => chord(p, i, seventh))

test('Scale spelling follows degree letters, including leading tones across the octave', () => {
  assert.deepEqual(names({ root: 1, scale: 'Harmonic minor' }), ['C♯', 'D♯', 'E', 'F♯', 'G♯', 'A', 'B♯'])
  assert.deepEqual(names({ root: 3, scale: 'Minor' }), ['E♭', 'F', 'G♭', 'A♭', 'B♭', 'C♭', 'D♭'])
  assert.deepEqual(names({ root: 6, scale: 'Major' }), ['F♯', 'G♯', 'A♯', 'B', 'C♯', 'D♯', 'E♯'])
  assert.deepEqual(names({ root: 0, scale: 'Harmonic major' }), ['C', 'D', 'E', 'F', 'G', 'A♭', 'B'])
  for (const [root] of keys.entries())
    for (const [scale, steps] of Object.entries(scales)) {
      if (steps.length !== 7) continue
      const p = { root, scale }
      assert.equal(new Set(names(p).map((n) => n[0])).size, 7)
      steps.forEach((n, i) => assert.equal(scaleDegree(p, root + n).degree, i + 1))
    }
})

test('Triad and seventh names and Roman numerals describe the tones generated', () => {
  assert.deepEqual(
    scaleChords(C).map((c) => c.roman),
    ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'],
  )
  assert.deepEqual(
    scaleChords(C, true).map((c) => c.roman),
    ['Imaj7', 'ii7', 'iii7', 'IVmaj7', 'V7', 'vi7', 'viiø7'],
  )
  const am = { root: 9, scale: 'Harmonic minor' }
  assert.deepEqual(
    scaleChords(am, true).map((c) => c.label),
    ['Am(maj7)', 'Bm7♭5', 'C+maj7', 'Dm7', 'E7', 'Fmaj7', 'G♯dim7'],
  )
  assert.deepEqual(
    scaleChords(am, true).map((c) => c.roman),
    ['i(maj7)', 'iiø7', 'III+maj7', 'iv7', 'V7', 'VImaj7', 'vii°7'],
  )
  assert.deepEqual(
    scaleChords({ ...C, scale: 'Harmonic major' }).map((c) => c.roman),
    ['I', 'ii°', 'iii', 'iv', 'V', 'VI+', 'vii°'],
  )
})

test('Every seven-note mode in every key round-trips through all triad and seventh inversions', () => {
  for (const [root] of keys.entries())
    for (const [scale, tones] of Object.entries(scales)) {
      if (tones.length !== 7) continue
      const p = { root, scale }
      for (const seventh of [false, true])
        for (const c of scaleChords(p, seventh)) {
          for (let j = 0; j < c.pitches.length; j++) {
            const notes = c.pitches.map((n, k) => (k < j ? n + 12 : n))
            const match = analyzeChord(p, notes)
            assert.equal(match.root, c.root)
            assert.equal(match.quality, c.quality)
            assert.equal(match.roman, c.roman)
            assert.equal(match.inversion, j)
            assert.equal(match.bass, c.pitches[j] % 12)
          }
        }
    }
})

test('Exact chords recognize slash bass, chromatic degrees, extensions and doubled notes', () => {
  assert.equal(analyzeChord(C, [72, 67, 64, 72, 76]).label, 'C/E')
  assert.equal(analyzeChord(C, [64, 67, 71, 72]).label, 'Cmaj7/E')
  assert.equal(analyzeChord(C, [67, 71, 74, 77, 81]).label, 'G9')
  assert.equal(analyzeChord(C, [71, 74, 77, 79, 81]).inversion, 1)
  assert.equal(analyzeChord(C, [60, 65, 67]).label, 'Csus4')
  assert.equal(analyzeChord(C, [58, 62, 65]).label, 'B♭')
  assert.equal(analyzeChord(C, [58, 62, 65]).roman, '♭VII')
  assert.equal(analyzeChord(C, [63, 67, 70]).roman, '♭III')
  assert.equal(analyzeChord({ root: 1, scale: 'Harmonic minor' }, [56, 60, 63, 66]).label, 'G♯7')
  for (const pitches of [
    [],
    [60],
    [60, 72, 84],
    [60, 64, 76],
    [60, 61, 62],
    [60, 65, NaN],
    [-1, 0, 65, 128],
  ]) {
    assert.equal(analyzeChord(C, pitches), null)
  }
})

test('Arrangement analysis combines overlapping voices across tracks at absolute positions', () => {
  const p = {
    ...C,
    tracks: [build([note(60, 0, 4)], 8), build([note(64, 0.5, 4)], 8, 3), build([note(67, 0, 4)], 9)],
  }
  const events = analyzeArrangement(p)
  assert.deepEqual(
    events.map((c) => [c.start, c.duration, c.label]),
    [[9, 2, 'C']],
  )
  assert.deepEqual(analyzeClip(p, 0, 0), [])
  p.tracks[2].mute = true
  assert.deepEqual(analyzeArrangement(p), [])
  p.tracks[2].mute = false
  p.tracks[1].solo = true
  assert.deepEqual(analyzeArrangement(p), [])
  p.tracks.forEach((t) => {
    t.solo = true
  })
  assert.equal(analyzeArrangement(p)[0].roman, 'I')
  p.tracks[0].volume = -60
  assert.deepEqual(analyzeArrangement(p), [])
})

test('Clip analysis uses clip-relative time, trims notes and omits drums and silent notes', () => {
  const p = {
    ...C,
    tracks: [
      build([...block([60, 64, 67], 1, 8), note(71, 1, 3, 0)], 8),
      build(block([36, 38, 42, 46]), 8, 4, 'drums'),
    ],
  }
  assert.deepEqual(
    analyzeClip(p, 0, 0).map((c) => [c.start, c.duration, c.label]),
    [[1, 3, 'C']],
  )
  assert.deepEqual(
    analyzeArrangement(p).map((c) => [c.start, c.duration, c.label]),
    [[9, 3, 'C']],
  )
  assert.deepEqual(analyzeClip(p, 1, 0), [])
  assert.deepEqual(analyzeClip(p, 7, 4), [])
  p.tracks[1].solo = true
  assert.deepEqual(analyzeArrangement(p), [])
})

test('Non-overlapping melody and very short note-off overlaps remain unlabeled', () => {
  for (const notes of [
    [note(60, 0, 1), note(64, 1, 1), note(67, 2, 1)],
    [note(60, 0, 1.01), note(64, 0, 1.01), note(67, 1, 1)],
  ]) {
    assert.deepEqual(analyzeArrangement({ ...C, tracks: [build(notes)] }), [])
  }
})

test('Rearticulations, a short passing tone and overlapping copies leave one sustained chord', () => {
  const notes = [
    ...block([60, 64, 67]),
    note(60, 0.5, 0.4),
    note(59, 0.8, 0.08),
    note(62, 1.5, 0.5),
    note(67, 2, 1),
    note(58, 3, 0.08),
  ]
  const events = analyzeArrangement({ ...C, tracks: [build(notes)] })
  assert.deepEqual(
    events.map((c) => [c.label, c.start, c.duration]),
    [['C', 0, 4]],
  )
  const separated = analyzeArrangement({
    ...C,
    tracks: [build([...block([60, 64, 67], 0, 1), ...block([60, 64, 67], 2, 1)])],
  })
  assert.equal(separated.length, 2)
})

test('A brief high melody note does not change the root of a held seventh', () => {
  const p = { ...C, tracks: [build(block([60, 64, 67, 71])), build([note(81, 0, 0.5)])] }
  assert.deepEqual(
    analyzeArrangement(p).map((c) => c.label),
    ['Cmaj7'],
  )
})

test('Progressions are transposition-invariant and repeated voicings are collapsed', () => {
  for (const [root] of keys.entries()) {
    const p = { root, scale: 'Major' }
    const cad = [1, 4, 0].map((i) => chord(p, i, true))
    assert.deepEqual(progression(p, cad), { label: 'Major ii–V–I', roman: 'ii7 → V7 → Imaj7' })
    assert.equal(
      progression(
        p,
        [0, 4, 5, 3, 0, 4, 5, 3].map((i) => chord(p, i)),
      ).label,
      'Pop progression',
    )
  }
  const p = demo()
  const chords = analyzeClip(p, 0, 0)
  assert.equal(progression(p, chords).roman, 'i7 → VImaj7 → IIImaj7 → VII7')
  assert.equal(progression(p, chords).label, 'Minor pop progression')
  assert.deepEqual(progression(p, []), { label: '', roman: '' })
})

test('Theory caches only the current revision and source, including when changing clip or undoing', async () => {
  const { theory } = await import('../src/theory.js')
  const t = build(block([60, 64, 67]))
  t.clips.push(clip('Second', 4, 4, block([62, 65, 69])))
  const s = { p: { ...C, tracks: [t] }, t: 0, c: 0, revision: 1, progression: [], chordBeats: 4 }
  const result = () => theory(s).split('harmonyStrip detected')[1]
  assert.match(result(), /hearMidi:60,64,67/)
  s.c = 1
  assert.match(result(), /hearMidi:62,65,69/)
  s.songHarmony = true
  assert.match(result(), /hearMidi:60,64,67.*hearMidi:62,65,69/)
  const prev = structuredClone(s.p)
  t.mute = true
  s.revision++
  assert.doesNotMatch(result(), /hearMidi/)
  s.p = prev
  assert.match(result(), /hearMidi:60,64,67/)
  s.revision = undefined
  s.p.tracks[0].mute = true
  assert.doesNotMatch(result(), /hearMidi/)
})
