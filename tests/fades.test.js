import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bars, clip, normalize, note, project, setTempo, splitClip, thawTrack, track } from '../src/music.js'
import { clearFades, crossfade, overlapPairs, setFade, syncFades, unlinkFades } from '../src/fades.js'
import { capture, destination } from '../src/transfers.js'
import { pack, unpack } from '../src/files.js'
import { branchProject } from '../src/revisions.js'

function fixture() {
  const p = project('Continuity')
  p.bpm = 120
  const [a, b, c] = [0, 3, 6].map((i) => clip('Clip ' + i, i, 4, [note(60, 0, 3)]))
  const t = track('Synth', 'pad', 0, [b, c, a])
  p.tracks.push(t)
  return { p, t, a, b, c }
}

test('only two-way partial overlaps qualify on each edge, independent of storage order', () => {
  const { t, a, b, c } = fixture()
  const expected = [
    { left: a, right: b, duration: 1 },
    { left: b, right: c, duration: 1 },
  ]
  assert.deepEqual(overlapPairs(t, b), expected)
  assert.deepEqual(overlapPairs({ clips: [c, a] }, b), expected)
  assert.deepEqual(overlapPairs({ clips: [c, clip('Interior', 4, 2), a] }, b), expected)
  assert.deepEqual(
    overlapPairs({ clips: [a, c, clip('Inside first transition', 3.5, 0.1)] }, b),
    expected.slice(1),
  )
  for (const [start, duration] of [
    [0, 3],
    [7, 4],
    [3, 4],
    [3, 8],
    [2, 5],
    [2, 6],
    [4, 1],
    [7 - 1e-10, 1],
  ]) {
    const other = clip('Other', start, duration)
    assert.deepEqual(overlapPairs({ clips: [b, other] }, b), [])
  }
  syncFades(t)
  assert.deepEqual(t, fixture().t)
})

test('automatic transitions follow both ends and disappear independently when clips separate', () => {
  const { t, a, b, c } = fixture()
  setFade(t, a, 'in', 0.75, 'linear')
  setFade(t, c, 'out', 0.5)
  assert.equal(crossfade(t, b), 2)
  const links = [a.linkOut, b.linkOut]
  assert.ok(links[0] && links[1] && links[0] !== links[1])
  assert.equal(b.curveOut, 'power')
  assert.deepEqual([b.linkIn, c.linkIn], links)
  b.start = 3.25
  syncFades(t)
  assert.deepEqual([a.fadeOut, b.fadeIn, b.fadeOut, c.fadeIn], [0.75, 0.75, 1.25, 1.25])
  assert.equal(crossfade(t, b, 'linear'), 2)
  assert.deepEqual([b.linkIn, c.linkIn], links)
  assert.deepEqual([a.curveOut, b.curveIn, b.curveOut, c.curveIn], Array(4).fill('linear'))
  b.start = 4
  syncFades(t)
  assert.equal(a.fadeOut, undefined)
  assert.equal(b.linkIn, undefined)
  assert.equal(b.curveIn, undefined)
  assert.equal(b.fadeOut, 2)
  clearFades(t, b)
  assert.equal(c.linkIn, undefined)
  assert.equal(c.fadeIn, undefined)
  assert.equal(a.fadeIn, 0.75)
  assert.equal(c.fadeOut, 0.5)
  assert.deepEqual(t.clips, [b, c, a])
})

test('editing a linked edge preserves its partner as an independent manual envelope', () => {
  const { p, t, a, b, c } = fixture()
  crossfade(t, b, 'linear')
  const old = structuredClone(p)
  const revision = branchProject(p)
  assert.equal(setFade(t, b, 'in', 90, 'power'), b.duration)
  assert.equal(b.curveIn, 'power')
  assert.equal(a.curveOut, 'linear')
  assert.equal(a.fadeOut, 1)
  assert.equal(a.linkOut, undefined)
  assert.equal(b.linkIn, undefined)
  assert.equal(b.fadeOut, 1)
  assert.equal(b.linkOut, c.linkIn)
  assert.deepEqual(old, revision)
  b.start = 30
  b.duration = 0.75
  syncFades(t)
  assert.equal(a.fadeOut, 1)
  assert.equal(b.fadeIn, 0.75)
  assert.equal(b.fadeOut, undefined)
  assert.equal(c.fadeIn, undefined)
  setFade(t, b, 'out', 0.65)
  assert.equal(b.fadeIn, 0.75)
  assert.equal(b.fadeOut, 0.65)
  assert.equal(setFade(t, b, 'out', -0.5), 0)
  assert.ok(!Object.hasOwn(b, 'fadeOut'))
  assert.throws(() => setFade(t, b, 'in', Infinity))
  assert.throws(() => setFade(t, b, 'neither', 1))
  assert.throws(() => setFade(t, structuredClone(b), 'in', 1))
})

test('deletion, track moves and triple overlaps clear affected automatic edges only', () => {
  const { t, a, b, c } = fixture()
  crossfade(t, b)
  t.clips.push(clip('Third', 3.8, 0.3))
  syncFades(t)
  assert.equal(a.fadeOut, undefined)
  assert.equal(b.fadeIn, undefined)
  assert.equal(b.fadeOut, 1)
  t.clips.pop()
  syncFades(t)
  assert.equal(a.fadeOut, undefined)
  const other = { clips: [t.clips.splice(1, 1)[0]] }
  syncFades(t)
  syncFades(other)
  assert.equal(c.linkIn, undefined)
  assert.equal(c.fadeIn, undefined)
  assert.equal(b.linkOut, undefined)
  assert.equal(crossfade(t, b), 1)
  t.clips.splice(t.clips.indexOf(a), 1)
  syncFades(t)
  assert.equal(b.fadeIn, undefined)
})

test('save and reopen keeps only valid edges and links, including the source of a freeze', () => {
  const { p, t, a, b, c } = fixture()
  crossfade(t, b, 'linear')
  setFade(t, c, 'out', 0.7, 'power')
  assert.deepEqual(unpack(pack(p, new Map())).project, p)
  const frozen = {
    ...t,
    instrument: 'audio',
    frozen: { instrument: t.instrument, clips: t.clips },
    clips: [{ ...clip('Proxy', 0, 10), audioId: 'frozen', offline: false, offset: 0, fileName: 'Proxy.wav' }],
  }
  const saved = unpack(pack({ ...p, tracks: [frozen] }, new Map([['frozen', Buffer.from('audio')]])))
  assert.deepEqual(thawTrack(saved.project.tracks[0]), t)
  assert.throws(() => crossfade(frozen, frozen.clips[0]), /Unfreeze/)
  a.linkOut = 'not a valid id'
  b.linkIn = 'unknown'
  c.fadeOut = 1e10
  c.curveOut = 'other'
  b.fadeOut = 0.14
  const restored = normalize(p).tracks[0]
  assert.equal(restored.clips[2].fadeOut, undefined)
  assert.equal(restored.clips[0].fadeIn, undefined)
  assert.equal(restored.clips[0].fadeOut, 1)
  assert.equal(restored.clips[1].fadeOut, 4)
  assert.equal(restored.clips[1].curveOut, 'power')
  assert.equal(c.fadeOut, 1e10)
})

test('splitting keeps outside envelopes, marks no new inside edge and clamps a cut through a manual fade', () => {
  const { p, t, a, b, c } = fixture()
  crossfade(t, b)
  const right = splitClip(t, b, 5, p.bpm)
  assert.equal(b.linkIn, a.linkOut)
  assert.equal(b.fadeIn, 1)
  assert.equal(right.linkOut, c.linkIn)
  assert.equal(right.fadeOut, 1)
  assert.equal(b.fadeOut, undefined)
  assert.equal(right.fadeIn, undefined)
  const take = { ...clip('Long recording', 0, 8), audioId: 'file', offset: 2 }
  const lane = { clips: [take] }
  setFade(lane, take, 'in', 5, 'linear')
  setFade(lane, take, 'out', 7)
  const tail = splitClip(lane, take, 3, 120)
  assert.equal(take.fadeIn, 3)
  assert.equal(tail.fadeOut, 5)
  assert.equal(take.fadeOut, undefined)
  assert.equal(tail.fadeIn, undefined)
  assert.equal(tail.offset, 3.5)
})

test('audio retains fade seconds across tempos and paste, MIDI retains beats, copies cannot hijack links', () => {
  const { p, t, a, b, c } = fixture()
  t.instrument = 'audio'
  for (const clip of t.clips) {
    clip.audioId = clip.name
    clip.notes = []
  }
  crossfade(t, b)
  setFade(t, a, 'in', 1)
  const single = capture(p, 0, 2)
  const part = single.source.clips[0]
  assert.equal(part.linkOut, undefined)
  assert.equal(part.fadeOut, 1)
  assert.equal(a.linkOut, b.linkIn)
  const clone = unlinkFades(structuredClone(b))
  assert.equal(clone.fadeIn, 1)
  assert.equal(clone.linkOut, undefined)
  const dest = project()
  dest.bpm = 150
  destination(dest, single, -1, 4).apply()
  const copy = dest.tracks[0].clips[0]
  assert.deepEqual([copy.start, copy.duration, copy.fadeIn, copy.fadeOut], [4, 5, 1.25, 1.25])
  destination(dest, capture(p, 0, 1, true), -1).apply()
  assert.equal(dest.tracks[1].clips[0].fadeIn, 2)
  assert.equal(dest.tracks[1].clips[1].fadeIn, 2)
  setTempo(p, 150)
  assert.deepEqual([a.fadeIn, a.fadeOut, b.fadeIn, b.fadeOut, c.fadeIn], [1.25, 2, 2, 2, 2])
  setTempo(p, 60)
  assert.equal(a.fadeIn, 0.5)
  assert.equal(a.fadeOut, undefined)
  const midi = fixture()
  setFade(midi.t, midi.a, 'in', 1)
  setTempo(midi.p, 180)
  assert.equal(midi.a.fadeIn, 1)
})

test('paste treats sub-nanobeat roundoff as a boundary, preserving intentional overlaps on separate lanes', () => {
  const { p } = fixture()
  const dest = project()
  dest.tracks = [track('Target', 'pad', 0, [clip('Existing', 0.1, 0.2)])]
  const item = capture(p, 0, 0)
  assert.equal(destination(dest, item, 0, 0.3).fresh, false)
  assert.equal(destination(dest, item, 0, 0.299).fresh, true)
})

test('tempo changes and fine edits on a bar boundary do not leave an extra silent bar', () => {
  const p = project()
  p.bpm = 60
  const c = { ...clip('Sample', 0, 60), audioId: 'sample', fadeIn: 15, curveIn: 'linear' }
  p.tracks = [track('Recording', 'audio', 0, [c])]
  const item = capture(p, 0, 0)
  setTempo(p, 124)
  assert.equal(c.duration, 124)
  assert.equal(c.fadeIn, 31)
  destination(p, item, -1).apply()
  assert.equal(p.tracks[1].clips[0].duration, 124)
  c.start = 1e-12
  assert.equal(bars(p), 31)
  c.start = 1e-5
  assert.equal(bars(p), 32)
})

test('preview and link reconciliation agree with exhaustive interval checks on unsorted lanes', () => {
  let x = 812355
  const next = (n) => ((x = (1664525 * x + 1013904223) >>> 0) >>> 8) % n
  const end = (c) => c.start + c.duration
  for (let i = 0; i < 150; i++) {
    const clips = Array.from({ length: 12 }, (_, i) => clip(String(i), next(44) / 2, (1 + next(12)) / 2))
    const t = { clips }
    const expected = []
    for (const a of clips)
      for (const b of clips) {
        if (!(a.start < b.start && b.start < end(a) && end(a) < end(b))) continue
        if (clips.some((c) => c !== a && c !== b && c.start < end(a) && end(c) > b.start)) continue
        expected.push({ left: a, right: b, duration: end(a) - b.start })
      }
    expected.sort((a, b) => a.left.start - b.left.start)
    for (const c of clips) {
      const pairs = expected.filter((p) => p.left === c || p.right === c)
      assert.deepEqual(overlapPairs(t, c), pairs)
      for (const p of pairs) {
        p.left.linkOut = p.right.linkIn = p.left.name + '-' + p.right.name
      }
    }
    syncFades(t)
    for (const pair of expected) {
      assert.equal(pair.left.fadeOut, pair.duration)
      assert.equal(pair.right.fadeIn, pair.duration)
    }
  }
})
