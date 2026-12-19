import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demo, project, clip, track, normalize, note } from '../src/music.js'
import { autoPart } from '../src/notation.js'
import { pack, unpack } from '../src/files.js'
import { stage } from '../src/control.js'
import { shortcut } from '../src/shortcuts.js'
import { takeGroup, takeNotes, methodOf, staffOf, suggestion } from '../src/take-model.js'

const takeId = '043a2b60-1f7f-407d-b229-206761a1a5ec'
function pair() {
  const p = project('Song')
  const raw = {
    ...clip('Recording', 12, 6),
    audioId: 'data',
    takeId,
    takeRole: 'raw',
    takePart: 'auto',
    takeMode: 'live',
  }
  const midi = {
    ...clip('Performance', 12, 6, [note(69, 0, 2)]),
    takeId,
    takeRole: 'first',
    takePart: 'guitar',
    takeMethod: 'melody',
  }
  p.tracks = [track('Recording', 'audio', 0, [raw]), track('Performance', 'pluck', 1, [midi])]
  p.tracks[1].mute = true
  return { p, raw, midi }
}
test('native save preserves both mic versions, their staff assignment and original bytes', () => {
  const { p } = pair(),
    original = Buffer.from([82, 73, 70, 70, 32, 34, 39])
  const file = pack(p, new Map([['data', original]])),
    restored = unpack(file)
  const { raw, first } = takeGroup(restored.project, restored.project.tracks[1].clips[0])
  assert.deepEqual(restored.media.get(raw.c.audioId), original)
  assert.equal(first.c.start, raw.c.start)
  assert.equal(first.c.takeMethod, 'melody')
  assert.equal(autoPart(first.t), 'guitar')
  assert.equal(first.t.mute, true)
  assert.equal(raw.t.mute, false)
})
test('AI correction reopens as its own muted melody without overwriting the live take or instrument', () => {
  const { p, midi } = pair()
  const original = Buffer.from([82, 73, 70, 70, 32, 34, 39])
  const played = {
    ...midi,
    takeRole: 'played',
    takeMethod: 'harmony',
    notes: [note(69, 0, 2), note(72, 0, 2)],
  }
  const corrected = { ...midi, takeRole: 'corrected', notes: [note(68, 0, 2)] }
  p.tracks.push(
    { ...track('Instrument', 'pad', 2, [played]), mute: true },
    { ...track('AI correction', 'pluck', 3, [corrected]), mute: true },
  )
  const restored = unpack(pack(p, new Map([['data', original]])))
  const group = takeGroup(restored.project, restored.project.tracks[3].clips[0])
  assert.deepEqual(restored.media.get(group.raw.c.audioId), original)
  assert.deepEqual(group.first.c.notes, midi.notes)
  assert.deepEqual(group.played.c.notes, played.notes)
  assert.deepEqual(group.corrected.c.notes, corrected.notes)
  assert.equal(group.corrected.c.start, group.first.c.start)
  assert.equal(group.corrected.t.instrument, group.first.t.instrument)
  assert.equal(group.corrected.t.mute, true)
  assert.equal(group.corrected.c.takeMethod, 'melody')
})
test('external note source survives reopening and corrected is only a MIDI role', () => {
  const { p, raw, midi } = pair()
  midi.takeExternal = true
  raw.takeRole = 'corrected'
  const restored = normalize(p)
  assert.equal(restored.tracks[0].clips[0].takeId, undefined)
  assert.equal(restored.tracks[1].clips[0].takeExternal, true)
})
test('take links do not depend on media ID, tab order or names', () => {
  const { p, raw, midi } = pair()
  raw.audioId = 'remapped'
  p.tracks.reverse()
  p.tracks.push(track('Recording', 'audio', 3, [{ ...raw, start: 40 }]))
  assert.equal(takeGroup(p, midi).raw.c, raw)
  const copied = p.tracks.at(-1).clips[0]
  assert.equal(takeGroup(p, copied).raw.c, copied)
  assert.equal(takeGroup(p, {}), undefined)
  raw.takeRole = 'first'
  midi.takeId = 'not an id'
  const read = normalize(p)
  assert.ok(!read.tracks[0].clips[0].takeId && !read.tracks[1].clips[0].takeId)
})
test('input profiles choose tab, percussion, transposing saxophone or a concert staff', () => {
  const { p, midi } = pair()
  for (const k of ['piano', 'kit', 'tenorSax', 'altoSax', 'bassTab', 'voice', 'guitar']) {
    midi.takePart = k
    assert.equal(autoPart(normalize(p).tracks[1]), staffOf(k))
  }
  assert.equal(methodOf('piano'), 'harmony')
  assert.equal(methodOf('kit'), 'drums')
  assert.equal(methodOf('voice'), 'melody')
  assert.equal(suggestion({ guess: 'unknown' }), 'treble')
  assert.equal(suggestion({ guess: 'bassTab' }), 'bassTab')
})
test('take MIDI preserves timing, velocity and limits the last note to the actual recording', () => {
  const original = [note(65, 0.27, 0.37, 0.4), note(68, 0.8, 1, 0.6), note(77, 1, 1, 0.8), { pitch: NaN }]
  const read = takeNotes(original, 1)
  assert.equal(read.length, 2)
  assert.deepEqual(read[0], original[0])
  assert.equal(read[1].start + read[1].duration, 1)
  assert.equal(original[1].duration, 1)
})
test('assistant setup and review commands still require a user decision', () => {
  const p = demo(),
    s = { p, t: 0, c: 0, n: -1, arm: -1, score: { page: 0 }, progression: [], tab: 'Clip' }
  for (const [text, op] of [
    ['Open mic setup', 'setup'],
    ['Review the mic take', 'review'],
  ]) {
    const command = shortcut(text, p)
    assert.deepEqual(command, { action: 'record', op })
    assert.equal(stage(s, command, 0).requiresReview, true)
  }
})
