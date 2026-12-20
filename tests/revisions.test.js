import test from 'node:test'
import assert from 'node:assert/strict'
import { clip, note, track, project } from '../src/music.js'
import { branchProject, writableNote, rewriteNotes } from '../src/revisions.js'
import { stage } from '../src/control.js'
function freeze(x) {
  if (x && typeof x === 'object') {
    for (const item of Object.values(x)) freeze(item)
    Object.freeze(x)
  }
  return x
}
function fixture() {
  const p = project()
  p.tracks.push(
    track('Keyboard', 'piano', 0, [clip('Theme', 0, 8, [note(45, 0, 2), note(50, 2.1, 4), note(57, 7, 1)])]),
  )
  return freeze(p)
}
test('history shares read-only MIDI until an edit and isolates track and clip properties', () => {
  const original = fixture(),
    p = branchProject(original),
    t = p.tracks[0],
    c = t.clips[0],
    src = original.tracks[0].clips[0].notes
  assert.equal(c.notes, src)
  t.fx.release = 60
  t.pan = 0.2
  c.start = 4
  writableNote(c, 1).pitch = 55
  assert.notEqual(c.notes, src)
  assert.equal(c.notes[0], src[0])
  assert.equal(c.notes[1].pitch, 55)
  const v = branchProject(p)
  rewriteNotes(c, (n) => (n.start += 0.25))
  c.notes = c.notes.toSpliced(1, 1)
  assert.equal(v.tracks[0].clips[0].notes[1].pitch, 55)
  assert.equal(v.tracks[0].clips[0].notes[1].start, 2.1)
  assert.deepEqual(original, fixture())
})
test('reviewing a command batch cannot change the current song or undo history', () => {
  const p = fixture(),
    s = { p, t: 0, c: 0, n: -1, arm: 0 }
  for (const cmd of [
    { action: 'setNote', note: 1, pitch: 49 },
    { action: 'transpose', value: 2 },
    { action: 'humanize' },
    { action: 'quantize' },
    { action: 'reverse' },
    { action: 'duplicate' },
    { action: 'splitClip', beat: 4 },
  ]) {
    const updated = stage(s, cmd, 0).p
    assert.notEqual(updated.tracks[0].clips, p.tracks[0].clips)
    assert.deepEqual(p, fixture())
  }
  assert.throws(() =>
    stage(
      s,
      {
        commands: [
          { action: 'setNote', note: 2, pitch: 70 },
          { action: 'setNote', note: 500, pitch: 73 },
        ],
      },
      0,
    ),
  )
  assert.equal(s.p.tracks[0].clips[0].notes[1].pitch, 50)
})

test('all advertised tools accept a valid request without mutating a pending project', async () => {
  const { tools } = await import('../src/control.js')
  const song = fixture(),
    s = { p: song, t: 0, c: 0, n: -1, arm: 0 }
  const commands = {
    lesson: { topic: 'score' },
    renderOptions: {},
    suggestNotes: { notes: [{ pitch: 64, start: 2, duration: 0.5 }] },
    melody: {},
    chords: {},
    bass: {},
    drums: {},
    arpeggio: {},
    pad: {},
    volume: { value: 1 },
    setVolume: { value: -3 },
    reverb: { value: 20 },
    tempo: { value: 108 },
    transpose: { value: 5 },
    move: { value: 1 },
    duplicate: {},
    mute: {},
    solo: {},
    quantize: {},
    reverse: {},
    humanize: {},
    sort: {},
    setProject: { root: 'D' },
    setTrack: { pan: 0.5 },
    addTrack: {},
    removeTrack: {},
    moveTrack: { toTrack: 1 },
    duplicateTrack: {},
    addClip: {},
    setClip: { name: 'Bridge' },
    splitClip: { beat: 4 },
    removeClip: {},
    addNotes: { notes: [note(67, 1, 1)] },
    replaceNotes: { notes: [] },
    setNote: { note: 1, duration: 1 },
    removeNotes: { notes: [1] },
    progression: { degrees: [1, 4, 5, 1] },
    select: { track: 1, clip: 1, note: 1 },
    transport: { op: 'play' },
    arm: { track: 1 },
    view: { tab: 'Device' },
    visuals: { layout: 'both', palette: 'glacier', scene: 'orbit' },
    score: { part: 'piano' },
    theory: { op: 'scale' },
    preview: { pitches: [60] },
    history: { op: 'undo' },
    workspace: { op: 'single' },
    browser: { op: 'show' },
    separate: {},
    freezeMidi: { op: 'freeze' },
    transcribe: { mode: 'melody' },
    file: { op: 'open' },
    record: { op: 'start' },
    device: { kind: 'midi', index: 0 },
    plugin: { op: 'scan' },
    settings: {},
  }
  assert.deepEqual(Object.keys(commands).sort(), Object.keys(tools).sort())
  for (const [action, payload] of Object.entries(commands)) {
    const proposal = stage(s, { action, ...payload }, 0)
    assert.ok(proposal.labels.length, action)
    assert.deepEqual(s.p, fixture(), action)
  }
})
