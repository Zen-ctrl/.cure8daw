import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chord, keys, scales } from '../src/music.js'
import { chordIdeas } from '../src/progression-aid.js'

const C = Object.freeze({ root: 0, scale: 'Major' })
const classes = (pitches) => pitches.map((n) => n % 12).sort((a, b) => a - b)
const distance = (from, to) => from.reduce((sum, n, j) => sum + Math.abs(n - to[j]), 0)

test('Major suggestions offer a cadence, a detour and a close common-tone change', () => {
  const [home, detour, shared] = chordIdeas(C, [4])
  assert.deepEqual([home.roman, detour.roman, shared.roman], ['I', 'vi', 'iii'])
  assert.deepEqual(home.pitches, [55, 60, 64])
  assert.match(home.reason, /B can rise a half step to C/)
  assert.match(shared.reason, /G and B/)
  assert.equal(chordIdeas(C, [1])[0].roman, 'V')
  assert.equal(chordIdeas(C, [6])[0].degree, 0)
})

test('Distinguishes natural minor from harmonic minor, including enharmonic leading tones', () => {
  const [minor] = chordIdeas({ root: 0, scale: 'Minor' }, [4])
  assert.equal(minor.label, 'Cm')
  assert.doesNotMatch(minor.reason, /half step/)
  const [harmonic] = chordIdeas({ root: 1, scale: 'Harmonic minor' }, [4], true)
  assert.equal(harmonic.label, 'C♯m(maj7)')
  assert.match(harmonic.reason, /B♯ can rise a half step to C♯/)
})

test('Mode suggestions point to a characteristic pitch in the proposed chord', () => {
  for (const [scale, degree, tone, reason] of [
    ['Dorian', 3, 9, 'A, the natural sixth'],
    ['Phrygian', 1, 1, 'D♭, the lowered second'],
    ['Lydian', 1, 6, 'F♯, the raised fourth'],
    ['Mixolydian', 6, 10, 'B♭, the lowered seventh'],
    ['Locrian', 4, 6, 'G♭, the lowered fifth'],
    ['Blues', 1, 6, 'G♭, the blue note'],
  ]) {
    const [first] = chordIdeas({ root: 0, scale }, [0])
    assert.equal(first.degree, degree)
    assert.ok(classes(first.pitches).includes(tone))
    assert.ok(first.reason.includes(reason), first.reason)
  }
})

test('Palette degrees stay zero-based even when the scale skips a letter or revoices a blues chord', () => {
  const pentatonic = chordIdeas({ root: 0, scale: 'Major pentatonic' }, [0])
  assert.equal(pentatonic.find((x) => x.degree === 3).roman, 'V')
  const [, second, third] = chordIdeas({ root: 0, scale: 'Blues' }, [0])
  assert.match(second.reason, /F in the bass/)
  assert.match(third.reason, /G in the bass/)
  assert.deepEqual(classes(second.pitches), classes(third.pitches))
  assert.notEqual(second.pitches[0], third.pitches[0])
})

test('History favors fresh alternatives and changes neither input nor future results', () => {
  const sequence = Object.freeze([5, 4])
  const ideas = chordIdeas(C, sequence)
  assert.equal(ideas[0].degree, 0)
  assert.ok(!ideas.some((x) => x.degree === 5))
  assert.deepEqual(chordIdeas(C, [5, 4, -1, 9, 1.5]), ideas)
  ideas[0].pitches[0] = -1
  assert.deepEqual(chordIdeas(C, sequence)[0].pitches, [55, 60, 64])
  assert.deepEqual(chordIdeas({ scale: 'Unknown', root: 0 }), [])
})

test('All roots, scales and chord sizes produce three distinct, playable suggestions within the palette', () => {
  for (const [root] of keys.entries())
    for (const [scale, steps] of Object.entries(scales))
      for (const seventh of [false, true]) {
        const p = { root, scale }
        for (let last = -1; last < steps.length; last++) {
          const ideas = chordIdeas(p, last < 0 ? [] : [last], seventh)
          assert.equal(ideas.length, 3)
          assert.equal(new Set(ideas.map((x) => x.degree)).size, 3)
          if (last < 0) assert.equal(ideas[0].degree, 0)
          for (const { degree, label, roman, pitches, reason } of ideas) {
            assert.ok(degree >= 0 && degree < steps.length && degree !== last)
            const expected = chord(p, degree, seventh)
            assert.equal(label, expected.label)
            assert.equal(roman, expected.roman)
            assert.ok(reason.length > 10 && reason.length < 75)
            assert.deepEqual(classes(pitches), classes(expected.pitches))
            assert.ok(
              pitches.every(
                (n, i) => Number.isInteger(n) && n >= 0 && n <= 127 && (!i || n > pitches[i - 1]),
              ),
            )
            if (last >= 0) {
              const before = chord(p, last, seventh).pitches
              assert.ok(distance(before, pitches) <= distance(before, expected.pitches))
            }
          }
        }
      }
})

import { fitSequence, replaceSequence, voicedChords } from '../src/progression-aid.js'
import { theoryItem } from '../src/theory-drag.js'
test('Successive idea previews, dropped chords and inserted voicings agree', () => {
  const state = {
    p: { ...C, tracks: [], bpm: 100 },
    progression: [4],
    voiceLead: [false],
    seventh: true,
    chordBeats: 2,
  }
  const heard = [...chord(C, 4, true).pitches]
  for (let i = 0; i < 12; i++) {
    const choice = chordIdeas(C, state.progression, true, state.voiceLead)[i % 3]
    heard.push(...choice.pitches)
    state.progression.push(choice.degree)
    state.voiceLead.push(true)
    assert.deepEqual(voicedChords(state).at(-1).pitches, choice.pitches)
    const dropped = theoryItem(state, 'sequence:' + (i + 1))
    assert.deepEqual(
      dropped.source.clips[0].notes.map((n) => n.pitch),
      choice.pitches,
    )
  }
  assert.deepEqual(
    theoryItem(state, 'progression').source.clips[0].notes.map((n) => n.pitch),
    heard,
  )
})
test('Mode changes retain voicing choices only for the surviving degrees', () => {
  const state = {
    p: { ...C, scale: 'Major pentatonic' },
    progression: [4, 6, 1, 2, 5],
    voiceLead: [false, false, true, true, false],
  }
  fitSequence(state)
  assert.deepEqual(state.progression, [4, 1, 2])
  assert.deepEqual(state.voiceLead, [false, true, true])
  replaceSequence(state, [0, 4])
  assert.deepEqual(state.voiceLead, [])
  assert.deepEqual(voicedChords(state).at(-1).pitches, chord(state.p, 4).pitches)
})
