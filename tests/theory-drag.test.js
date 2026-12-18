import test from 'node:test'
import assert from 'node:assert/strict'
import { chord, clip, note, project, scales, track } from '../src/music.js'
import { theoryItem, theoryLanding } from '../src/theory-drag.js'
import { destination } from '../src/transfers.js'
import { theory } from '../src/theory.js'

const fresh = () => ({
  p: project('Sketch'),
  grid: 0.25,
  t: 0,
  c: 0,
  chordBeats: 2,
  seventh: true,
  progression: [0, 4, 5, 3],
})
const part = (s, token) => theoryItem(s, token).source.clips[0]
const pitches = (c) => c.notes.map((n) => n.pitch)

test('both rings copy triads in all twelve keys without modifying the song or seventh setting', () => {
  const s = fresh(),
    before = structuredClone(s)
  for (let root = 0; root < 12; root++)
    for (const minor of [0, 1]) {
      const c = part(s, 'key:' + root + ':' + minor)
      assert.deepEqual(
        pitches(c),
        [0, minor ? 3 : 4, 7].map((offset) => 48 + root + offset),
      )
      assert.equal(c.duration, s.chordBeats)
      assert.ok(c.notes.every((n) => n.start === 0 && n.duration === s.chordBeats))
    }
  assert.deepEqual(s, before)
})

test('palette, selected chord and whole progression agree for every scale and chord duration', () => {
  const s = fresh()
  for (const [scale, steps] of Object.entries(scales)) {
    s.p.scale = scale
    s.progression = steps.map((_, i) => steps.length - i - 1)
    for (const seventh of [false, true])
      for (const beats of [1, 2, 4, 8]) {
        s.seventh = seventh
        s.chordBeats = beats
        const seq = part(s, 'progression')
        assert.equal(seq.duration, steps.length * beats)
        s.progression.forEach((i, j) => {
          const palette = part(s, 'chord:' + i),
            single = part(s, 'sequence:' + j)
          assert.deepEqual(palette, single)
          assert.deepEqual(pitches(single), chord(s.p, i, seventh).pitches)
          assert.deepEqual(
            seq.notes.filter((n) => n.start === j * beats),
            single.notes.map((n) => ({ ...n, start: j * beats })),
          )
        })
      }
  }
})

test('detected labels preserve original inversion, octave and repeated pitch classes', () => {
  const s = fresh()
  const hit = part(s, 'detected:52,55,60,64')
  assert.equal(hit.name, 'C/E')
  assert.deepEqual(pitches(hit), [52, 55, 60, 64])
  assert.equal(hit.duration, 2)
})

test('destination snaps against the receiving project and inserts independent MIDI without overwriting other clips', () => {
  const source = fresh(),
    target = fresh()
  target.grid = 0.5
  target.p.root = 11
  target.p.bpm = 87
  target.p.tracks.push(
    track('Lead', 'lead', 0, [clip('Untouched', 4, 2, [note(60, 0, 2)])]),
    track('Recording', 'audio', 1),
    track('Kit', 'drums', 2),
  )
  const item = theoryItem(source, 'key:9:1')
  const land = (index, raw) => theoryLanding(item, target, index, raw)
  assert.deepEqual(land(0, -1), { index: 0, beat: 0 })
  assert.deepEqual(land(0, 2.12), { index: 0, beat: 2 })
  assert.deepEqual(land(0, 5.84), { index: 0, beat: 6 })
  for (const [index, raw] of [
    [0, 2.27],
    [0, 5],
    [1, 2],
    [2, 2],
    [-1, 2],
  ])
    assert.equal(land(index, raw).index, -1)
  const { index, beat } = land(0, 2.12)
  const placement = destination(target.p, item, index, beat)
  assert.equal(placement.fresh, false)
  assert.deepEqual(placement.apply(), [0, 1])
  const [existing, inserted] = target.p.tracks[0].clips
  assert.equal(existing.name, 'Untouched')
  assert.equal(inserted.start, 2)
  assert.equal(inserted.duration, 2)
  assert.deepEqual(pitches(inserted), [57, 60, 64])
  assert.notEqual(inserted.notes, item.source.clips[0].notes)
  assert.equal(target.p.root, 11)
  assert.equal(source.p.tracks.length, 0)
  const blocked = land(0, 2.12)
  const separate = destination(target.p, item, blocked.index, blocked.beat)
  assert.equal(separate.fresh, true)
  assert.deepEqual(separate.apply(), [3, 0])
  assert.equal(target.p.tracks[3].instrument, 'piano')
})

test('all visible drag targets have valid MIDI and keep their original click actions', () => {
  const s = fresh()
  s.p.tracks.push(track('Piano', 'piano', 0, [part(s, 'key:9:1')]))
  const html = theory(s)
  const tokens = Array.from(html.matchAll(/data-theory="([^"]+)"/g), (m) => m[1])
  assert.equal(tokens.filter((t) => t.startsWith('key:')).length, 24)
  assert.equal(tokens.filter((t) => t.startsWith('progression')).length, 2)
  assert.ok(tokens.includes('detected:57,60,64'))
  for (const token of tokens) assert.ok(part(s, token).notes.length >= 3)
  for (const click of [
    'key:0:0',
    'chord:0',
    'omitChord:1',
    'progression',
    'listenChords',
    'hearMidi:57,60,64',
  ]) {
    assert.ok(html.includes('data-do="' + click + '"'))
  }
})

test('empty, invalid or stale chord sources and non-finite drops are rejected', () => {
  const s = fresh()
  s.progression = []
  for (const token of [
    'key:12:0',
    'key:2:8',
    'sequence:0',
    'progression',
    'chord:7',
    'detected:60,64,128',
    'bad',
  ]) {
    assert.throws(() => theoryItem(s, token))
  }
  assert.throws(() => theoryLanding(theoryItem(s, 'chord:0'), s, 0, NaN))
  s.chordBeats = 0
  assert.throws(() => theoryItem(s, 'chord:0'))
})
