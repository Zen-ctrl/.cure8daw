import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demo } from '../src/music.js'
import { stage, stateOf, catalog } from '../src/control.js'
const session = () => ({
  p: demo(),
  t: 0,
  c: 0,
  n: -1,
  arm: 1,
  score: { page: 0 },
  progression: [],
  tab: 'Clip',
})
test('a batch targets new material, then controls score and transport', () => {
  const s = session(),
    saved = structuredClone(s)
  const x = stage(
    s,
    {
      commands: [
        { action: 'setProject', bpm: 128, root: 'D', scale: 'Harmonic minor' },
        { action: 'addTrack', instrument: 'piano', name: 'Figure' },
        { action: 'addClip', start: 0, duration: 4 },
        { action: 'addNotes', notes: [{ pitch: 62, start: 0, duration: 1 }] },
        { action: 'setNote', note: 1, pitch: 65 },
        { action: 'transpose', value: 3 },
        { action: 'setTrack', volume: -8, fx: { reverb: 0.2 } },
        { action: 'score', part: 'piano', split: true },
        { action: 'transport', op: 'seek', beat: 0 },
        { action: 'transport', op: 'play' },
      ],
    },
    0,
  )
  assert.equal(x.labels.length, 10)
  assert.deepEqual(s, saved)
  assert.equal(x.p.tracks.length, 9)
  assert.equal(x.p.tracks.at(-1).clips[0].notes[0].pitch, 68)
  assert.equal(x.p.tracks.at(-1).fx.reverb, 0.2)
  assert.equal(x.tail.length, 3)
  assert.equal(x.arm, 1)
  assert.ok(!x.requiresReview)
})
test('rejects unsupported actions, unsafe parameter names, invalid batches and unbounded values atomically', () => {
  const s = session(),
    saved = structuredClone(s)
  for (const bad of [
    { action: 'exec' },
    { action: '__proto__' },
    { action: 'constructor' },
    { action: 'settings', script: 'alert(1)' },
    { action: 'volume', value: NaN },
    { action: 'transpose', value: 300 },
    { action: 'setProject', global: true },
    { action: 'preview', pitches: [-1] },
    { action: 'transport', op: 'seek', beat: 1e8 },
    { action: 'select', clip: 1e4 },
    { action: 'score', part: 'foo' },
    { action: 'view', side: 'true' },
    { action: 'theory', degrees: [0] },
  ]) {
    assert.throws(() => stage(s, { commands: [{ action: 'volume', value: -1 }, bad] }, 0))
  }
  assert.throws(() => stage(s, { commands: [] }, 0))
  assert.throws(() => stage(s, { commands: Array(65).fill({ action: 'sort' }) }, 0))
  assert.throws(() =>
    stage(
      s,
      {
        commands: [
          { action: 'transport', op: 'play' },
          { action: 'tempo', value: 91 },
        ],
      },
      0,
    ),
  )
  assert.deepEqual(s, saved)
})
test('privileged actions require review even with direct music control and cannot be nested', () => {
  const s = session()
  for (const cmd of [
    { action: 'workspace', op: 'split', project: 2 },
    { action: 'browser', op: 'show' },
    { action: 'separate' },
    { action: 'transcribe', mode: 'melody' },
    { action: 'freezeMidi', op: 'freeze' },
    { action: 'file', op: 'wav' },
    { action: 'record', op: 'start' },
    { action: 'record', op: 'stop' },
    { action: 'device', kind: 'output', index: 0 },
    { action: 'settings' },
    { action: 'plugin', op: 'scan' },
    { action: 'plugin', op: 'proteus' },
    { action: 'plugin', op: 'render', index: 1, parameters: { 5: 0.26 } },
  ]) {
    const draft = stage(s, cmd, 0)
    assert.equal(draft.requiresReview, true)
    assert.equal(draft.edited, false)
    assert.throws(() => stage(s, { commands: [{ action: 'tempo', value: 115 }, cmd] }, 0))
  }
  for (const cmd of [
    { action: 'file', op: 'save', path: 'x' },
    { action: 'plugin', op: 'proteus', index: 1 },
    { action: 'plugin', op: 'render', index: 1, parameters: { foo: 0 } },
    { action: 'plugin', op: 'render', index: 1, parameters: { 1: 55 } },
    { action: 'device', kind: 'camera', index: 1 },
    { action: 'settings', mode: 'auto' },
  ])
    assert.throws(() => stage(s, cmd, 0))
})
test('browser controls require independent review and retain the exact reviewed target', () => {
  const s = session(),
    saved = structuredClone(s)
  for (const action of [
    ...['show', 'hide', 'back', 'forward', 'reload', 'stop'].map((op) => ({ op })),
    { op: 'search', query: 'D♭ loops & jazz' },
    { op: 'search', query: 'a'.repeat(512) },
    { op: 'navigate', url: 'https://example.com/Audio?Q=x#Track' },
    { op: 'scroll', pages: -5 },
    { op: 'scroll', pages: 5 },
    { op: 'follow', index: 1 },
    { op: 'follow', index: 20 },
    { op: 'download', index: 20 },
    { op: 'import', index: 1 },
    { op: 'import', index: 100 },
  ]) {
    const cmd = { action: 'browser', ...action }
    const x = stage(s, cmd, 0)
    assert.equal(x.requiresReview, true)
    assert.equal(x.edited, false)
    assert.deepEqual(x.tail, [cmd])
    assert.equal(x.control, x.tail[0])
    assert.ok(Object.isFrozen(x.control))
    assert.throws(() => stage(s, { commands: [cmd, { action: 'transport', op: 'play' }] }, 0), /separately/)
    cmd.op = 'settings'
    assert.equal(x.control.op, action.op)
  }
  assert.equal(stage(s, { action: 'browser', op: 'search', query: '  Jazz  ' }, 0).control.query, 'Jazz')
  assert.equal(
    stage(s, { action: 'browser', op: 'navigate', url: 'https://EXAMPLE.COM' }, 0).control.url,
    'https://example.com/',
  )
  assert.deepEqual(s, saved)
})
test('browser controls reject unlisted capabilities, unsafe targets, malformed fields and invalid indices', () => {
  const s = session()
  for (const fields of [
    {},
    { op: 'eval' },
    { op: 'cookies' },
    { op: 'share' },
    { op: 'submit' },
    { op: 'show', script: '' },
    { op: 'hide', query: '' },
    { op: 'search' },
    { op: 'follow' },
    { op: 'download', index: 21 },
    { op: 'download', index: 1, url: 'https://example.com/' },
    { op: 'import', path: 'song.wav' },
    { op: 'follow', index: 1, url: 'https://example.com/' },
    ...[0, null, [], '  ', 'one\ntwo', 'x\u202Ey', 'a'.repeat(513), 'あ'.repeat(512)].map((query) => ({
      op: 'search',
      query,
    })),
    ...[
      null,
      123,
      'http://example.com/',
      'https://localhost/',
      'https://127.0.0.1/',
      'https://[::1]/',
      'https://10.0.0.1/',
      'https://user:pw@example.com/',
      'https://example.com:8800/',
      'file:///x',
      'javascript:alert(0)',
      'https://example.com/' + 'a'.repeat(2048),
    ].map((url) => ({ op: 'navigate', url })),
    ...[0, -6, 6, 1.5, '1', true].map((pages) => ({ op: 'scroll', pages })),
    ...[0, -1, 21, 1.2, '1'].map((index) => ({ op: 'follow', index })),
    ...[0, -1, 101, 2.5, '9'].map((index) => ({ op: 'import', index })),
  ])
    assert.throws(() => stage(s, { action: 'browser', ...fields }, 0), JSON.stringify(fields))
})
test('state pages omit media paths, internal IDs, session credentials and private warnings', () => {
  const s = session(),
    t = s.p.tracks[0]
  s.p.warnings = ['private information']
  s.token = 'secret'
  t.clips[0].fileName = 'secret.wav'
  t.clips[0].audioId = 'private information'
  const out = stateOf(s, 12, { beat: 6 }, { track: 1, clip: 1, offset: 2, limit: 3 })
  assert.equal(out.notes.length, 3)
  assert.equal(out.notes[0].note, 3)
  assert.equal(out.revision, 12)
  assert.equal(out.score.page, 1)
  assert.doesNotMatch(JSON.stringify(out), /private information|secret/)
  assert.throws(() => stateOf(s, 1, { beat: 0 }, { limit: 999 }))
  assert.equal(Object.keys(catalog.tools).length, 56)
})
test('selection and track reordering preserve addressed clip, score settings and armed instrument', () => {
  const s = session()
  const result = stage(
    s,
    {
      commands: [
        { action: 'select', track: 3, clip: 2 },
        { action: 'moveTrack', track: 2, toTrack: 4 },
        { action: 'arm', track: 2 },
      ],
    },
    0,
  )
  assert.equal(result.arm, 3)
  assert.equal(result.p.tracks[result.arm].name, s.p.tracks[1].name)
  assert.equal(result.control.track, 2)
  assert.equal(result.p.tracks[1].name, s.p.tracks[2].name)
  const other = stage(
    s,
    {
      commands: [
        { action: 'select', track: 1, clip: 3 },
        { action: 'duplicate' },
        { action: 'setClip', name: 'Reprise II' },
      ],
    },
    0,
  )
  assert.equal(other.p.tracks[0].clips.at(-1).name, 'Reprise II')
  assert.equal(
    other.p.tracks[0].clips.at(-1).start,
    s.p.tracks[0].clips[2].start + s.p.tracks[0].clips[2].duration,
  )
})
test('mix controls, progression and legacy generator targets share command units', () => {
  const s = session()
  const x = stage(
    s,
    {
      commands: [
        { action: 'setVolume', track: 1, value: -9 },
        { action: 'reverb', track: 1, value: 17 },
        { action: 'drums', bars: 2 },
        { action: 'progression', degrees: [1, 4, 5, 1], beats: 2 },
        { action: 'view', tab: 'Mix' },
      ],
    },
    2,
  )
  assert.equal(x.p.tracks[0].fx.reverb, 0.17)
  assert.equal(x.p.tracks[0].volume, -9)
  assert.equal(x.p.tracks.at(-2).instrument, 'drums')
  assert.equal(x.p.tracks.at(-1).clips[0].duration, 8)
  assert.equal(x.control.tab, 'Mix')
})
