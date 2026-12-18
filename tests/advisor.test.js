import { test } from 'node:test'
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { askAI, stopAI } from '../src/assistant.js'
import { aidData, describeIdea } from '../src/aid-data.js'
import { demo } from '../src/music.js'

function session() {
  const p = demo()
  p.tracks[0].clips[0].notes[2].pitch = 54
  return {
    project: { bpm: p.bpm, root: p.root, scale: p.scale },
    selection: { track: 1, clip: 1, note: 3 },
    tracks: [{ name: 'Full arrangement' }],
    theoryAids: aidData({ p, t: 0, c: 0, n: 2, progression: [0, 4] }),
  }
}

// Exercise the bundled and file modes through the public API without needing
// a llama.cpp binary, a model download or an inference service on the test host.
function provider(t) {
  const spawn = t.mock.method(childProcess, 'spawn', () => ({
    pid: 1,
    exitCode: null,
    on() {},
    stderr: { on() {} },
    kill() {},
  }))
  syncBuiltinESMExports()
  t.after(() => {
    stopAI()
    spawn.mock.restore()
    syncBuiltinESMExports()
  })
  const mock = { text: 'Ask response' }
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/health')) return new Response()
    mock.body = JSON.parse(options.body)
    return Response.json({ answer: mock.text, choices: [{ message: { content: mock.text } }] })
  })
  return mock
}

const bundled = { mode: 'bundled', weights: import.meta.filename }
const next = 'What chord comes next?'
const data = (body) =>
  JSON.parse(body.messages[1].content.split('\nRequest: ')[0].slice('Session data: '.length))

test('Local chord advice accepts only a single ranked option and always uses the measured wording', async (t) => {
  const service = provider(t)
  const context = session()
  const ask = () => askAI('.', bundled, { context, prompt: next })
  for (const [i, item] of context.theoryAids.nextChords.entries()) {
    service.text = JSON.stringify({ index: i + 1 })
    assert.equal(await ask(), describeIdea(item))
  }
  const { json_schema: format } = service.body.response_format
  assert.equal(format.strict, true)
  assert.deepEqual(format.schema.required, ['index'])
  assert.deepEqual(format.schema.properties.index, { type: 'integer', enum: [1, 2, 3] })
  assert.equal(format.schema.additionalProperties, false)
  assert.deepEqual(data(service.body).theoryAids, context.theoryAids)
  for (const invalid of [
    'C',
    'null',
    '{}',
    '{"index":"1"}',
    '{"index":1.1}',
    '{"index":0}',
    '{"index":4}',
    '{"index":1,"action":"removeTrack"}',
  ]) {
    service.text = invalid
    await assert.rejects(ask(), /chord choice/)
  }
})

test('Theory Ask supplies complete measured data, preserves chromatic options and leaves unrelated Ask unchanged', async (t) => {
  const service = provider(t)
  const context = session()
  const { project, selection, theoryAids } = context
  assert.equal(theoryAids.selected.inScale, false)
  // Exercise the former 2,100-character truncation boundary.
  theoryAids.progression = Array(800).fill('Fm')
  const ask = (prompt) => askAI('.', { mode: 'file', path: import.meta.filename }, { context, prompt })
  for (const prompt of ['Is this outside the key?', 'What is the selected note?']) {
    assert.equal(await ask(prompt), service.text)
    assert.deepEqual(data(service.body), { project, selection, theoryAids })
    assert.match(service.body.messages[0].content, /chromatic notes can be intentional/i)
    assert.match(service.body.messages[0].content, /outside the key/)
    assert.equal(service.body.response_format, undefined)
  }
  assert.equal(await ask('How should I pan the instruments?'), service.text)
  assert.deepEqual(data(service.body).tracks, context.tracks)
  assert.equal(data(service.body).theoryAids, undefined)
  assert.equal(service.body.response_format, undefined)
  theoryAids.nextChords.pop()
  assert.equal(await ask(next), service.text)
  assert.equal(service.body.response_format, undefined)
})

test('Server and harness keep normal Ask responses and the full context for theory questions', async (t) => {
  const service = provider(t)
  const context = session()
  for (const mode of ['server', 'harness']) {
    const settings = { mode, port: 12345, model: 'local' }
    assert.equal(await askAI('.', settings, { context, prompt: next }), service.text)
    assert.deepEqual(mode === 'server' ? data(service.body) : service.body.context, context)
    assert.equal(service.body.response_format, undefined)
  }
})

test('Edit exposes aid controls alongside existing theory operations without applying the Ask schema', async (t) => {
  const service = provider(t)
  const context = session()
  const tools = { theory: 'Open theory tools.' }
  for (const op of ['aids', 'nextOutside', 'chordIdeas']) {
    const action = { action: 'theory', op }
    service.text = JSON.stringify(action)
    const input = { context, prompt: 'Show music theory aids', edit: true, tools }
    assert.deepEqual(await askAI('.', bundled, input), action)
    const { name, schema } = service.body.response_format.json_schema
    assert.equal(name, 'edit')
    assert.deepEqual(schema.properties.op.enum, [
      'preview',
      'scale',
      'melody',
      'insert',
      'aids',
      'nextOutside',
      'chordIdeas',
    ])
  }
})
