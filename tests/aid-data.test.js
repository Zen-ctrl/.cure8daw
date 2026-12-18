import assert from 'node:assert/strict'
import test from 'node:test'
import { aidAnswer, aidData, aidIntent } from '../src/aid-data.js'
import { stage, stateOf } from '../src/control.js'
import { clip, note, project, spell, track } from '../src/music.js'

function session() {
  const p = { ...project(), root: 0, scale: 'Major' }
  p.tracks = [
    track('Bass', 'bass', 0, [clip('Pulse', 0, 8, [note(36, 0, 1)]), clip('Tail', 8, 8, [note(37, 3, 1)])]),
    track('Piano', 'piano', 1, [
      clip('Intro', 0, 8, [note(60, 0, 1)]),
      clip('Verse', 8, 6, [
        note(66, 4, 0.5),
        note(60, 0, 1),
        note(61, 1.25, 0.5),
        note(65, 2, 0.5),
        note(68, 0.5, 1, 0),
        note(68, 6, 1),
      ]),
    ]),
  ]
  return {
    p,
    t: 1,
    c: 1,
    n: 3,
    arm: -1,
    score: { page: 0 },
    tab: 'Clip',
    showAids: true,
    snap: true,
    progression: [0, 3, 4],
  }
}

test('agent coordinates are one-based, song and clip times stay in beats from zero', () => {
  const s = session()
  const before = structuredClone(s)
  const r = aidData(s)
  assert.equal(r.key, 'C major')
  assert.deepEqual(r.scaleNotes, ['C', 'D', 'E', 'F', 'G', 'A', 'B'])
  assert.deepEqual([r.track, r.clip, r.total, r.outside], [2, 2, 4, 2])
  assert.deepEqual(r.firstOutside, { note: 3, pitch: 61, name: 'D♭4', clipBeat: 1.25, songBeat: 9.25 })
  const n = r.selected
  assert.deepEqual(
    [n.note, n.pitch, n.name, n.clipBeat, n.songBeat, n.degree, n.inScale],
    [4, 65, 'F4', 2, 10, 4, true],
  )
  assert.deepEqual(n.prior, { name: 'D♭4', interval: 'Major third up', semitones: 4 })
  assert.equal(n.detectedChord, null)
  assert.deepEqual(n.compatibleChords, ['Dm', 'F', 'Bdim'])
  assert.equal(n.harmonies[0].name, 'A4')
  assert.equal(r.pitchSnap, true)
  assert.equal(r.guideOpen, true)
  assert.equal(aidData({ ...s, tab: 'Stacked' }).guideOpen, true)
  assert.equal(aidData({ ...s, tab: 'Score' }).guideOpen, false)
  assert.equal(aidData({ ...s, showAids: false }).guideOpen, false)
  assert.deepEqual(s, before)
})

test('inspecting another clip or track never reuses a mismatched note selection', () => {
  const s = { ...session(), n: 0 }
  assert.equal(aidData(s).selected.name, 'F♯4')
  const intro = aidData(s, 1, 0)
  assert.deepEqual([intro.track, intro.clip, intro.outside, intro.selected], [2, 1, 0, null])
  const tail = aidData(s, 0, 1)
  assert.deepEqual([tail.track, tail.clip, tail.outside, tail.selected], [1, 2, 1, null])
  assert.deepEqual(tail.firstOutside, { note: 1, pitch: 37, name: 'D♭2', clipBeat: 3, songBeat: 11 })
  assert.deepEqual(aidData({ ...s, n: 3 }, 0, 1), tail)
})

test('current harmony and spelled scale tones are available without opening the guide', () => {
  const s = { ...session(), n: 0, showAids: false }
  s.p.root = 1
  s.p.scale = 'Harmonic minor'
  s.p.tracks[1].clips[1].notes = [note(60, 0, 1), note(56, 0, 1), note(63, 0, 1)]
  const r = aidData(s)
  assert.equal(r.selected.name, 'B♯3')
  assert.equal(r.scaleNotes[6], 'B♯')
  assert.deepEqual(r.selected.detectedChord, { label: 'G♯', roman: 'V' })
  assert.equal(r.firstOutside, null)
  assert.match(aidAnswer(r, 'note'), /B♯3 is degree 7 of C♯ harmonic minor/)
})

test('offline intents only intercept specific requests for theory help', () => {
  for (const q of [
    'What chord should I try next?',
    'What comes after this progression as my NEXT CHORD?',
    'What can follow my progression?',
  ])
    assert.equal(aidIntent(q), 'next')
  for (const q of ['Is this in key?', 'Which notes are outside my scale?', 'Show me chromatic notes'])
    assert.equal(aidIntent(q), 'fit')
  for (const q of [
    'Harmonise this note',
    'Harmonize my note',
    'What scale degree is the selected note?',
    'Music theory aids',
  ])
    assert.equal(aidIntent(q), 'note')
  for (const q of ['Explain modal interchange', 'Change the keyboard sound', 'Make the chorus quieter', ''])
    assert.equal(aidIntent(q), undefined)
  assert.equal(aidAnswer(aidData(session()), undefined), undefined)
})

test('offline help follows the selected note or locates the earliest outside note without a selection', () => {
  const s = session()
  const before = structuredClone(s)
  const reply = aidAnswer(aidData(s), 'note')
  assert.match(reply, /F4 is degree 4/)
  assert.match(reply, /major third up/i)
  assert.match(reply, /A4/)
  const fit = aidAnswer(aidData({ ...s, n: 0 }), 'fit')
  assert.match(fit, /2 notes fall outside C major/)
  assert.match(fit, /F♯4 is outside C major/)
  assert.match(fit, /F4 or G4/)
  const summary = aidAnswer(aidData({ ...s, n: -1 }), 'fit')
  assert.match(summary, /D♭4 at bar 3, beat 2\.25/)
  assert.match(aidAnswer(aidData(s, 0, 1), 'fit'), /1 note falls outside/)
  assert.deepEqual(s, before)
})

test('chord ideas use valid progression degrees and explain the voicings sent to the model', () => {
  const s = { ...session(), seventh: true, progression: [0, -1, 3, 4, 7, '1', 2.5] }
  const before = structuredClone(s)
  const r = aidData(s)
  assert.deepEqual(r.progression, ['Cmaj7', 'Fmaj7', 'G7'])
  assert.equal(r.nextChords.length, 3)
  assert.equal(r.nextChords[0].degree, 1)
  const reply = aidAnswer(r, 'next')
  for (const idea of r.nextChords) {
    assert.ok(idea.degree >= 1 && idea.degree <= 7)
    assert.equal(idea.pitches.length, 4)
    assert.deepEqual(
      idea.tones,
      idea.pitches.map((pitch) => spell(s.p, pitch)),
    )
    assert.ok(reply.includes(idea.label + ' (' + idea.roman + ')'))
    assert.ok(reply.includes(idea.tones.join(', ')))
    assert.ok(idea.reason && reply.includes(idea.reason))
  }
  assert.deepEqual(s, before)
})

test('no track, unpitched tracks and empty clips have distinct offline answers', () => {
  const s = session()
  const empty = aidData({ ...s, p: { ...s.p, tracks: [] }, progression: [] })
  assert.deepEqual([empty.track, empty.clip, empty.selected], [null, null, null])
  assert.ok(empty.unavailable)
  assert.match(aidAnswer(empty, 'fit'), /C major contains C, D, E, F, G, A, B/)
  assert.match(aidAnswer(empty, 'next'), /C \(I\)/)
  const t = s.p.tracks[s.t]
  t.clips[s.c].notes = []
  const silent = aidData(s)
  assert.deepEqual([silent.total, silent.outside, silent.selected, silent.firstOutside], [0, 0, null, null])
  assert.match(aidAnswer(silent, 'fit'), /no sounding pitched notes/)
  t.instrument = 'drums'
  assert.match(aidAnswer(aidData(s), 'note'), /drum/i)
})

test('state and validated controls expose the same theory aids to local and connected agents', () => {
  const s = session()
  const before = structuredClone(s)
  for (const compact of [true, false]) {
    const current = stateOf(s, 12, {}, {}, compact)
    assert.deepEqual(current.theoryAids, aidData(s))
    const other = stateOf(s, 12, {}, { track: 1, clip: 2 }, compact)
    assert.deepEqual(other.theoryAids, aidData(s, 0, 1))
    assert.deepEqual(other.selection, { track: 2, clip: 2, note: 4 })
  }
  for (const op of ['aids', 'nextOutside', 'chordIdeas']) {
    const cmd = { action: 'theory', op }
    const staged = stage(s, cmd, 0)
    assert.deepEqual(staged.control, cmd)
    assert.equal(staged.edited, false)
    assert.throws(() => stage(s, { ...cmd, pitch: 60 }, 0), /Unknown field/)
  }
  assert.throws(() => stage(s, { action: 'theory', op: 'rewriteAll' }, 0), /Invalid op/)
  assert.deepEqual(s, before)
})
