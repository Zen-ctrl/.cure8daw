import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSession } from '../src/cli/session.js'
import { clip, demo, project, track } from '../src/music.js'
import { editTools } from '../src/edits.js'

const seek = (beat) => ({ action: 'transport', op: 'seek', beat })
const history = (op, count = 1) => ({ action: 'history', op, count })

test('compose, inspect and revise an arrangement using only JSON commands', () => {
  const session = createSession(project('Blue hour'), { beat: 5.5 })
  assert.equal(session.revision, 0)
  assert.equal(session.state().selection.track, null)
  const commands = [
    { action: 'setProject', bpm: 122, root: 'D', scale: 'Minor' },
    { action: 'progression', degrees: [1, 6, 3, 7], beats: 2 },
    { action: 'setTrack', name: 'Keys', fx: { reverb: 0.22 } },
    { action: 'drums', bars: 2 },
    { action: 'addTrack', name: 'Answer', instrument: 'lead' },
    { action: 'addClip', duration: 8 },
    {
      action: 'addNotes',
      notes: [
        { pitch: 62, start: 0, duration: 1 },
        { pitch: 65, start: 1, duration: 0.5 },
      ],
    },
    { action: 'select', note: 2 },
    seek(9),
  ]
  const preview = session.execute({ commands, revision: 0, dryRun: true })
  assert.equal(preview.status, 'preview')
  assert.equal(preview.edited, false)
  assert.equal(preview.wouldEdit, true)
  assert.equal(preview.revision, 0)
  assert.equal(preview.beat, 9)
  assert.equal(session.project.tracks.length, 0)
  assert.equal(session.state().transport.beat, 5.5)
  assert.deepEqual(session.state().history, { undo: 0, redo: 0 })
  const result = session.execute({ commands, revision: 0 })
  assert.equal(result.status, 'applied')
  assert.equal(result.revision, 1)
  assert.equal(result.edited, true)
  assert.deepEqual(result.labels, preview.labels)
  assert.deepEqual(result.history, { undo: 1, redo: 0 })
  const state = session.state()
  assert.deepEqual(state.selection, { track: 3, clip: 1, note: 2 })
  assert.equal(state.theoryAids.selected.pitch, 65)
  assert.equal(state.transport.beat, 9)
  assert.equal(state.clips[0].start, 4)
  assert.equal(state.project.key, 'D Minor')
  assert.equal(state.tracks[0].name, 'Keys')
  assert.equal(state.tracks[2].name, 'Answer')
  assert.equal(state.tracks[1].instrument, 'drums')
  const page = session.state({ track: 1, clip: 1, offset: 2, limit: 3 })
  assert.equal(page.focus.fx.reverb, 0.22)
  assert.equal(page.focus.noteCount, 12)
  assert.deepEqual(
    page.notes.map((n) => n.note),
    [3, 4, 5],
  )
  assert.ok(page.harmony.changes.length)
  assert.deepEqual(page.selection, state.selection)
  page.focus.fx.reverb = 1
  assert.equal(session.project.tracks[0].fx.reverb, 0.22)
  session.execute({
    revision: 1,
    commands: [
      { action: 'setNote', note: 2, pitch: 69 },
      { action: 'splitClip' },
      { action: 'transport', op: 'home' },
    ],
  })
  assert.equal(session.state().transport.beat, 0)
  assert.equal(session.state().selection.clip, 2)
  assert.equal(session.state({ clip: 1 }).notes[1].pitch, 69)
  assert.equal(session.state({ offset: 1, limit: 1 }).clips[0].start, 9)
})

test('failed batches, unsupported controls and stale edits leave all session state intact', () => {
  const original = demo(),
    session = createSession(original)
  const selected = session.execute({ commands: [{ action: 'select', track: 2, clip: 2 }, seek(24)] })
  assert.equal(selected.revision, 1)
  assert.equal(selected.edited, false)
  const snapshot = structuredClone(session.project)
  const state = session.state()
  assert.deepEqual(state.history, { undo: 0, redo: 0 })
  const commands = [
    { action: 'setNote', note: 1, pitch: 90 },
    { action: 'setTrack', pan: -0.8 },
  ]
  assert.throws(() => session.execute({ commands, revision: 0 }), { code: 'STALE_REVISION' })
  for (const bad of [
    { action: 'setNote', note: 1, pitch: 150 },
    { action: 'select', track: 1, note: 500000 },
    { action: 'setClip', start: 500, crossfade: 'linear' },
    { action: 'setTrack', fx: { unknown: 1 } },
    { action: 'volume', track: 0, value: 3 },
    { action: 'drums', track: 3 },
    { action: 'melody', rhythm: 'straight' },
    seek(-0.01),
    history('undo'),
  ])
    assert.throws(() => session.execute({ commands: [...commands, bad] }))
  const catalog = session.tools()
  for (const name of Object.keys(editTools)) assert.ok(catalog.tools[name])
  for (const action of [
    'view',
    'arm',
    'theory',
    'preview',
    'visuals',
    'browser',
    'record',
    'file',
    'score',
    'settings',
    'device',
    'workspace',
    'plugin',
    'freezeMidi',
    'transcribe',
    'separate',
    'exec',
    '__proto__',
    'constructor',
  ]) {
    assert.ok(!Object.hasOwn(catalog.tools, action))
    assert.throws(() => session.execute({ commands: [...commands, { action }] }), {
      code: 'UNSUPPORTED_COMMAND',
    })
  }
  for (const op of ['play', 'backward', 'pause', 'stop', 'loop', 'metronome'])
    assert.throws(() => session.execute({ commands: [{ action: 'transport', op }] }), {
      code: 'UNSUPPORTED_COMMAND',
    })
  session.execute({ commands, dryRun: true })
  assert.equal(session.project, original)
  assert.deepEqual(session.project, snapshot)
  assert.deepEqual(session.state(), state)
})

test('history steps are atomic, bounded and include selection and playhead', () => {
  const session = createSession(project('Initial'))
  const run = (...commands) => session.execute({ commands })
  run({ action: 'bass', bars: 2 }, seek(8))
  run({ action: 'drums' }, { action: 'select', track: 1 }, seek(12))
  run({ action: 'addTrack' }, { action: 'addClip' })
  const previous = session.project
  const preview = session.execute({ commands: [history('undo', 2)], dryRun: true })
  assert.equal(preview.beat, 8)
  assert.equal(session.project, previous)
  assert.throws(() => run(history('undo', 4)))
  assert.equal(session.revision, 3)
  assert.equal(run(history('undo', 2)).edited, true)
  assert.equal(session.project.tracks.length, 1)
  assert.equal(session.state().transport.beat, 8)
  assert.deepEqual(session.state().history, { undo: 1, redo: 2 })
  assert.throws(() => run(history('redo', 3)))
  run(history('redo'))
  assert.equal(session.project.tracks.length, 2)
  assert.equal(session.state().selection.track, 1)
  assert.equal(session.state().transport.beat, 12)
  run(history('undo'))
  run(history('redo', 2))
  assert.equal(session.project, previous)
  run(history('undo', 3))
  assert.equal(session.project.tracks.length, 0)
  run({ action: 'pad' })
  assert.throws(() => run(history('redo')))
  for (let i = 1; i <= 41; i++) run({ action: 'setProject', name: String(i) })
  assert.equal(session.state().history.undo, 40)
  run(history('undo', 40))
  assert.equal(session.project.name, '1')
  assert.throws(() => run(history('undo')))
})

test('audio edits keep source references internal and preserve the original clip', () => {
  const p = project('Take')
  const take = { ...clip('Guitar', 0, 8, []), audioId: 'internal-ref', audioPath: '/private/recording.wav' }
  p.tracks = [track('Mic', 'audio', 0, [take])]
  const session = createSession(p)
  session.execute({
    commands: [{ action: 'duplicate' }, { action: 'setClip', start: 6, reversed: true, crossfade: 'power' }],
  })
  const state = session.state()
  assert.equal(state.clips[0].fadeOut, 2)
  assert.equal(state.clips[1].fadeIn, 2)
  assert.equal(state.clips[1].reversed, true)
  assert.equal(session.project.tracks[0].clips[1].audioId, take.audioId)
  assert.doesNotMatch(JSON.stringify(state), /internal-ref|private/)
  assert.equal(take.fadeOut, undefined)
  assert.throws(() => session.execute({ commands: [{ action: 'replaceNotes', notes: [] }] }))
  session.execute({ commands: [history('undo')] })
  assert.equal(session.project, p)
})

test('invalid envelopes and page requests cannot target a different clip by coercion', () => {
  const session = createSession(demo())
  for (const beat of [NaN, '4', -1, 17]) assert.throws(() => createSession(project(), { beat }))
  const commands = [{ action: 'sort' }]
  for (const request of [
    null,
    [],
    {},
    { commands: [] },
    { commands: [null] },
    { commands: Array(65).fill(commands[0]) },
    { commands, revision: '0' },
    { commands, dryRun: 'true' },
    { commands, dryrun: true },
    { commands: [seek(4), ...commands] },
  ])
    assert.throws(() => session.execute(request))
  for (const params of [
    null,
    { track: '1' },
    { clip: true },
    { offset: -1 },
    { limit: 513 },
    { limit: null },
    { track: 9 },
    { clip: 1.25 },
    { clip: 0 },
    { offest: 3 },
  ])
    assert.throws(() => session.state(params))
  assert.equal(session.revision, 0)
})

test('all advertised actions can run without a renderer, device or model', () => {
  const session = createSession(demo())
  const examples = {
    melody: { degrees: [0, 2, 4, 5, 7, 5, 3, 1], rhythm: 'flowing' },
    volume: { value: -2 },
    setVolume: { value: -8 },
    reverb: { value: 25 },
    tempo: { value: 111 },
    move: { value: 2 },
    transpose: { value: 7 },
    setProject: { master: -1 },
    setTrack: { pan: 0.8 },
    moveTrack: { toTrack: 4 },
    setClip: { fadeIn: 1 },
    splitClip: { beat: 1 },
    addNotes: { notes: [{ pitch: 71, start: 0.25, duration: 1 }] },
    replaceNotes: { notes: [] },
    setNote: { note: 1, duration: 0.25 },
    removeNotes: { notes: [1] },
    progression: { degrees: [1, 6, 4, 5] },
    select: { clip: 3 },
    transport: { op: 'seek', beat: 4 },
    history: { op: 'undo' },
  }
  for (const [action, description] of Object.entries(session.tools().tools)) {
    const s = createSession(demo())
    assert.equal(typeof description, 'string', action)
    if (action === 'history') s.execute({ commands: [{ action: 'chords' }] })
    const result = s.execute({ commands: [{ action, ...examples[action] }] })
    assert.equal(result.status, 'applied', action)
    assert.equal(result.edited, !['select', 'transport'].includes(action), action)
    assert.ok(JSON.stringify(s.state()))
  }
})
