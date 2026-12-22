import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makePhrase, sliceFor, applyPhraseEdits, refinePhrase } from '../src/phrase-model.js'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { askAI, makeRequest } from '../src/assistant.js'

const opts = { mode: 'mixed', bpm: 120, root: 48, count: 3, key: { root: 0, scale: 'Major' } }
const note = (pitch, start, duration = 0.375, velocity = 0.78) => ({ pitch, start, duration, velocity })
const melody = [note(60, 0), note(61, 0.52), note(60, 1), note(67, 1.48)]
const drums = [note(42, 0.1), note(36, 0.3), note(38, 0.59), note(36, 1.4)]
const make = () => makePhrase({ melody }, opts)
const answer = (obj) => ({ ask: async () => JSON.stringify(obj) })
const request = (prompt, service, signal) => refinePhrase(make(), opts, prompt, service, signal)

test('as sung preserves microtiming, chromatic pitches and dynamics and maps identical live cuts', () => {
  const original = structuredClone({ melody, drums })
  const phrase = makePhrase({ melody, drums }, opts)
  const events = phrase.events
  assert.deepEqual(
    events.map((n) => n.start),
    [0, 0.1, 0.3, 0.52, 0.59, 1, 1.4, 1.48],
  )
  assert.deepEqual(
    events.map((n) => n.slice),
    [0, 2, 0, 1, 1, 0, 0, 2],
  )
  const played = new Map()
  assert.deepEqual(
    events.map((n) => sliceFor(n, opts.count, played)),
    events.map((n) => n.slice),
  )
  assert.deepEqual(
    events.filter((n) => !n.unpitched).map(({ slice, reverse, unpitched, ...n }) => n),
    melody,
  )
  assert.equal(phrase.bass.length + phrase.drums.length, 0)
  assert.deepEqual({ melody, drums }, original)
})

test('optional grid, voice isolation and beatbox setup leave source notes untouched', () => {
  const snap = makePhrase({ melody, drums }, { ...opts, mode: 'melody', grid: 0.25, count: 1 })
  assert.deepEqual(
    snap.events.map((n) => n.start),
    [0, 0.5, 1, 1.5],
  )
  assert.ok(snap.events.every((n) => !n.unpitched && n.slice === 0))
  const hits = makePhrase({ melody, drums }, { ...opts, mode: 'beatbox', arrange: true })
  assert.deepEqual(hits.drums, drums)
  assert.ok(hits.events.every((n) => n.unpitched))
  assert.deepEqual(
    hits.bass.map((n) => n.start),
    [0.3, 1.4],
  )
  assert.throws(() => makePhrase({ drums }, { ...opts, mode: 'melody' }), /No melody/)
  assert.throws(() => makePhrase({ melody }, { ...opts, mode: 'beatbox' }), /No beats/)
})

test('backing follows the sung phrase, in key, without replacing original pitches', () => {
  const a = makePhrase({ melody }, { ...opts, arrange: true })
  assert.deepEqual(a.events, make().events)
  assert.deepEqual(
    a.drums.map((n) => n.pitch),
    [36, 42, 38, 42],
  )
  assert.ok(a.bass.length && a.bass.every((n) => [0, 2, 4, 5, 7, 9, 11].includes(n.pitch % 12)))
  const clear = applyPhraseEdits(a, opts, [{ op: 'backing', style: 'none' }])
  assert.deepEqual(clear, make())
  for (const bpm of [20, 90, 200, 480, 999]) {
    const full = makePhrase({ melody: [note(52, 0, bpm / 2)] }, { ...opts, bpm, arrange: true })
    assert.ok(full.drums.length > 0 && full.drums.length <= 1024)
    assert.ok([...full.bass, ...full.drums].every((n) => n.start + n.duration <= bpm / 2))
  }
})

test('agents can edit individual notes, generate a reply, move onsets and set backing', () => {
  const phrase = make()
  const edits = [
    { op: 'set', lane: 'events', index: 0, slice: 2, reverse: true, start: 0.12, velocity: 0.8 },
    { op: 'remove', lane: 'events', index: 2 },
    { op: 'add', lane: 'events', ...note(72, 2) },
    { op: 'backing', style: 'syncopated' },
    { op: 'add', lane: 'drums', ...note(38, 0.8) },
    { op: 'repeat', transpose: 7 },
  ]
  const result = applyPhraseEdits(phrase, opts, edits)
  assert.deepEqual(
    result.events.map((n) => n.pitch),
    [60, 61, 67, 72, 67, 68, 74, 79],
  )
  assert.deepEqual(result.events[0], {
    ...note(60, 0.12, 0.375, 0.8),
    slice: 2,
    reverse: true,
    unpitched: false,
  })
  assert.deepEqual(
    result.drums.slice(0, result.drums.length / 2).map((n) => n.pitch),
    result.drums.slice(result.drums.length / 2).map((n) => n.pitch),
  )
  assert.deepEqual(phrase, make())
})

test('invalid proposals fail as a unit and never trigger tools or mutate the draft', () => {
  const phrase = make()
  const set = { op: 'set', lane: 'events', index: 0, reverse: true }
  const invalid = [
    { op: 'launch', tool: 'microphone' },
    { op: 'repeat', transpose: 50 },
    { op: 'repeat', transpose: null },
    { op: 'play', change: 'reverse', target: 'unknown' },
    { op: 'backing', style: 'auto' },
    { op: 'add', lane: 'events', ...note(68, 60) },
    { op: 'add', lane: 'bass', ...note(30, 0), slice: 1 },
    { op: 'remove', lane: 'events', index: 5 },
    { op: 'remove', lane: 'events', index: 0, value: 1 },
    ...[
      { index: -1 },
      { lane: '__proto__' },
      { lane: 'constructor' },
      { path: 'remove' },
      { velocity: 1.01 },
      { velocity: null },
      { pitch: 12.5 },
      { pitch: 128 },
      { pitch: -1 },
      { slice: 3 },
      { slice: -1 },
      { slice: 0.1 },
      { reverse: 'true' },
      { duration: 0 },
      { duration: NaN },
      { duration: Infinity },
      { start: -0.2 },
      { unpitched: 1 },
    ].map((bad) => ({ ...set, ...bad })),
    JSON.parse('{"op":"set","lane":"events","index":0,"__proto__":{},"reverse":true}'),
  ]
  for (const edit of invalid) {
    assert.throws(() => applyPhraseEdits(phrase, opts, [set, edit]))
    assert.deepEqual(phrase, make())
  }
  assert.throws(() => applyPhraseEdits(phrase, opts, []), /1 to 64/)
  assert.throws(() => applyPhraseEdits(phrase, opts, Array(65).fill(set)), /1 to 64/)
  assert.throws(
    () => applyPhraseEdits(phrase, opts, Array(16).fill({ op: 'add', lane: 'events', ...note(68, 0) })),
    /16 simultaneous/,
  )
  assert.throws(() => applyPhraseEdits(phrase, opts, Array(32).fill({ op: 'repeat' })), /1,024|30 seconds/)
  assert.throws(() => makePhrase({ melody: [note(60, 59.9, 0.3)] }, opts), /30 seconds/)
  assert.throws(() => makePhrase({ melody: Array(1025).fill(note(60, 0)) }, opts), /1,024/)
  assert.throws(() => makePhrase({ melody }, { ...opts, count: 0 }), /settings/)
})
test('small Qwen edits are bounded by the available sampler gestures and preserve unrelated lanes', async () => {
  const reverse = { change: 'reverse', target: 'last', backing: 'keep', play: 'once' }
  const proposed = await request('Reverse the last cut.', {
    ask: async (payload) => {
      const { body } = makeRequest({ mode: 'bundled' }, payload)
      const schema = body.response_format.json_schema.schema
      assert.equal(schema.additionalProperties, false)
      assert.deepEqual(schema.properties.play.enum, ['once'])
      assert.deepEqual(schema.properties.backing.enum, ['keep'])
      assert.ok(schema.properties.change.enum.includes('reverse'))
      return JSON.stringify(reverse)
    },
  })
  assert.deepEqual(
    proposed.events.map((n) => n.reverse),
    [false, false, false, true],
  )
  const tightened = await request(
    'Tighten the notes.',
    answer({ ...reverse, change: 'tighten', target: 'all' }),
  )
  assert.equal(tightened.events[1].start, 0.51)
  await assert.rejects(request('Try something', answer({ ...reverse, change: 'keep' })), /No change/)
  await assert.rejects(request('Try something', answer({ ...reverse, action: 'save' })))
})

test('tuning asks only for nearby pitches on out-of-key vocal notes and leaves the rest intact', async () => {
  const original = make()
  const result = await request('Retune the melody.', {
    ask: async (payload) => {
      const { body } = makeRequest({ mode: 'file' }, payload)
      const schema = body.response_format.json_schema.schema
      assert.deepEqual(schema.required, ['note1'])
      assert.deepEqual(schema.properties.note1, { type: 'integer', enum: [60, 62] })
      return '{"note1":62}'
    },
  })
  original.events[1].pitch = 62
  assert.deepEqual(result, original)
  await assert.rejects(request('Retune it.', answer({ note1: 74 })))
  await assert.rejects(request('Retune it.', answer({ note1: 62, note0: 65 })))
  await assert.rejects(request('More bass.', answer({ note1: 62 })))
})

test('HTTP model and harness receive short, numeric MIDI excerpts and only user-supplied directions', async () => {
  const line = Array.from({ length: 80 }, (_, i) => ({ ...note(60 + (i % 12), i / 2), file: 'Private.wav' }))
  const phrase = makePhrase({ melody: line }, opts)
  phrase.events[0].name = 'Private song'
  phrase.events[0].data = 'Private audio'
  const changed = await refinePhrase(phrase, { ...opts, path: 'Private.ckpt' }, 'Flip the first.', {
    ask: async (payload, signal) => {
      assert.equal(signal.aborted, false)
      assert.equal(payload.edit, false)
      assert.equal(payload.prompt, 'Flip the first.')
      assert.deepEqual(payload.tools, {})
      assert.deepEqual(Object.keys(payload.context), ['voiceSampler'])
      const excerpt = payload.context.voiceSampler.events
      assert.equal(excerpt.total, 80)
      assert.equal(excerpt.rows.length, 24)
      assert.equal(excerpt.rows.at(-1)[0], 79)
      assert.doesNotMatch(JSON.stringify(payload), /Private|\.wav|\.ckpt/)
      const model = makeRequest({ mode: 'server', model: 'custom' }, payload).body
      assert.equal(model.response_format.type, 'json_object')
      assert.match(model.messages[0].content, /edits/)
      const harness = makeRequest({ mode: 'harness' }, payload).body
      assert.equal(harness.mode, 'ask')
      assert.deepEqual(harness.context, payload.context)
      return JSON.stringify({ edits: [{ op: 'set', lane: 'events', index: 0, reverse: true }] })
    },
  })
  assert.equal(changed.events[0].reverse, true)
  assert.equal(phrase.events[0].reverse, false)
  assert.doesNotMatch(JSON.stringify(changed), /Private/)
})

test('the assistant round-trips sampler proposals over both local HTTP formats', async (t) => {
  const seen = []
  const http = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    seen.push([req.url, JSON.parse(Buffer.concat(chunks).toString())])
    const content = JSON.stringify({ edits: [{ op: 'set', lane: 'events', index: 0, pitch: 62 }] })
    const reply = req.url === '/v1/assist' ? { answer: content } : { choices: [{ message: { content } }] }
    res.end(JSON.stringify(reply))
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  t.after(() => {
    http.close()
    http.closeAllConnections()
  })
  for (const mode of ['harness', 'server']) {
    const settings = { mode, model: 'sampler-test', port: http.address().port }
    const draft = await request('Raise the first note to D.', {
      ask: (payload) => askAI('', settings, payload),
    })
    assert.equal(draft.events[0].pitch, 62)
    assert.deepEqual(draft.events.slice(1), make().events.slice(1))
  }
  assert.equal(seen[0][0], '/v1/assist')
  assert.equal(seen[0][1].context.voiceSampler.events.total, 4)
  assert.equal(seen[1][0], '/v1/chat/completions')
  assert.ok(seen[1][1].messages.at(-1).content.includes('Raise the first'))
})

test('malformed, oversize and canceled model replies never become proposals', async () => {
  for (const output of [
    '',
    'invalid',
    '[1]',
    '{"edits":[]}',
    '{"edits":[],"shell":"run"}',
    'x'.repeat(12001),
  ])
    await assert.rejects(request('Refine please', { ask: async () => output }))
  const blocked = { ask: () => assert.fail('must not ask') }
  await assert.rejects(request(' ', blocked), /500/)
  await assert.rejects(request('x'.repeat(501), blocked), /500/)
  const controller = new AbortController()
  await assert.rejects(
    request(
      'Reverse.',
      {
        ask: async (_, signal) => {
          assert.equal(signal, controller.signal)
          controller.abort()
          return '{"edits":[{"op":"set","lane":"events","index":0,"reverse":true}]}'
        },
      },
      controller.signal,
    ),
    { name: 'AbortError' },
  )
  await assert.rejects(request('Reverse.', blocked, controller.signal), { name: 'AbortError' })
})
