import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rhythmMeasures } from '../src/rhythm.js'

const note = (pitch, start, duration, velocity = 0.8) => ({ pitch, start, duration, velocity })
const summarize = (measure) =>
  measure.events.map((e) => [
    e.start,
    e.value + (e.dots ? '.' : '') + (e.rest ? 'r' : ''),
    e.notes.map((n) => n.pitch),
  ])
const ties = (measure) =>
  measure.events.filter((e) => !e.rest).map((e) => e.notes.map((n) => [n.index, n.tieIn, n.tieOut]))

test('empty bars have a single whole rest and retain absolute bar positions', () => {
  const score = rhythmMeasures([], { startBar: 10, barCount: 2 })
  assert.deepEqual(
    score.map((m) => [m.bar, m.start, summarize(m)]),
    [
      [10, 40, [[40, 'wr', []]]],
      [11, 44, [[44, 'wr', []]]],
    ],
  )
  assert.equal(rhythmMeasures([]).length, 4)
  assert.deepEqual(rhythmMeasures([], { barCount: 0 }), [])
})

test('display quantization preserves short attacks, explicit indices and the original performance', () => {
  const source = Object.freeze([
    Object.freeze({ ...note(67, 0.02, 1.45, 0.42), index: 89 }),
    Object.freeze(note(60, 0, 1.51)),
    Object.freeze(note(71, 1.48, 0.01)),
  ])
  const [m] = rhythmMeasures(source, { barCount: 1 })
  assert.deepEqual(summarize(m), [
    [0, 'q.', [60, 67]],
    [1.5, '16', [71]],
    [1.75, '16r', []],
    [2, 'hr', []],
  ])
  assert.deepEqual(
    m.events[0].notes.map((n) => [n.index, n.velocity]),
    [
      [1, 0.8],
      [89, 0.42],
    ],
  )
  assert.equal(source[0].start, 0.02)
})

test('all three straight grids choose only representable dotted and short values', () => {
  for (const [grid, short, dotted] of [
    [8, '8', 'q.'],
    [16, '16', '8.'],
    [32, '32', '16.'],
  ]) {
    const u = 4 / grid
    const [m] = rhythmMeasures([note(72, 0, u * 3), note(60, 2.001, 0.001)], { grid })
    const pitched = summarize(m).filter(([, , notes]) => notes.length)
    assert.deepEqual(pitched, [
      [0, dotted, [72]],
      [2, short, [60]],
    ])
  }
  const [first, second] = rhythmMeasures([note(48, 0, 3), note(55, 4, 4)])
  assert.deepEqual(summarize(first), [
    [0, 'h.', [48]],
    [3, 'qr', []],
  ])
  assert.deepEqual(summarize(second), [[4, 'w', [55]]])
})

test('split overlapping notes as a single voice and tie only sustained chord members', () => {
  const [m] = rhythmMeasures([note(67, 1, 2), note(60, 0, 2), note(72, 1, 1), note(67, 3, 1)])
  assert.deepEqual(summarize(m), [
    [0, 'q', [60]],
    [1, 'q', [60, 67, 72]],
    [2, 'q', [67]],
    [3, 'q', [67]],
  ])
  assert.deepEqual(ties(m), [
    [[1, false, true]],
    [
      [1, true, false],
      [0, false, true],
      [2, false, false],
    ],
    [[0, true, false]],
    [[3, false, false]],
  ])
})

test('syncopation ties across beats and bar boundaries, with independent page edges', () => {
  const input = [note(64, 2.5, 3)]
  const [a, b] = rhythmMeasures(input, { barCount: 2 })
  assert.deepEqual(summarize(a), [
    [0, 'hr', []],
    [2, '8r', []],
    [2.5, '8', [64]],
    [3, 'q', [64]],
  ])
  assert.deepEqual(ties(a), [[[0, false, true]], [[0, true, true]]])
  assert.deepEqual(summarize(b), [
    [4, 'q.', [64]],
    [5.5, '8r', []],
    [6, 'hr', []],
  ])
  assert.deepEqual(ties(b), [[[0, true, false]]])
  assert.deepEqual(rhythmMeasures(input, { barCount: 1 }), [a])
  assert.deepEqual(rhythmMeasures(input, { startBar: 1, barCount: 1 }), [b])
})

test('unisons collapse, retriggers break ties and an older sustained key can continue', () => {
  const input = [note(62, 0, 7), note(62, 0, 2), note(62, 4, 1)]
  const [a, b] = rhythmMeasures(input, { barCount: 2 })
  assert.deepEqual(ties(a), [[[0, false, false]]])
  assert.deepEqual(ties(b), [[[2, false, true]], [[0, true, false]]])
  assert.deepEqual(rhythmMeasures(input, { barCount: 1 }), [a])
  assert.deepEqual(rhythmMeasures(input, { startBar: 1, barCount: 1 }), [b])
})

test('clip end trims tails, retains the final playable tick and clears outgoing ties', () => {
  const [tiny] = rhythmMeasures([note(60, 0, 0.01)], { endBeat: 0.01 })
  assert.deepEqual(summarize(tiny)[0], [0, '16', [60]])
  const notes = [note(60, 0, 12), note(64, 3.99, 1), note(69, 4, 1)]
  const [first, second] = rhythmMeasures(notes, { barCount: 2, endBeat: 4 })
  assert.deepEqual(summarize(first).at(-1), [3.75, '16', [60, 64]])
  assert.ok(first.events.at(-1).notes.every((n) => !n.tieOut))
  assert.deepEqual(summarize(second), [[4, 'wr', []]])
})

test('late viewport keeps crossing notes and excludes distant or invalid data', () => {
  const notes = [note(55, 0, 0.5), null, note(-1, 0, 1e6), note(56, 0, NaN), note(64, 0, 900010)]
  const [m] = rhythmMeasures(notes, { startBar: 225000, barCount: 1 })
  assert.deepEqual(summarize(m), [[900000, 'w', [64]]])
  assert.deepEqual(ties(m), [[[4, true, true]]])
  for (const o of [{ grid: 12 }, { barCount: -1 }, { startBar: 1.5 }, { endBeat: NaN }]) {
    assert.throws(() => rhythmMeasures([], o), RangeError)
  }
})

test('dense passages fill every bar exactly and render identically across page boundaries', () => {
  let seed = 7
  function rng() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  const input = Array.from({ length: 180 }, () =>
    note(50 + Math.floor(8 * rng()), rng() * 48, 0.01 + rng() * 5, rng()),
  )
  const units = { w: 4, h: 2, q: 1, 8: 0.5, 16: 0.25, 32: 0.125 }
  for (const grid of [8, 16, 32]) {
    const score = rhythmMeasures(input, { grid, barCount: 14 })
    let previous = []
    for (const m of score) {
      assert.deepEqual(rhythmMeasures(input, { grid, startBar: m.bar, barCount: 1 }), [m])
      let cursor = m.start
      for (const e of m.events) {
        assert.equal(e.start, cursor)
        assert.equal(e.duration, units[e.value] * (e.dots ? 1.5 : 1))
        assert.equal(e.rest, !e.notes.length)
        assert.equal(((e.duration * grid) / 4) % 1, 0)
        const incoming = e.notes.filter((n) => n.tieIn).map((n) => n.pitch)
        assert.deepEqual(
          incoming,
          previous.filter((n) => n.tieOut).map((n) => n.pitch),
        )
        e.notes.forEach((n, i) => {
          assert.equal(n.pitch, input[n.index].pitch)
          if (i) assert.ok(n.pitch > e.notes[i - 1].pitch)
        })
        previous = e.notes
        cursor += e.duration
      }
      assert.equal(cursor, m.start + 4)
    }
  }
})
