import test from 'node:test'
import assert from 'node:assert/strict'
import {
  selection,
  selectAll,
  extend,
  pick,
  boxHits,
  previewMove,
  shiftGroup,
  captureGroup,
  groupDestination,
  removeGroup,
} from '../src/selection.js'
import { branchProject } from '../src/revisions.js'
const clip = (start, duration = 2) => ({
  start,
  duration,
  notes: [60, 64, 67].map((pitch, i) => ({ pitch, start: i / 2, duration: 0.5 })),
})
const state = () => ({
  p: {
    tracks: [0, 1].map((i) => ({
      instrument: 'piano',
      name: 'Lane ' + i,
      clips: [clip(0), clip(4), clip(8)],
    })),
    bpm: 120,
  },
  t: 0,
  c: 0,
  n: -1,
  grid: 0.25,
  snapMode: 'grid',
  overlapMode: 'avoid',
  nh: 12,
  rpx: 40,
  px: 20,
})

test('range, reverse marquee, toggle and track selection use project coordinates', () => {
  const s = state(),
    [a, b] = s.p.tracks
  extend(s, 'clips', b.clips[1], true, false)
  assert.equal(selection(s).items.size, 4)
  extend(s, 'clips', a.clips[1], false, true)
  assert.equal(selection(s).items.size, 3)
  assert.deepEqual(boxHits(s, 'clips', 9, 1.9, 2, 1), b.clips.slice(1))
  assert.equal(selectAll(s, 'track'), 3)
  assert.equal(selectAll(s, 'clips'), 6)
  assert.equal(selection({ ...s, p: branchProject(s.p) }), null)
})
test('MIDI movement snaps once, bounds pitch and keeps the prior revision intact', () => {
  const s = state(),
    c = s.p.tracks[0].clips[0],
    before = branchProject(s.p)
  pick(s, 'notes', boxHits(s, 'notes', 0, 60, 0.99, 68))
  assert.equal(s.pick.items.size, 2)
  const plan = previewMove(s, s.pick, c.notes[0])
  assert.equal(plan(-300, 0).delta, 0)
  assert.equal(plan(11, -1200).pitch, 63)
  shiftGroup(s, s.pick, plan(11, -12))
  assert.deepEqual(
    c.notes.map((n) => n.start),
    [0.25, 0.75, 1],
  )
  assert.deepEqual(
    c.notes.map((n) => n.pitch),
    [61, 65, 67],
  )
  assert.deepEqual(before.tracks[0].clips[0], clip(0))
  shiftGroup(s, s.pick, { duplicate: true })
  assert.equal(c.notes.length, 5)
  removeGroup(s)
  assert.equal(c.notes.length, 3)
})
test('an occupied or frozen lane blocks a whole move without partial edits', () => {
  const s = state(),
    [a, b] = s.p.tracks
  a.clips.pop()
  pick(s, 'clips', [a.clips[1], b.clips[1]])
  const before = structuredClone(s.p)
  assert.throws(() => shiftGroup(s, s.pick, { delta: 4 }), /Occupied/)
  assert.deepEqual(s.p, before)
  b.frozen = { clips: [] }
  assert.throws(() => removeGroup(s), /Unfreeze/)
  assert.equal(a.clips.length, 2)
})
test('automatic group transitions only join newly crossed edges and clean up on deletion', () => {
  const s = state(),
    [a, b] = s.p.tracks
  s.overlapMode = 'power'
  const gap = a.clips[1]
  b.clips[1].fadeIn = 0.1
  pick(s, 'clips', [a.clips[0], b.clips[0]])
  shiftGroup(s, s.pick, { delta: 3 })
  assert.equal(gap.fadeIn, 1)
  assert.ok(gap.linkIn)
  assert.equal(b.clips[0].fadeIn, 0.1)
  removeGroup(s)
  assert.equal(gap.fadeIn, undefined)
})
test('multi-track paste creates free lanes and preserves independent MIDI and selection', () => {
  const s = state()
  selectAll(s, 'clips')
  const copy = captureGroup(s)
  const dest = state()
  const insertion = groupDestination(dest, copy, 0, 0)
  insertion.apply()
  insertion.choose()
  assert.equal(dest.p.tracks.length, 4)
  assert.equal(selection(dest).items.size, 6)
  dest.p.tracks[2].clips[0].notes[0].pitch = 100
  assert.equal(s.p.tracks[0].clips[0].notes[0].pitch, 60)
  assert.equal(copy.rows[0].clips[0].notes[0].pitch, 60)
})
