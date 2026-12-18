import assert from 'node:assert/strict'
import test from 'node:test'
import { wheelFactor, zoomScroll, scrubBeat, edgeSpeed, wheelArea, scrubSurface } from '../src/timeline.js'

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `Expected ${expected}, got ${actual}`)
}

test('wheel and trackpad zoom are reciprocal, bounded and sensitive to delta units', () => {
  assert.equal(wheelFactor(0), 1)
  assert.equal(wheelFactor(NaN), 1)
  assert.equal(wheelFactor(Infinity), 1)
  assert.equal(wheelFactor(-100), 1.25)
  assert.equal(wheelFactor(100), 0.8)
  assert.equal(wheelFactor(2, 1), wheelFactor(64, 0))
  assert.equal(wheelFactor(-1, 2), wheelFactor(-360, 0))
  assert.equal(wheelFactor(-100000), wheelFactor(-300))
  for (const delta of [0.15, 9, 35, 100, 240, 999]) {
    assert.ok(wheelFactor(-delta) > 1)
    close(wheelFactor(delta) * wheelFactor(-delta), 1)
  }
  close(wheelFactor(-5) ** 20, wheelFactor(-100))
})

test('zoom anchors the same beat through changes in pixel scale and scroll position', () => {
  for (const [left, pointer, before, after] of [
    [0, 400, 32, 40],
    [316, 0, 50, 20],
    [827.75, 142.5, 15.5, 85],
    [18453, 614, 221, 61],
  ]) {
    const scrolled = zoomScroll(left, pointer, before, after)
    close((scrolled + pointer) / after, (left + pointer) / before)
    close(zoomScroll(scrolled, pointer, after, before), left)
  }
  assert.equal(zoomScroll(12, 360, 48, 20), 0)
  assert.equal(zoomScroll(80, 300, 0, 60), 80)
  assert.equal(zoomScroll(80, 300, 60, NaN), 80)
})

test('wheel gestures stay local and ordinary clip bodies remain available for editing', () => {
  const element = (id) => ({ closest: (selector) => selector.split(',').some((s) => s.trim() === '#' + id) })
  for (const [id, area] of Object.entries({
    notes: 'roll',
    velocity: 'roll',
    rollTime: 'roll',
    waveScroll: 'wave',
    arrange: 'song',
    peerArrange: 'peer',
  }))
    assert.equal(wheelArea(element(id)), area)
  for (const [id, area] of Object.entries({
    ticks: 'song',
    playhead: 'song',
    rollTime: 'roll',
    cliphead: 'roll',
    waveGrid: 'wave',
  }))
    assert.equal(scrubSurface(element(id)), area)
  assert.equal(wheelArea(element('editor')), undefined)
  for (const id of ['notes', 'keys', 'velocity', 'song', 'editor'])
    assert.equal(scrubSurface(element(id)), undefined)
})

const grid = Object.freeze({ snapMode: 'grid', grid: 0.25 })
const roll = Object.freeze({
  left: 270,
  scroll: 230,
  origin: 47,
  px: 100,
  offset: 12.375,
  limit: 9.173,
  grab: -4,
})
const pointer = (beat, b = roll) => b.left + b.origin + b.grab - b.scroll + beat * b.px

test('dragging from the edge of a handle retains the grab point, offset and current scroll', () => {
  const free = { snapMode: 'off' }
  for (const bounds of [
    roll,
    { ...roll, origin: 218, offset: 0, grab: 7 },
    { ...roll, origin: 0, scroll: 825.5, px: 480, grab: 0 },
  ]) {
    const x = pointer(3.17, bounds)
    close(scrubBeat(x, bounds, free), bounds.offset + 3.17)
    close(scrubBeat(x - 2 * bounds.px, bounds, free), bounds.offset + 1.17)
    close(scrubBeat(x, { ...bounds, scroll: bounds.scroll + bounds.px }, free), bounds.offset + 4.17)
  }
})

test('scrub snapping uses local beats, bypasses with Alt, and respects both trim boundaries', () => {
  const x = pointer(4.136)
  close(scrubBeat(x, roll, grid), roll.offset + 4.25)
  close(scrubBeat(x, roll, grid, true), roll.offset + 4.136)
  close(scrubBeat(x, roll, { ...grid, grid: 1 / 3 }), roll.offset + 4)
  for (const alt of [false, true]) {
    close(scrubBeat(pointer(-9), roll, grid, alt), roll.offset)
    close(scrubBeat(pointer(16), roll, grid, alt), roll.offset + roll.limit)
  }
})

test('smart seek follows a nearby edge only within its screen-space threshold', () => {
  const state = { snapMode: 'smart', grid: 1, px: 1 }
  const edges = Object.freeze([Object.freeze({ start: 3.4, duration: 0.2 })])
  close(scrubBeat(pointer(3.46), roll, state, false, edges), roll.offset + 3.4)
  close(scrubBeat(pointer(3.54), roll, state, false, edges), roll.offset + 3.6)
  close(scrubBeat(pointer(3.54), roll, state, true, edges), roll.offset + 3.54)
  const zoomed = { ...roll, px: 200 }
  close(scrubBeat(pointer(3.54, zoomed), zoomed, state, false, edges), roll.offset + 3.54)
})

test('auto-pan starts only outside the viewport, speeds up symmetrically and caps at wide drags', () => {
  for (const x of [300, 550, 900]) assert.equal(edgeSpeed(x, 300, 900), 0)
  const speeds = [1, 10, 30, 80, 1200].map((d) => {
    const right = edgeSpeed(900 + d, 300, 900)
    assert.ok(right > 0)
    assert.equal(edgeSpeed(300 - d, 300, 900), -right)
    return right
  })
  assert.ok(speeds[0] < speeds[1] && speeds[1] < speeds[2] && speeds[2] < speeds[3])
  assert.equal(speeds[3], speeds[4])
})
