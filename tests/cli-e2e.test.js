import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

// Exercise the same argv parser, streams, codecs and file writers as a local
// agent. No app imports, shared test projects, running desktop or model service.
const entry = fileURLToPath(new URL('../src/cli/index.js', import.meta.url))
const executable = process.env.CURE8_TEST_CLI || process.execPath
const prefix = process.env.CURE8_TEST_CLI ? [] : [entry]
const edits = [
  { action: 'addTrack', name: 'Keys', instrument: 'piano' },
  {
    action: 'addClip',
    duration: 4,
    notes: [
      { pitch: 69, start: 0, duration: 1 },
      { pitch: 72, start: 1, duration: 0.5 },
    ],
  },
]

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'cure8-cli-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 3 }))
  const file = (name) => join(cwd, name)
  const options = {
    cwd,
    windowsHide: true,
    timeout: 30000,
    env: { ...process.env, DISPLAY: '', WAYLAND_DISPLAY: '' },
  }

  function run(args, input = '', status = 0) {
    const child = spawnSync(executable, [...prefix, ...args], {
      ...options,
      encoding: 'utf8',
      input: typeof input === 'string' ? input : JSON.stringify(input),
    })
    assert.ifError(child.error)
    assert.equal(child.status, status, [args.join(' '), child.stderr, child.stdout].join('\n'))
    if (status) {
      assert.equal(child.stdout, '')
      const error = JSON.parse(child.stderr)
      assert.equal(error.ok, false)
      return error.error
    }
    if (['mcp', 'stdio'].includes(args[0]))
      return child.stdout
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
    return JSON.parse(child.stdout)
  }

  return { options, file, run, fails: (args, input) => run(args, input, 1) }
}

function assertAudio(bytes, seconds) {
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF')
  assert.equal(bytes.toString('ascii', 8, 16), 'WAVEfmt ')
  assert.equal(bytes.readUInt16LE(20), 1)
  assert.equal(bytes.readUInt16LE(22), 2)
  assert.equal(bytes.readUInt32LE(24), 44100)
  assert.equal(bytes.readUInt16LE(34), 16)
  assert.equal(bytes.length, 44 + 4 * Math.ceil(seconds * 44100))
  for (const channel of [0, 1]) {
    let energy = 0
    for (let at = 44 + channel * 2; at < bytes.length; at += 4) energy += bytes.readInt16LE(at) ** 2
    assert.ok(energy > 1000000, 'Expected audible stereo samples')
  }
}

// Independent 1 second, mono A4 fixture. At 120 BPM the recording spans 2 beats.
function tone() {
  const rate = 22050
  const bytes = Buffer.alloc(44 + rate * 2)
  bytes.write('RIFF')
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(rate, 24)
  bytes.writeUInt32LE(rate * 2, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(rate * 2, 40)
  for (let i = 0; i < rate; i++)
    bytes.writeInt16LE(Math.round(16000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + 2 * i)
  return bytes
}

test('CLI creates, edits from stdin and a file, renders stereo and round-trips MIDI', (t) => {
  const { run, file } = fixture(t)
  assert.equal(run(['version']).headless, true)
  assert.ok(run(['tools']).tools.addNotes)
  const blank = run(['new', '--name', 'Night keys', '--bpm', '120', '-o', 'blank song.cure8'])
  assert.equal(blank.project.tracks, 0)
  const applied = run(
    [
      'apply',
      'blank song.cure8',
      '-o',
      'take.cure8',
      '--wav',
      'take.wav',
      '--seconds',
      '0.5',
      '--midi',
      'take.mid',
    ],
    edits,
  )
  assert.equal(applied.edits.edited, true)
  assert.equal(applied.revision, 1)
  assert.equal(applied.outputs.length, 3)
  for (const output of applied.outputs) assert.equal(output.bytes, readFileSync(file(output.file)).length)
  assertAudio(readFileSync(file('take.wav')), 0.5)
  assert.equal(readFileSync(file('take.mid')).toString('ascii', 0, 4), 'MThd')
  writeFileSync(
    file('change.json'),
    '\uFEFF' + JSON.stringify({ revision: 0, commands: [{ action: 'transpose', value: 2 }] }),
  )
  run(['apply', '-i', 'take.cure8', '-c', 'change.json', '--output', 'edit.cure8'])
  const state = run(['state', 'edit.cure8', '--track', '1', '--clip', '1', '--offset', '1', '--limit', '1'])
  assert.equal(state.project.name, 'Night keys')
  assert.equal(state.focus.noteCount, 2)
  assert.deepEqual(
    state.notes.map((n) => [n.note, n.pitch]),
    [[2, 74]],
  )
  run(['midi', 'edit.cure8', '--track', '1', '-o', 'part.mid'])
  run(['import', 'part.mid', '-o', 'reopened.cure8'])
  const roundTrip = run(['state', 'reopened.cure8'])
  assert.equal(roundTrip.project.bpm, 120)
  assert.deepEqual(
    roundTrip.notes.map((n) => [n.pitch, n.start, n.duration]),
    [
      [71, 0, 1],
      [74, 1, 0.5],
    ],
  )
})

test('dry runs, invalid batches and failed exports leave outputs untouched even with --force', (t) => {
  const { run, fails, file, options } = fixture(t)
  writeFileSync(file('existing.cure8'), 'original')
  const output = ['apply', '-o', 'existing.cure8']
  assert.equal(fails(output, edits).code, 'OUTPUT_EXISTS')
  const preview = run([...output, '--dry-run', '--force', '--wav', 'unused.wav'], edits)
  assert.equal(preview.edits.wouldEdit, true)
  assert.equal(preview.revision, 0)
  assert.deepEqual(preview.outputs, [])
  assert.equal(run(['apply'], { commands: edits, dryRun: true }).edits.edited, false)
  assert.match(fails([...output, '--force'], '{bad-json').message, /JSON/)
  assert.match(
    fails([...output, '--force'], [...edits, { action: 'setNote', note: 1, pitch: 128 }]).message,
    /pitch/,
  )
  assert.equal(fails([...output, '--force'], { revision: 2, commands: edits }).code, 'STALE_REVISION')
  assert.match(
    fails([...output, '--force', '--wav', 'empty.wav', '--seconds', '0.1', '--midi', 'empty.mid'], {
      action: 'setProject',
      bpm: 100,
    }).message,
    /No MIDI notes/,
  )
  assert.deepEqual(readdirSync(options.cwd), ['existing.cure8'])
  assert.equal(readFileSync(file('existing.cure8'), 'utf8'), 'original')
  run([...output, '--force'], edits)
  assert.equal(run(['state', 'existing.cure8']).notes[0].pitch, 69)
})

test('freeze embeds playable audio and unfreeze restores the MIDI in another process', (t) => {
  const { run, file } = fixture(t)
  run(['apply', '-o', 'source.cure8'], edits)
  run(['freeze', 'source.cure8', '--track', '1', '-o', 'frozen.cure8'])
  const state = run(['state', 'frozen.cure8'])
  assert.equal(state.tracks[0].frozen, 'piano')
  assert.equal(state.clips[0].audio, true)
  run(['render', 'frozen.cure8', '--track', '1', '--seconds', '0.25', '-o', 'frozen.wav'])
  assertAudio(readFileSync(file('frozen.wav')), 0.25)
  run(['unfreeze', 'frozen.cure8', '--track', '1', '-o', 'restored.cure8'])
  const restored = run(['state', 'restored.cure8'])
  assert.equal(restored.tracks[0].instrument, 'piano')
  assert.deepEqual(restored.notes, run(['state', 'source.cure8']).notes)
})

test('transcription at 120 BPM retains raw audio and a muted A4 performance with MIDI export', (t) => {
  const { run, file } = fixture(t)
  writeFileSync(file('A4.wav'), tone())
  const args = ['transcribe', 'A4.wav', '--bpm', '120', '--mode', 'melody', '--grid', '0.25', '-o']
  run([...args, 'take.cure8'])
  const state = run(['state', 'take.cure8', '--track', '2'])
  assert.equal(state.project.bpm, 120)
  assert.deepEqual(
    state.tracks.map((row) => [row.instrument, row.mute]),
    [
      ['audio', false],
      ['piano', true],
    ],
  )
  assert.equal(state.clips[0].duration, 2)
  assert.equal(state.notes[0].pitch, 69)
  assert.equal(state.notes[0].start, 0)
  run([...args, 'performance.mid'])
  const midi = run(['state', 'performance.mid'])
  assert.equal(midi.project.bpm, 120)
  assert.equal(midi.notes[0].pitch, 69)
  run(['render', 'take.cure8', '--seconds', '0.5', '-o', 'raw.wav'])
  assertAudio(readFileSync(file('raw.wav')), 0.5)
})

test('read-only stdio denies edits, unapproved outputs and path overrides while allowing fixed exports', (t) => {
  const { run, file } = fixture(t)
  const requests = [
    ['tools'],
    ['execute', { commands: edits }],
    ['save'],
    ['export', { format: 'midi' }],
    ['export', { format: 'wav', path: 'other.wav' }],
    ['state'],
    ['export', { format: 'wav', seconds: 0.25 }],
  ]
  const input = requests.map(([method, params], id) => JSON.stringify({ id, method, params })).join('\n')
  const rows = run(['stdio', '--demo', '--read-only', '--wav', 'allowed.wav'], input)
  assert.deepEqual(
    rows.map((r) => r.id),
    requests.map((_, id) => id),
  )
  assert.equal(rows[0].result.permissions.edit, false)
  assert.deepEqual(
    rows.slice(1, 5).map((r) => r.error.code),
    ['NOT_AUTHORIZED', 'NOT_AUTHORIZED', 'NOT_AUTHORIZED', 'INVALID_PARAMS'],
  )
  assert.equal(rows[5].result.revision, 0)
  assert.equal(rows[6].result.file, 'allowed.wav')
  assert.equal(existsSync(file('other.wav')), false)
  assertAudio(readFileSync(file('allowed.wav')), 0.25)
})

test('MCP can import approved assets, transcribe a trimmed clip, freeze and restore MIDI, save and export', (t) => {
  const { file, run } = fixture(t)
  writeFileSync(file('tone.wav'), tone())
  run(['apply', '--midi', 'keys.mid'], edits)
  const args = [
    'mcp',
    '--bpm',
    '120',
    '--beat',
    '2',
    '--asset',
    'tone.wav',
    '--asset',
    'keys.mid',
    '-o',
    'agent.cure8',
    '--wav',
    'mix.wav',
  ]
  const call = (id, method, params = {}) => ({
    id,
    method: 'tools/call',
    params: { name: 'cure8_' + method, arguments: params },
  })
  const edit = (id, revision, cmd, dryRun = false) =>
    call(id, 'execute', { revision, commands: [cmd], dryRun })
  const requests = [
    {
      id: 'start',
      method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } },
    },
    { method: 'notifications/initialized' },
    { id: 'list', method: 'tools/list' },
    call('catalog', 'tools'),
    edit('denied', 0, { action: 'importAsset', asset: 3 }),
    edit('path', 0, { action: 'importAsset', asset: 1, path: 'elsewhere.wav' }),
    edit('preview', 0, { action: 'importAsset', asset: 1 }, true),
    call('blank', 'state'),
    edit('audio', 0, { action: 'importAsset', asset: 1 }),
    edit('trim', 1, { action: 'setClip', offset: 0.25, duration: 1, reversed: true }),
    edit('detect', 2, { action: 'transcribe', mode: 'melody', grid: 0.25 }),
    call('transcribed', 'state'),
    edit('midi', 3, { action: 'importAsset', asset: 2, start: 0 }),
    edit('freeze', 4, { action: 'freezeMidi', op: 'freeze', track: 3 }),
    call('frozen', 'state'),
    call('render', 'export', { format: 'wav', track: 3, seconds: 0.25, revision: 5 }),
    edit('thaw', 5, { action: 'freezeMidi', op: 'unfreeze', track: 3 }),
    call('save', 'save', { revision: 6 }),
  ]
  const input = requests.map((request) => JSON.stringify({ jsonrpc: '2.0', ...request })).join('\n') + '\n'
  const rows = run(args, input)
  assert.deepEqual(
    rows.map((r) => r.id),
    requests.filter((r) => r.id).map((r) => r.id),
  )
  const byId = Object.fromEntries(
    rows.map(({ id, result, error }) => {
      assert.equal(error, undefined, JSON.stringify(error))
      if (!['denied', 'path'].includes(id)) assert.ok(!result.isError, id + ' ' + result.content?.[0]?.text)
      return [id, result.structuredContent ?? result]
    }),
  )
  assert.equal(byId.start.protocolVersion, '2025-11-25')
  assert.ok(byId.list.tools.some((tool) => tool.name === 'cure8_execute'))
  assert.deepEqual(
    byId.catalog.assets.map((a) => [a.asset, a.file]),
    [
      [1, 'tone.wav'],
      [2, 'keys.mid'],
    ],
  )
  assert.ok(byId.denied.isError && byId.path.isError)
  assert.equal(byId.preview.wouldEdit, true)
  assert.equal(byId.blank.project.trackCount, 0)
  assert.equal(byId.transcribed.clips[0].start, 2)
  assert.equal(byId.transcribed.clips[0].duration, 1)
  assert.equal(byId.transcribed.notes[0].pitch, 69)
  assert.equal(byId.transcribed.tracks[1].mute, true)
  assert.equal(byId.frozen.tracks[2].frozen, 'piano')
  assertAudio(readFileSync(file('mix.wav')), 0.25)
  assert.equal(byId.save.revision, 6)
  const restored = run(['state', 'agent.cure8', '--track', '3'])
  assert.equal(restored.tracks[2].instrument, 'piano')
  assert.deepEqual(
    restored.notes.map((n) => n.pitch),
    [69, 72],
  )
})

test('a live agent can re-save its own draft but cannot clobber a concurrent edit or use stale revisions', async (t) => {
  const { run, file, options } = fixture(t)
  const child = spawn(executable, [...prefix, 'stdio', '-o', 'draft.cure8', '--midi', 'part.mid'], options)
  const exit = once(child, 'close')
  t.after(async () => {
    if (child.exitCode === null) child.kill()
    await exit
  })
  const replies = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let id = 0
  async function request(method, params) {
    child.stdin.write(JSON.stringify({ id: ++id, method, params }) + '\n')
    const line = await replies.next()
    assert.ok(!line.done, 'Unexpected EOF waiting for ' + method)
    const response = JSON.parse(line.value)
    assert.equal(response.id, id)
    return response
  }
  assert.equal((await request('execute', { revision: 0, commands: edits })).result.revision, 1)
  assert.equal((await request('save', { path: 'other.cure8' })).error.code, 'INVALID_PARAMS')
  assert.equal((await request('save', { revision: 1 })).result.revision, 1)
  assert.equal(run(['state', 'draft.cure8']).notes[0].pitch, 69)
  for (const [method, params] of [
    ['save', {}],
    ['export', { format: 'midi' }],
    ['execute', { commands: edits }],
  ])
    assert.equal((await request(method, { ...params, revision: 0 })).error.code, 'STALE_REVISION')
  assert.equal(existsSync(file('part.mid')), false)
  const commands = [{ action: 'transpose', value: 3 }]
  assert.equal((await request('execute', { revision: 1, commands })).result.revision, 2)
  assert.equal((await request('save', { revision: 2 })).result.revision, 2)
  assert.equal(run(['state', 'draft.cure8']).notes[0].pitch, 72)
  writeFileSync(file('draft.cure8'), 'edited by another process')
  assert.equal((await request('save', { revision: 2 })).error.code, 'OUTPUT_CHANGED')
  assert.equal(readFileSync(file('draft.cure8'), 'utf8'), 'edited by another process')
  assert.equal(existsSync(file('other.cure8')), false)
  child.stdin.end()
  assert.deepEqual(await exit, [0, null])
})
