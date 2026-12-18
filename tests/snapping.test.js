import test from 'node:test'
import assert from 'node:assert/strict'
import { clip, project, track } from '../src/music.js'
import { gridSteps, snapBeat, transferBeat, transferDuration } from '../src/snapping.js'
import { theoryItem, theoryLanding } from '../src/theory-drag.js'
import { capture, destination } from '../src/transfers.js'

const state = (snapMode = 'grid') => ({ p: project(), grid: 0.25, px: 100, snapMode })
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' should be near ' + b)

test('absolute grid snapping includes bars, fine divisions and triplets without inherited offsets', () => {
  const steps = new Map(gridSteps)
  assert.equal(steps.size, gridSteps.length)
  for (const step of [4, 2, 1, 0.5, 0.25, 0.125, 0.0625, 2 / 3, 1 / 3, 1 / 6, 1 / 12]) {
    assert.ok(steps.get(step))
    const original = 4 + step * 0.38
    const moved = original + step * 2.28
    near(snapBeat(moved, { grid: step }), 4 + step * 3)
  }
  assert.equal(snapBeat(4.12, state(), { duration: 0.88, edges: [4.12] }), 4)
  assert.equal(snapBeat(4.125, state()), 4.25)
})

test('free and Alt bypass preserve sub-grid values and still enforce safe limits', () => {
  for (const mode of ['off', 'smart', 'grid']) {
    const s = state(mode)
    const opts = { alt: mode !== 'off', edges: [4.095], duration: 1.91 }
    assert.equal(snapBeat(4.09071, s, opts), 4.09071)
    assert.equal(snapBeat(-0.1, s, opts), 0)
    assert.equal(snapBeat(99, s, { ...opts, max: 1.31 }), 1.31)
  }
  assert.equal(snapBeat(4.3, state(), { min: 4.39 }), 4.39)
  assert.equal(snapBeat(5, state(), { max: 4.86 }), 4.86)
  assert.equal(snapBeat(NaN, state()), 0)
  assert.equal(snapBeat(0.1, { grid: 0 }), 0.1)
})

test('smart snapping uses a seven-pixel capture radius, respects zoom and releases outside it', () => {
  const s = state('smart')
  assert.equal(snapBeat(2.07, s), 2)
  assert.equal(snapBeat(2.07001, s), 2.07001)
  assert.equal(snapBeat(2.07, s, { px: 200 }), 2.07)
  assert.equal(snapBeat(2.06, s, { edges: [2.08] }), 2.08)
  assert.equal(snapBeat(2.01, s, { edges: [2.07] }), 2)
  assert.equal(snapBeat(2.06, s, { edges: [2.08], max: 2.07 }), 2)
  assert.equal(snapBeat(2.09, s, { edges: [2.13], alt: true }), 2.09)
  // The trailing end can meet a grid line without rounding or stretching the duration.
  near(snapBeat(2.12, s, { duration: 0.91 }), 2.09)
})

test('smart snapping handles both ends of neighboring clips and ignores the moving clip', () => {
  const s = state('smart')
  const current = clip('Current', 2.11, 1)
  const neighbor = clip('Fixed', 3.39, 1.52)
  const opts = { edges: [current, neighbor], exclude: current }
  assert.equal(snapBeat(2.12, s, opts), 2.12)
  assert.equal(snapBeat(3.4, s, opts), 3.39)
  near(snapBeat(4.92, s, opts), 4.91)
  near(snapBeat(2.12, s, { ...opts, duration: 1.28 }), 2.11)
  near(snapBeat(3.64, s, { ...opts, duration: 1.28 }), 3.63)
  assert.deepEqual(current, clip('Current', 2.11, 1))
})

test('a copied recording snaps using its duration in the receiving project tempo', () => {
  const from = project(),
    s = state('smart')
  from.bpm = 120
  s.p.bpm = 90
  const source = { ...clip('Wave', 0, 4), audioId: 'local' }
  const other = clip('Start', 6.132, 1)
  from.tracks = [track('Vocal', 'audio', 0, [source])]
  s.p.tracks = [track('Vocal', 'audio', 0, [other])]
  const item = capture(from, 0, 0)
  assert.equal(transferDuration(s, source, item.bpm), 3)
  assert.equal(transferDuration(s, clip('MIDI', 0, 4), item.bpm), 4)
  const beat = transferBeat(3.14, s, 0, source, item.bpm)
  near(beat, 3.132)
  const plan = destination(s.p, item, 0, beat)
  assert.equal(plan.fresh, false)
  plan.apply()
  const pasted = s.p.tracks[0].clips[1]
  near(pasted.start + pasted.duration, other.start)
  assert.equal(source.duration, 4)
  assert.equal(transferBeat(3.14, s, 0, source, item.bpm, true), 3.14)
  s.p.bpm = 124
  assert.equal(transferDuration(s, { ...source, duration: 60 }, 60), 124)
})

test('theory preview and insertion agree for Smart, Grid, Alt and Free over occupied or frozen lanes', () => {
  const s = state('smart')
  s.chordBeats = 2
  s.p.tracks = [track('Keys', 'piano', 0, [clip('Tail', 5.13, 1)])]
  const item = theoryItem(s, 'key:3:0')
  const clean = theoryLanding(item, s, 0, 3.14)
  near(clean.beat, 3.13)
  assert.equal(clean.index, 0)
  assert.equal(destination(s.p, item, clean.index, clean.beat).fresh, false)
  assert.deepEqual(theoryLanding(item, s, 0, 3.14, true), { index: -1, beat: 3.14 })
  s.snapMode = 'off'
  assert.deepEqual(theoryLanding(item, s, 0, 3.11), { index: 0, beat: 3.11 })
  s.snapMode = 'grid'
  assert.deepEqual(theoryLanding(item, s, 0, 3.14), { index: -1, beat: 3.25 })
  s.p.tracks[0].frozen = {}
  assert.deepEqual(theoryLanding(item, s, 0, 0.1), { index: -1, beat: 0 })
})
