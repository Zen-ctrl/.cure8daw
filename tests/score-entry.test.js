import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clip, demo, note } from '../src/music.js'
import { writtenKey, staffPitch, drumKey } from '../src/notation.js'
import {
  scoreEdit,
  scorePoint,
  readStaffPitch,
  resizePoint,
  nearestHead,
  writableClip,
} from '../src/score-entry.js'
import { rhythmMeasures } from '../src/rhythm.js'

function setup(notes = []) {
  const source = clip('Glass', 12, 8, notes)
  const track = { instrument: 'piano', clips: [source] }
  const p = { root: 0, scale: 'Major', tracks: [track] }
  const s = { tab: 'Score', t: 0, c: 0, p, score: { write: true, grid: 16, scope: 'clip', length: 1 } }
  const layout = {
    key: writtenKey(p, 'piano'),
    source,
    bars: [
      {
        from: 4,
        left: 100,
        right: 420,
        top: 29,
        bottom: 250,
        anchors: [
          { x: 114, beat: 4 },
          { x: 264, beat: 5 },
          { x: 348, beat: 7 },
          { x: 420, beat: 8 },
        ],
        rows: [
          { clef: 'treble', baseline: 90, step: 5 },
          { clef: 'bass', baseline: 201, step: 5 },
        ],
      },
    ],
  }
  return { s, track, source, layout }
}

test('staff position uses written keys in each clef and returns concert pitches', () => {
  const project = { root: 0, scale: 'Major' }
  for (const [part, clef, step, written] of [
    ['piano', 'treble', -2, 'c/4'],
    ['piano', 'bass', 10, 'c/4'],
    ['viola', 'alto', 4, 'c/4'],
    ['altoSax', 'treble', 3, 'a/4'],
    ['tenorSax', 'treble', 6, 'd/5'],
    ['bariSax', 'treble', 10, 'a/5'],
    ['sopranoSax', 'treble', -1, 'd/4'],
    ['guitar', 'treble', 5, 'c/5'],
    ['bassTab', 'bass', 17, 'c/5'],
  ]) {
    const key = writtenKey(project, part)
    const pitch = readStaffPitch(clef, step, key)
    assert.equal(pitch, 60, part)
    assert.equal(staffPitch(key, pitch), written)
  }
  const sharp = writtenKey({ ...project, root: 7 }, 'piano')
  assert.equal(readStaffPitch('treble', 1, sharp), 66)
  assert.equal(readStaffPitch('treble', 1, sharp, '0'), 65)
  const flat = writtenKey({ ...project, root: 5 }, 'piano')
  assert.equal(readStaffPitch('treble', 4, flat), 70)
  assert.equal(readStaffPitch('treble', 4, flat, '1'), 72)
  for (const [step, value, printed] of [
    [1, 36, 'f/4'],
    [5, 38, 'c/5'],
    [9, 42, 'g/5/x2'],
  ]) {
    const pitch = readStaffPitch('percussion', step, flat)
    assert.equal(pitch, value)
    assert.equal(drumKey(pitch), printed)
  }
})

test('a nonuniform, paged score resolves grid, staff, accidentals, locks and trims', () => {
  const { s, source, layout } = setup()
  const point = (x, y) => scorePoint(s, layout, { x, y })
  assert.equal(point(99, 90), undefined)
  assert.equal(point(420, 90), undefined)
  assert.equal(point(114, 300), undefined)
  assert.equal(point(114, 90).start, 4)
  assert.equal(point(189, 90).start, 4.5)
  assert.equal(point(285, 90).start, 5.5)
  assert.equal(point(419, 90).start, 7.75)
  assert.deepEqual(resizePoint(s, layout, 420), { end: 8, x: 420 })
  assert.equal(point(189, 90).pitch, 64)
  assert.equal(point(189, 201).pitch, 43)
  s.score.accidental = '1'
  assert.equal(point(189, 85).pitch, 66)
  s.snap = true
  assert.equal(point(189, 85).pitch, 67)
  source.duration = 5.3
  assert.equal(resizePoint(s, layout, 348).end, 5.3)
  assert.equal(point(285, 85), undefined)
  assert.equal(point(273, 85).start, 5.25)
})

test('pick individual displaced heads, adjacent chord tones and empty spaces at small sizes', () => {
  const layout = {
    scale: 0.67,
    heads: [
      { x: 60, y: 95 },
      { x: 70, y: 90 },
      { x: 60, y: 85 },
    ],
  }
  assert.equal(nearestHead(layout, { x: 62, y: 86 }), layout.heads[2])
  assert.equal(nearestHead(layout, { x: 71, y: 92 }), layout.heads[1])
  assert.equal(nearestHead(layout, { x: 60, y: 90 }), undefined)
})

test('immutable score edits preserve untouched sources, selected timing, note metadata and trimmed tails', () => {
  const notes = Object.freeze([
    Object.freeze({ ...note(64, 7.12, 2, 0.45), channel: 2 }),
    Object.freeze(note(60, 4, 2)),
  ])
  const { s } = setup(notes)
  const pitch = scoreEdit(s, { op: 'move', index: 0, pitch: 66, start: 7.12 })
  assert.deepEqual(pitch.notes[0], { ...notes[0], pitch: 66 })
  assert.equal(pitch.notes[1], notes[1])
  assert.equal(pitch.selected, 0)
  const moved = scoreEdit(s, { op: 'move', index: 0, pitch: 66, start: 7.75 })
  assert.equal(moved.notes[0].duration, 0.25)
  assert.equal(scoreEdit(s, { op: 'move', index: 0, pitch: 64, start: 7.12 }), undefined)
  assert.equal(scoreEdit(s, { op: 'resize', index: 1, duration: 0.5 }).notes[1].duration, 0.5)
  assert.equal(scoreEdit(s, { op: 'add', pitch: 67, start: 7.5 }).notes[2].duration, 0.5)
  assert.equal(scoreEdit(s, { op: 'add', pitch: 67, start: 8 }), undefined)
  assert.deepEqual(scoreEdit(s, { op: 'delete', index: 1 }), { notes: [notes[0]], selected: -1 })
  assert.throws(() => scoreEdit(s, { op: 'add', pitch: 60, start: 4 }), /already starts/)
  assert.equal(notes[0].pitch, 64)
})

test('block writes to recordings, combined parts, non-MIDI sources, frozen and unarmed views', () => {
  for (const mutate of [
    ({ s }) => (s.record = true),
    ({ s }) => (s.liveTake = {}),
    ({ s }) => (s.tab = 'Clip'),
    ({ s }) => (s.score.scope = 'track'),
    ({ s }) => (s.score.write = false),
    ({ track }) => (track.frozen = {}),
    ({ source }) => (source.audioId = 'id'),
    ({ source }) => (source.offline = true),
  ]) {
    const f = setup()
    mutate(f)
    if (f.s.score.write) assert.equal(writableClip(f.s), undefined)
    assert.equal(scoreEdit(f.s, { op: 'add', pitch: 60, start: 0 }), undefined)
  }
})

test('reading mode groups short releases into staccato eighths, keeps attack times and original MIDI', () => {
  const notes = Object.freeze([note(70, 0, 0.25), note(72, 0.5, 0.25), note(74, 1, 1)].map(Object.freeze))
  const [m] = rhythmMeasures(notes, { barCount: 1, group: true })
  assert.deepEqual(
    m.events.map((e) => [e.value, e.start, !!e.short]),
    [
      ['8', 0, true],
      ['8', 0.5, true],
      ['q', 1, false],
      ['h', 2, false],
    ],
  )
  assert.equal(notes[0].duration, 0.25)
  const [exact] = rhythmMeasures(notes, { barCount: 1 })
  assert.equal(exact.events.filter((e) => e.rest && e.value === '16').length, 2)
  const [breaks] = rhythmMeasures([note(70, 0, 0.25), note(72, 1, 1)], { barCount: 1, group: true })
  assert.deepEqual([breaks.events[1].rest, breaks.events[1].dots, breaks.events[1].duration], [true, 1, 0.75])
})

test('grouping preserves whole bars and page seams on every demo part and grid', () => {
  for (const track of demo().tracks) {
    const notes = track.clips[0].notes
    for (const grid of [8, 16, 32]) {
      const opts = { group: true, grid }
      const whole = rhythmMeasures(notes, opts)
      for (const [bar, m] of whole.entries()) {
        const page = rhythmMeasures(notes, { ...opts, startBar: bar, barCount: 1 })
        assert.deepEqual(page, [m])
        assert.equal(
          m.events.reduce((a, e) => a + e.duration, 0),
          4,
        )
      }
    }
  }
})
