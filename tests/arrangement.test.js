import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clip, note, project, track } from '../src/music.js'
import { applyMotion, motion } from '../src/arrangement.js'
import { crossfade, setFade } from '../src/fades.js'
import { stage, stateOf } from '../src/control.js'

function session() {
  const p = project()
  const a = clip('Verse', 0, 4, [note(60, 0, 1)])
  const b = clip('Hook', 8, 4, [note(62, 1, 2)])
  p.tracks = [track('Keys', 'piano', 0, [a, b])]
  return {
    p,
    t: 0,
    c: 1,
    n: -1,
    arm: -1,
    tab: 'Clip',
    score: { page: 0 },
    progression: [],
    grid: 0.25,
    px: 100,
    snapMode: 'grid',
    overlapMode: 'power',
  }
}

for (const curve of ['power', 'linear']) {
  test(curve + ' previews both overlaps without editing, then links and unlinks both ends on commit', () => {
    const s = session()
    s.overlapMode = curve
    const lane = s.p.tracks[0]
    const [a, b] = lane.clips
    const c = clip('Bridge', 6.5, 1.5)
    lane.clips.push(c)
    const saved = structuredClone(s)
    const move = motion(s, lane, b, -491)
    assert.deepEqual(s, saved)
    assert.equal(move.next.start, 3)
    assert.deepEqual(
      move.pairs.map(({ left, right, duration }) => [left, right, duration]),
      [
        [a, move.next, 1],
        [move.next, c, 0.5],
      ],
    )
    assert.equal(applyMotion(lane, lane, b, move), 2)
    assert.equal(b.start, 3)
    assert.deepEqual([a.fadeOut, b.fadeIn, b.fadeOut, c.fadeIn], [1, 1, 0.5, 0.5])
    assert.deepEqual([a.curveOut, b.curveIn, b.curveOut, c.curveIn], Array(4).fill(curve))
    assert.ok(b.linkIn && b.linkOut && b.linkIn !== b.linkOut)
    assert.deepEqual([a.linkOut, c.linkIn], [b.linkIn, b.linkOut])
    const back = motion(s, lane, b, 500)
    assert.ok(a.linkOut && c.linkIn)
    assert.equal(applyMotion(lane, lane, b, back), 0)
    assert.deepEqual(s, saved)
  })
}

test('a bar snap can collide outside the pointer range, including on indexed, unsorted tracks', () => {
  const s = session()
  s.grid = 4
  s.overlapMode = 'avoid'
  const lane = s.p.tracks[0]
  const [a, b] = lane.clips
  a.duration = 4.9
  lane.clips.unshift(...Array.from({ length: 300 }, (_, i) => clip('Later', 16 + i, 1)))
  const saved = structuredClone(s)
  // The pointer would put B at 5.6, clear of A by 70 px. The snap to 4 overlaps.
  const move = motion(s, lane, b, -240)
  assert.equal(move.next.start, 4)
  assert.deepEqual(move.overlap, [a])
  assert.ok(move.blocked)
  assert.equal(applyMotion(lane, lane, b, move), false)
  assert.deepEqual(s, saved)
  const override = motion(s, lane, b, -240, { layer: true })
  assert.equal(override.mode, 'layer')
  assert.equal(applyMotion(lane, lane, b, override), 0)
  assert.equal(b.start, 4)
  assert.equal(a.fadeOut, undefined)
  assert.equal(b.fadeIn, undefined)
  assert.equal(s.overlapMode, 'avoid')
})

test('Smart aligns the trailing edge, releases outside seven pixels and allows an Alt override', () => {
  const s = session()
  s.snapMode = 'smart'
  s.grid = 1
  const lane = s.p.tracks[0]
  const [a, b] = lane.clips
  b.start = 8.4
  const index = new WeakMap()
  const aligned = motion(s, lane, a, 447, { index })
  assert.equal(aligned.next.start + a.duration, b.start)
  assert.deepEqual(aligned.overlap, [])
  assert.equal(motion(s, lane, a, 448, { index }).next.start, 4.48)
  assert.equal(motion(s, lane, a, 447, { index, alt: true }).next.start, 4.47)
  assert.equal(a.start, 0)
})

test('manual envelopes survive both the automatic fallback and intentional layering', () => {
  for (const mode of ['power', 'layer']) {
    const s = session()
    s.overlapMode = mode
    const lane = s.p.tracks[0]
    const [a, b] = lane.clips
    setFade(lane, a, 'out', 0.3, 'linear')
    setFade(lane, b, 'in', 0.75, 'power')
    const saved = structuredClone(s)
    const move = motion(s, lane, b, -500)
    assert.equal(move.preserve, mode === 'power')
    assert.deepEqual(move.pairs, [])
    assert.equal(applyMotion(lane, lane, b, move), 0)
    saved.p.tracks[0].clips[1].start = 3
    assert.deepEqual(s, saved)
  }
})

for (const manual of [false, true]) {
  const otherEdge = manual ? 'a manual fade' : 'a new equal-power link'
  test('moving a clip keeps its existing linear link opposite ' + otherEdge, () => {
    const s = session()
    const lane = s.p.tracks[0]
    const [a, b] = lane.clips
    b.start = 3
    const c = clip('Bridge', 7, 4)
    lane.clips.push(c)
    crossfade(lane, b, 'linear')
    if (manual) setFade(lane, b, 'out', 0.3, 'linear')
    const saved = structuredClone(s)
    // The incoming link shrinks from 1 to .75 beats. Only the new overlap at
    // the outgoing end should follow the current equal-power preference.
    const move = motion(s, lane, b, 25)
    assert.deepEqual(s, saved)
    assert.equal(move.pairs.length, manual ? 1 : 2)
    assert.equal(move.pairs[0].duration, 0.75)
    applyMotion(lane, lane, b, move)
    assert.ok(a.linkOut && a.linkOut === b.linkIn)
    assert.deepEqual([a.fadeOut, b.fadeIn, a.curveOut, b.curveIn], [0.75, 0.75, 'linear', 'linear'])
    if (manual) {
      assert.deepEqual([b.fadeOut, b.curveOut], [0.3, 'linear'])
      assert.equal(b.linkOut, undefined)
      assert.equal(c.fadeIn, undefined)
    } else {
      assert.ok(b.linkOut && b.linkOut === c.linkIn)
      assert.deepEqual([b.fadeOut, c.fadeIn, b.curveOut, c.curveIn], [0.25, 0.25, 'power', 'power'])
    }
  })
}

test('trimming snaps the absolute end to triplets and respects source and minimum length limits', () => {
  const s = session()
  s.grid = 1 / 3
  const recording = { ...clip('Vocal', 2.25, 2), audioId: 'take', offset: 1.5 }
  const lane = track('Voice', 'audio', 0, [recording])
  const trim = (dx, alt = false) => motion(s, lane, recording, dx, { resize: true, limit: 2.27, alt })
  const triplet = trim(12)
  assert.ok(Math.abs(triplet.next.start + triplet.next.duration - 13 / 3) < 1e-9)
  assert.ok(Math.abs(trim(-400).next.duration - 1 / 12) < 1e-9)
  assert.ok(Math.abs(trim(-400, true).next.duration - 0.01) < 1e-9)
  assert.ok(Math.abs(trim(80).next.duration - 2.27) < 1e-9)
  s.snapMode = 'smart'
  assert.ok(Math.abs(trim(-400).next.duration - 0.01) < 1e-9)
  assert.equal(recording.duration, 2)
  applyMotion(lane, lane, recording, triplet)
  assert.equal(recording.start, 2.25)
  assert.equal(recording.offset, 1.5)
  assert.equal(recording.duration, triplet.next.duration)
})

test('cross-track moves reject frozen targets and replace old links only at commit', () => {
  const s = session()
  const source = s.p.tracks[0]
  const [a, b] = source.clips
  b.start = 3
  crossfade(source, b, 'linear')
  const c = clip('Pad', 8, 4)
  const target = track('Synth', 'pad', 1, [c])
  s.p.tracks.push(target)
  const saved = structuredClone(s)
  const blocked = motion(s, { ...target, frozen: {} }, b, 200)
  assert.ok(blocked.blocked)
  assert.equal(applyMotion(source, target, b, blocked), false)
  const move = motion(s, target, b, 200)
  assert.deepEqual(s, saved)
  assert.equal(applyMotion(source, target, b, move), 1)
  assert.deepEqual(source.clips, [a])
  assert.deepEqual(target.clips, [c, b])
  assert.equal(a.fadeOut, undefined)
  assert.equal(b.fadeIn, undefined)
  assert.equal(b.start, 5)
  assert.equal(b.fadeOut, 1)
  assert.equal(c.curveIn, 'power')
  assert.ok(b.linkOut && c.linkIn === b.linkOut)
})

test('agent view commands expose timing separately from pitch snapping and validate each mode', () => {
  const s = session()
  const saved = structuredClone(s)
  for (const snapMode of ['grid', 'smart', 'off'])
    for (const overlapMode of ['power', 'linear', 'layer', 'avoid']) {
      const settings = { grid: 1 / 6, snapMode, overlapMode, snap: true }
      const view = { action: 'view', ...settings }
      const draft = stage(s, view, 0)
      assert.equal(draft.edited, false)
      assert.deepEqual(draft.tail, [view])
      const state = stateOf({ ...s, ...draft.control }, 1, { beat: 0 })
      for (const [key, value] of Object.entries(settings)) assert.equal(state[key], value)
    }
  for (const bad of [
    { grid: 0 },
    { grid: 0.21 },
    { snapMode: 'free' },
    { overlapMode: 'auto' },
    { snap: 'smart' },
  ])
    assert.throws(() => stage(s, { action: 'view', ...bad }, 0))
  assert.deepEqual(s, saved)
})

test('agent crossfade commands expose link status without IDs and support manual edits and clearing', () => {
  const s = session()
  const saved = structuredClone(s)
  const edit = (source, fields) => ({ ...source, ...stage(source, { action: 'setClip', ...fields }, 0) })
  const linked = edit(s, { start: 3, crossfade: 'linear' })
  const state = stateOf(linked, 2, { beat: 0 })
  const [a, b] = state.clips
  assert.equal(a.fadeOut, 1)
  assert.equal(b.fadeIn, 1)
  assert.equal(a.curveOut, 'linear')
  assert.equal(b.curveIn, 'linear')
  assert.ok(a.linkedOut && b.linkedIn)
  assert.ok(!JSON.stringify(state).includes(linked.p.tracks[0].clips[0].linkOut))
  const manual = edit(linked, { fadeIn: 0.25, curveIn: 'power', fadeOut: 0.5, curveOut: 'linear' })
  const [left, right] = stateOf(manual, 3, { beat: 0 }).clips
  assert.deepEqual([left.fadeOut, left.linkedOut, right.linkedIn], [1, false, false])
  assert.deepEqual(
    [right.fadeIn, right.curveIn, right.fadeOut, right.curveOut],
    [0.25, 'power', 0.5, 'linear'],
  )
  const cleared = edit(linked, { crossfade: 'clear' })
  const [first, second] = stateOf(cleared, 4, { beat: 0 }).clips
  assert.equal(first.fadeOut, undefined)
  assert.equal(second.fadeIn, undefined)
  assert.equal(linked.p.tracks[0].clips[1].fadeIn, 1)
  assert.deepEqual(s, saved)
})

test('invalid fade commands reject a batch atomically', () => {
  const s = session()
  const saved = structuredClone(s)
  for (const bad of [
    { fadeIn: -0.25 },
    { fadeOut: NaN },
    { fadeIn: 2, duration: 1 },
    { curveOut: 'linear' },
    { fadeIn: 1, curveIn: 'other' },
    { crossfade: 'power' },
    { crossfade: 'other' },
    { start: 3, crossfade: 'linear', fadeIn: 1 },
  ]) {
    const commands = [
      { action: 'setClip', name: 'Uncommitted' },
      { action: 'setClip', ...bad },
    ]
    assert.throws(() => stage(s, { commands }, 0), /Step 2/)
    assert.deepEqual(s, saved)
  }
})
