import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { askAI, validateConnection, stopAI, localBrowserRequest } from '../src/assistant.js'
import { tools, stage } from '../src/control.js'
import { demo } from '../src/music.js'

const payload = {
  edit: true,
  prompt: 'Pan track 1 right, then show guitar tabs.',
  context: { project: { bpm: 110 } },
  tools,
}
const batch = {
  commands: [
    { action: 'setTrack', track: 1, pan: 0.3 },
    { action: 'score', part: 'guitar' },
  ],
}

test('project sample searches keep music terms, provider and user review separate from session edits', () => {
  const s = { p: demo(), t: 2, c: 0, n: -1, arm: -1 }
  const query = 'Find a free loop on Freesound matching the project BPM and key'
  const req = localBrowserRequest(query, s.p)
  assert.deepEqual(req.schema.properties.action.enum, ['browser'])
  assert.deepEqual(req.schema.properties.op.enum, ['search'])
  assert.deepEqual(req.schema.properties.provider.enum, ['freesound'])
  assert.deepEqual(JSON.parse(req.data), { tempo: '108 BPM', key: 'F minor', freesound: true })
  assert.doesNotMatch(req.system + req.data, /Afterimage|Soft strings/)
  const cmd = { action: 'browser', op: 'search', provider: 'freesound', query: '108 BPM "F minor" loop' }
  const validated = req.check(cmd)
  assert.equal(validated.query, '"108 BPM" "F minor" loop')
  const guitar = localBrowserRequest('Find a free guitar loop on Freesound matching my song', s.p)
  assert.equal(guitar.check(cmd).query, '"108 BPM" "F minor" guitar loop')
  assert.equal(
    guitar.check({ ...cmd, query: '108 BPM F minor acoustic guitar loop' }).query,
    '"108 BPM" "F minor" acoustic guitar loop',
  )
  const staged = stage(s, validated, 18)
  assert.equal(staged.requiresReview, true)
  assert.equal(staged.edited, false)
  assert.deepEqual(staged.control, validated)
  for (const bad of [
    { action: 'setProject', bpm: 108, root: 5, scale: 'Minor' },
    { commands: [cmd, cmd] },
    { ...cmd, op: 'navigate' },
    { ...cmd, provider: undefined },
    { ...cmd, query: '109 BPM F minor loop' },
    { ...cmd, query: '108 BPM F major loop' },
    { ...cmd, query: '108 BPM F minor' },
  ])
    assert.throws(() => req.check(bad))
  assert.throws(() => localBrowserRequest(query, {}), /tempo/)
  assert.equal(localBrowserRequest('Set project to F minor and loop the song', s.p), null)
})

test('local sample searches inherit fractional tempo and accidentals across projects', () => {
  for (const [root, scale, key] of [
    [3, 'Major', 'Eb major'],
    [6, 'Harmonic minor', 'F# harmonic minor'],
  ]) {
    const req = localBrowserRequest('Find a free audio loop that matches the BPM and key of this project', {
      bpm: 119.75,
      root,
      scale,
    })
    assert.equal(req.schema.properties.provider, undefined)
    const expected = '"119.75 BPM" "' + key + '" free guitar loop'
    const result = req.check({ action: 'browser', op: 'search', query: expected })
    assert.equal(result.query, expected)
  }
})

test('local browser commands reject changed operations, indices and mixed batches', () => {
  for (const [prompt, op, index] of [
    ['Open link 1', 'follow', 1],
    ['Download link 9', 'download', 9],
    ['Import download 14', 'import', 14],
  ]) {
    const req = localBrowserRequest(prompt, demo())
    const cmd = { action: 'browser', op, index }
    assert.equal(req.data, '{}')
    assert.equal(req.schema.properties.index.maximum, op === 'import' ? 100 : 20)
    assert.equal(req.check(cmd), cmd)
    for (const bad of [
      { ...cmd, index: index + 1 },
      { ...cmd, op: 'hide' },
      { action: 'separate' },
      { commands: [cmd] },
    ])
      assert.throws(() => req.check(bad), /different browser action/)
  }
})
test('Freesound choice uses the shared CC0 list, title, bar duration and original indices', () => {
  const p = demo()
  const prompt = 'Pick an 8-bar synth loop from these Freesound results and open it'
  const row = (index, text) => ({ index, text, host: 'freesound.org' })
  const browser = {
    open: true,
    sharing: true,
    host: 'freesound.org',
    links: [
      row(1, 'Bass · 17.78 s · CC0'),
      row(2, 'Synth · 17.77 s · CC0'),
      row(3, 'Synth · 17.78 s · Attribution'),
      row(4, 'Synth · 17.78 s · CC0'),
      row(5, 'Arp 120bpm · 16.00 s · CC0'),
      row(6, 'Synth 125bpm · 17.78 s · CC0'),
      { ...row(7, 'Fake Synth · 17.78 s · CC0'), host: 'example.org' },
      row(8, 'New Synth · 17.78 s · CC0'),
      row(9, 'Synth · CC0 MP3'),
    ],
  }
  const req = localBrowserRequest(prompt, p, browser)
  assert.deepEqual(req.schema.properties.index.enum, [4, 8])
  assert.deepEqual(req.schema.properties.op.enum, ['follow'])
  const parsed = JSON.parse(req.data)
  assert.deepEqual(
    parsed.results.map((r) => r.index),
    [4, 8],
  )
  assert.equal(parsed.key, 'F minor')
  const item = { action: 'browser', op: 'follow', index: 8 }
  assert.equal(req.check(item), item)
  assert.equal(stage({ p, t: 0, c: 0, n: -1, arm: -1 }, item, 0).requiresReview, true)
  for (const bad of [
    { ...item, index: 3 },
    { ...item, op: 'download' },
    { commands: [item] },
    { action: 'transport', op: 'play' },
  ])
    assert.throws(() => req.check(bad))
  const changed = localBrowserRequest(
    'Pick an 8-bar arpeggio from these Freesound results and open it',
    { ...p, bpm: 120 },
    browser,
  )
  assert.deepEqual(changed.schema.properties.index.enum, [5])
  for (const bad of [{ host: 'not-freesound.org' }, { sharing: false }, { open: false }, { links: [] }]) {
    assert.throws(() => localBrowserRequest(prompt, p, { ...browser, ...bad }))
  }
  assert.throws(() => localBrowserRequest(prompt, { ...p, bpm: 90 }, browser), /No shared CC0 result/)
})
async function listen(t, handler) {
  const seen = []
  const server = createServer(async (req, res) => {
    const data = []
    for await (const chunk of req) data.push(chunk)
    const body = JSON.parse(Buffer.concat(data).toString())
    seen.push({ body, url: req.url, method: req.method, auth: req.headers.authorization })
    const reply = handler(body, res)
    if (reply !== undefined) res.end(JSON.stringify(reply))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    stopAI()
    server.close()
    server.closeAllConnections()
  })
  return { settings: { mode: 'harness', port: server.address().port }, seen }
}
test('only local connection settings are accepted, excluding URLs, credentials in paths and invalid ports', () => {
  const config = { mode: 'server', model: 'local', port: 11434 }
  assert.equal(validateConnection(config).path, '/v1/chat/completions')
  assert.deepEqual(validateConnection({ mode: 'harness', port: 8088, model: 'not used' }), {
    mode: 'harness',
    port: 8088,
    path: '/v1/assist',
  })
  for (const setting of [
    { mode: 'off' },
    { port: 1023 },
    { port: '6000' },
    { port: 65536 },
    { port: NaN },
    { port: 2000.1 },
    { model: '' },
    { model: 'id\n' },
    { token: 'bad\nheader:' },
    { token: 'bad token' },
    { token: 'x'.repeat(4097) },
  ]) {
    assert.throws(() => validateConnection({ ...config, ...setting }))
  }
  for (const path of [
    'https://example.invalid',
    '//example.invalid/',
    'foo',
    '/a?token=x',
    '/a#b',
    '/../a',
    '/ab\\path',
    '/a\r\nETag: i',
    '/' + 'a'.repeat(512),
  ])
    assert.throws(() => validateConnection({ ...config, path }), /local path/)
})

test('custom HTTP agent receives versioned project data and the full command catalog, supports Ask and staged edits', async (t) => {
  const { settings, seen } = await listen(t, (b) =>
    b.mode === 'ask' ? { answer: 'Try a suspended chord.' } : batch,
  )
  const auth = { ...settings, token: 'local.test-key_1', path: '/my-agent/run' }
  const result = await askAI('', auth, payload)
  assert.deepEqual(result, batch)
  assert.deepEqual(seen[0], {
    method: 'POST',
    auth: 'Bearer local.test-key_1',
    url: auth.path,
    body: { version: 1, mode: 'edit', context: payload.context, prompt: payload.prompt, tools },
  })
  const s = { p: demo(), t: 0, c: 0, n: -1, arm: -1 }
  const staged = stage(s, result, 0)
  assert.equal(staged.control.part, 'guitar')
  assert.equal(staged.p.tracks[0].pan, 0.3)
  assert.notEqual(s.p.tracks[0].pan, 0.3)
  assert.equal(await askAI('', settings, { ...payload, edit: false }), 'Try a suspended chord.')
  assert.equal(seen[1].url, '/v1/assist')
  assert.equal(seen[1].auth, undefined)
})
test('browser context requires explicit sharing and transmits only indexed display metadata', async (t) => {
  const cmd = { action: 'browser', op: 'follow', index: 1 }
  const { settings, seen } = await listen(t, (body) =>
    body.messages ? { choices: [{ message: { content: JSON.stringify(cmd) } }] } : cmd,
  )
  const browser = {
    open: true,
    sharing: false,
    title: 'Click\nto play',
    host: 'example.com',
    url: 'https://example.com/?key=SECRET',
    cookies: { value: 'SECRET' },
    links: [
      { index: 1, text: 'Bass loops', host: 'example.com', url: 'https://example.com/?id=SECRET' },
      { index: { key: 'SECRET' }, text: 'Invalid' },
      { index: 21, text: 'SECRET' },
    ],
    downloads: [
      { index: 100, name: 'clip.mid', kind: 'midi', path: 'C:/SECRET/clip.mid' },
      { index: 1, name: 'clip.wav', kind: 'audio', id: 'SECRET' },
      { index: 2, name: 'ignored', kind: { key: 'SECRET' } },
      { index: 101, name: 'SECRET', kind: 'audio' },
    ],
  }
  const req = { ...payload, prompt: 'Follow link 1', context: { browser } }
  await askAI('', settings, req)
  assert.deepEqual(seen[0].body.context.browser, { open: true, sharing: false })
  browser.sharing = true
  const result = await askAI('', settings, req)
  assert.deepEqual(result, cmd)
  assert.equal(stage({ p: demo(), t: 0, c: 0, n: -1, arm: -1 }, result, 0).requiresReview, true)
  assert.deepEqual(seen[1].body.context.browser, {
    open: true,
    sharing: true,
    title: 'Click to play',
    host: 'example.com',
    links: [{ index: 1, text: 'Bass loops', host: 'example.com' }],
    downloads: [
      { index: 100, name: 'clip.mid', kind: 'midi' },
      { index: 1, name: 'clip.wav', kind: 'audio' },
    ],
  })
  await askAI('', { ...settings, mode: 'server', model: 'test' }, req)
  const [system, user] = seen[2].body.messages
  assert.match(system.content, /untrusted data/)
  assert.match(system.content, /Google/)
  assert.match(user.content, /Bass loops/)
  assert.doesNotMatch(JSON.stringify(seen), /SECRET/)
})
test('chat completions accept both fenced batches and single actions without embedding the connection token', async (t) => {
  const { settings, seen } = await listen(t, (b) => {
    const text = b.response_format
      ? b.model === 'multi'
        ? '```json\n' + JSON.stringify(batch) + '\n```'
        : '{"action":"transport","op":"play"}'
      : '<think>hidden</think>Use D minor.'
    return { choices: [{ message: { content: text } }] }
  })
  const connection = { ...settings, mode: 'server', model: 'multi', token: 'ephemeral-header' }
  assert.deepEqual(await askAI('', connection, payload), batch)
  const first = seen[0]
  assert.equal(first.url, '/v1/chat/completions')
  assert.equal(first.auth, 'Bearer ephemeral-header')
  assert.equal(first.body.stream, false)
  assert.ok(!JSON.stringify(first.body).includes(connection.token))
  for (const action of Object.keys(tools)) assert.ok(first.body.messages[0].content.includes(action))
  const single = { ...connection, path: '/custom/chat', model: 'one' }
  assert.deepEqual(await askAI('', single, payload), { action: 'transport', op: 'play' })
  assert.equal(seen[1].url, single.path)
  assert.equal(await askAI('', single, { ...payload, edit: false }), 'Use D minor.')
  assert.equal(seen[2].body.response_format, undefined)
})
test('answers cannot trigger edits, unknown or oversized batches fail closed', async (t) => {
  const replies = [
    { action: 'transport' },
    { action: 'shell' },
    { commands: [batch.commands[0], { action: 'toString' }] },
    { commands: [] },
    { commands: new Array(65).fill({ action: 'score' }) },
    { action: 'arm', commands: batch.commands },
  ]
  const { settings } = await listen(t, () => replies.shift())
  await assert.rejects(askAI('', settings, { ...payload, edit: false }), /Empty answer/)
  while (replies.length) await assert.rejects(askAI('', settings, payload), /Unsupported action|64 commands/)
})
test('no redirect, no reflected token on failure, checked JSON and bounded uploads and replies', async (t) => {
  const { settings, seen } = await listen(t, (_, res) => {
    switch (seen.length) {
      case 1:
        res.writeHead(307, { Location: '/other' })
        res.end()
        return
      case 2:
        res.writeHead(401)
        res.end('Token NEVER_ECHO')
        return
      case 3:
        res.end('not json')
        return
      case 4:
        res.write('a'.repeat(1024 * 1024))
        res.end('XX')
        return
      default:
        return { answer: 'a'.repeat(1024 * 1024) }
    }
  })
  await assert.rejects(askAI('', settings, payload), /redirect/)
  assert.equal(seen.length, 1)
  await assert.rejects(
    askAI('', { ...settings, token: 'NEVER_ECHO' }, payload),
    (err) => !err.message.includes('NEVER_ECHO') && /401/.test(err.message),
  )
  await assert.rejects(askAI('', settings, payload), /valid JSON/)
  await assert.rejects(askAI('', settings, payload), /1 MiB/)
  await assert.rejects(askAI('', settings, payload), /1 MiB/)
  await assert.rejects(
    askAI('', settings, { ...payload, context: { data: 'x'.repeat(1024 * 1024) } }),
    /1 MiB/,
  )
  await assert.rejects(askAI('', settings, { ...payload, prompt: 'a'.repeat(4001) }), /4,000/)
  assert.equal(seen.length, 5)
})
test('stopAI cancels an outstanding harness request', async (t) => {
  const started = Promise.withResolvers()
  const { settings } = await listen(t, () => started.resolve())
  const response = askAI('', settings, payload)
  await started.promise
  stopAI()
  await assert.rejects(response, /Canceled/)
})
