import test from 'node:test'
import assert from 'node:assert/strict'
import { track, clip, project, note, normalize, scales, demo } from '../src/music.js'
import { branchProject } from '../src/revisions.js'
import {
  completionContext,
  checkedSuggestion,
  commitSuggestion,
  learnStyle,
  readStyle,
  propose,
} from '../src/completion.js'
import { setupCompletion } from '../src/completion-panel.js'
import { starterProject, starters } from '../src/completion-starters.js'

function frame(pitches = [60, 62, 64], kind = 'lead', duration = 8) {
  const p = project('Private song title')
  p.root = 0
  p.scale = 'Major'
  p.tracks.push(
    track('Private track', kind, 0, [
      clip(
        'Private sample',
        0,
        duration,
        pitches.map((key, i) => note(key, i, 0.8, 0.72)),
      ),
    ]),
  )
  return { p, t: 0, c: 0, n: -1, snap: true, grid: 0.25, revision: 0 }
}
const selected = (s) => s.p.tracks[0].clips[0]
test('A suggestion remains outside MIDI and commit preserves the entire prior revision', () => {
  const s = frame()
  const before = branchProject(s.p)
  const ctx = completionContext(s)
  const list = checkedSuggestion(s, ctx, propose(ctx))
  assert.equal(ctx.start, 3)
  assert.equal(ctx.mode, 'melody')
  assert.ok(list.length)
  assert.deepEqual(before, s.p)
  assert.equal(selected(s).notes, before.tracks[0].clips[0].notes)
  commitSuggestion(s, list)
  assert.notEqual(selected(s).notes, before.tracks[0].clips[0].notes)
  assert.deepEqual(before, frame().p)
  assert.equal(s.n, 3)
  assert.deepEqual(selected(s).notes.slice(3), list)
})
test('Local phrase uses intervals and respects scale locks for all modes and keys', () => {
  for (const scale of Object.keys(scales))
    for (let root = 0; root < 12; root++) {
      const s = frame()
      Object.assign(s.p, { root, scale })
      const ctx = completionContext(s)
      for (const n of checkedSuggestion(s, ctx, propose(ctx))) {
        assert.ok(scales[scale].includes((n.pitch + 12 - root) % 12))
        assert.ok(n.start + n.duration <= ctx.end + 1e-7)
      }
    }
})
test('Pitched polyphony gives chord suggestions, drums preserve kit pitches with scale lock', () => {
  const s = frame()
  selected(s).notes.push(note(64, 0.02, 0.8), note(67, 0, 0.8))
  const chords = completionContext(s)
  assert.equal(chords.mode, 'harmony')
  const list = checkedSuggestion(s, chords, propose(chords))
  assert.equal(list.filter((n) => n.start === list[0].start).length, 3)
  const kit = frame([36, 42, 38, 46], 'drums')
  const groove = completionContext(kit, null, 'harmony')
  assert.equal(groove.mode, 'drums')
  assert.deepEqual(
    checkedSuggestion(kit, groove, propose(groove)).map((n) => n.pitch),
    [36, 42, 38, 46],
  )
})
test('Another offers a different phrase with no prior MIDI or with only one interval', () => {
  for (const pitches of [[], [60], [60, 62, 64]]) {
    const s = frame(pitches)
    const ctx = completionContext(s)
    assert.notDeepEqual(propose(ctx, 0), propose(ctx, 1))
  }
})
test('Statistics are bounded, model context excludes raw project identifiers and extra note fields', () => {
  const s = frame(
    Array.from({ length: 100 }, (_, i) => 60 + (i % 3)),
    'lead',
    102,
  )
  selected(s).notes[99].fileName = 'secret.mp3'
  const style = learnStyle([s.p, frame([36, 42, 38], 'drums').p])
  assert.equal(style.notes, 103)
  assert.equal(style.projects, 2)
  assert.equal(style.drums, 3)
  assert.deepEqual(readStyle(JSON.parse(JSON.stringify(style))), style)
  const ctx = completionContext(s, style)
  assert.equal(ctx.notes.length, 32)
  assert.doesNotMatch(JSON.stringify(ctx), /secret|Private/)
  assert.equal(readStyle({ ...style, kit: [['23:200', 1]] }), null)
  assert.equal(readStyle({ ...style, intervals: [[NaN, 1]] }), null)
  assert.equal(readStyle({ ...style, intervals: [[null, 1]] }), null)
  assert.equal(readStyle({ ...style, steps: [[0, 2]] }), null)
  assert.equal(readStyle({ ...style, kit: Array(500).fill(['4:38', 1]) }), null)
  assert.equal(readStyle({ ...style, notes: 1e9 }), null)
  assert.throws(() => learnStyle([frame([]).p]))
  assert.throws(() => learnStyle([]))
  const large = frame(Array(12000).fill(68), 'lead', 12001)
  assert.equal(learnStyle([large.p]).notes, 8192)
})
test('Examples actually affect the next phrase', () => {
  const s = frame([])
  const down = learnStyle([frame([67, 65, 63, 61]).p])
  const up = learnStyle([frame([60, 62, 64, 66]).p])
  assert.ok(propose(completionContext(s, down))[0].pitch < 60)
  assert.ok(propose(completionContext(s, up))[0].pitch > 60)
  const beat = learnStyle([frame([39, 38, 36, 44], 'drums').p])
  assert.equal(propose(completionContext(frame([], 'drums'), beat))[0].pitch, 39)
})
test('Validation rejects malformed, out-of-window, duplicate and colliding model notes', () => {
  const s = frame()
  const ctx = completionContext(s)
  const one = note(61, 3, 0.3, 0.8)
  const ok = checkedSuggestion(s, ctx, [{ ...one, command: 'erase' }])
  assert.deepEqual(ok, [note(62, 3, 0.3, 0.8)])
  for (const bad of [
    [],
    null,
    {},
    Array(25).fill(one),
    [one, one],
    [one, { ...one, pitch: 62 }],
    [{ ...one, start: -2 }],
    [{ ...one, duration: 99 }],
    [{ ...one, pitch: NaN }],
    [{ ...one, pitch: 130 }],
    [{ ...one, velocity: 0 }],
    [{ ...one, velocity: Infinity }],
    [{ ...one, pitch: 70.5 }],
    [{ ...one, start: '3' }],
  ]) {
    assert.throws(() => checkedSuggestion(s, ctx, bad))
  }
  selected(s).notes.push(note(62, 2.5, 2))
  assert.throws(() => checkedSuggestion(s, ctx, [one]), /overlap/)
})
test('No automatic overwrites of next clips, faded tails or hidden trimmed notes', () => {
  const s = frame([60, 61, 62], 'piano', 3)
  const ctx = completionContext(s)
  assert.ok(ctx.end > 3)
  const second = clip('B', 4.5, 8)
  s.p.tracks[0].clips.push(second)
  assert.equal(completionContext(s).end, 4.5)
  second.start = 3
  assert.throws(() => completionContext(s), /No space/)
  second.start = 16
  selected(s).fadeOut = 0.1
  assert.throws(() => completionContext(s), /No space/)
  delete selected(s).fadeOut
  selected(s).notes.push(note(76, 3, 1))
  assert.throws(() => completionContext(s), /No space/)
})
test('The opening project can fill an existing rest, leaving the following clip untouched', () => {
  const s = { ...frame(), p: demo(), t: 2 }
  const ctx = completionContext(s)
  const lead = s.p.tracks[2].clips[0]
  assert.ok(ctx.end <= lead.duration)
  const list = checkedSuggestion(s, ctx, propose(ctx))
  const prev = lead.duration
  assert(!lead.notes.some((n) => n.start < ctx.end && n.start + n.duration > ctx.start))
  commitSuggestion(s, list)
  assert.equal(lead.duration, prev)
})
test('Requests cannot outlive a selection, note edit, project switch, recording or reset', async () => {
  let s = frame(),
    resolve
  const hooks = setupCompletion({
    state: () => s,
    ask: () =>
      new Promise((done) => {
        resolve = done
      }),
  })
  for (const change of [
    () => s.revision++,
    () => (s.grid = 0.125),
    () => (s.snap = false),
    () => (s.record = true),
    () => (s.c = 1),
    () => (selected(s).notes = selected(s).notes.slice()),
    () => {
      s = frame()
    },
  ]) {
    s = frame()
    const request = hooks.action('ai')
    change()
    resolve([note(65, 3, 0.5)])
    await assert.rejects(request, /clip changed/)
    assert.equal(selected(s).notes.length, 3)
  }
  s = frame()
  const ctx = hooks.context()
  ctx.start = 0
  assert.throws(() => hooks.offer([note(68, 0, 0.5)], ctx), /outside/)
  assert.throws(() => hooks.offer([note(68, 0, 0.5)], { ...ctx }), /clip changed/)
  for (const key of ['frozen', 'audioId', 'offline']) {
    s = frame()
    if (key === 'frozen') s.p.tracks[0].frozen = {}
    else selected(s)[key] = true
    assert.equal(hooks.context(), null)
  }
})
test('Each genre produces an independent normalized MIDI starter, optional backing and editable tempo', () => {
  assert.equal(starters.length, 12)
  for (const [i, item] of starters.entries()) {
    const a = starterProject(i, item.bpm)
    assert.deepEqual(a, normalize(a))
    assert.equal(a.tracks[0].clips[0].notes.length, 0)
    assert.ok(a.tracks[1].clips[0].notes.length)
    for (const n of a.tracks.flatMap((t) => t.clips[0].notes)) assert.ok(n.start + n.duration <= 16)
    const b = starterProject(i, 120.5, false)
    assert.equal(b.bpm, 120.5)
    assert.ok(b.tracks.every((t) => !t.clips[0].notes.length))
    assert.notEqual(a.tracks[0], b.tracks[0])
  }
  assert.throws(() => starterProject(-1, 100))
  assert.throws(() => starterProject(2, 1))
})
