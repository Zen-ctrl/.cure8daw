import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable, Writable } from 'node:stream'
import { setImmediate } from 'node:timers/promises'
import { serveStdio } from '../src/cli/stdio.js'

const packet = (id, method, params) => ({ jsonrpc: '2.0', id, method, params })
const call = (id, name, args, _meta) => packet(id, 'tools/call', { name, arguments: args, _meta })
const modern = '2026-07-28'
const meta = {
  'io.modelcontextprotocol/protocolVersion': modern,
  'io.modelcontextprotocol/clientCapabilities': {},
}
const command = {
  revision: 0,
  dryRun: false,
  commands: [{ action: 'tempo', value: 115 }, { action: 'mute' }],
}

async function exchange(mode, requests, handler = (method, params) => ({ method, params })) {
  let text = ''
  const calls = []
  const input = Readable.from(
    requests.map((r) => (typeof r === 'string' || Buffer.isBuffer(r) ? r : JSON.stringify(r) + '\n')),
  )
  const output = new Writable({
    highWaterMark: 1,
    write(chunk, encoding, done) {
      text += chunk.toString()
      queueMicrotask(done)
    },
  })
  await serveStdio(
    mode,
    async (method, params) => {
      calls.push([method, params])
      return handler(method, params)
    },
    { input, output },
  )
  assert.equal(output.writableEnded, false)
  assert.ok(!text || text.endsWith('\n'))
  return {
    calls,
    replies: text
      ? text
          .slice(0, -1)
          .split('\n')
          .map((line) => JSON.parse(line))
      : [],
  }
}

test('stdio reads fragmented UTF-8, CRLF, many requests per chunk and a final line at EOF in order', async () => {
  const messages = [
    { id: '♭', method: 'tools' },
    { id: 0, method: 'execute', params: command },
    ...Array.from({ length: 24 }, (_, i) => ({
      id: i + 1,
      method: 'state',
      params: { track: 2, clip: 3, offset: i, limit: 512 },
    })),
    { id: 'save', method: 'save', params: { revision: 1 } },
    { id: 'export', method: 'export', params: { format: 'wav', track: 1, seconds: 1.25, revision: 1 } },
  ]
  const payload = Buffer.from(messages.map((r) => JSON.stringify(r)).join('\r\n'))
  const i = payload.indexOf('♭') + 1
  let active = 0,
    peak = 0,
    revision = 0
  const { calls, replies } = await exchange(
    'stdio',
    [payload.subarray(0, i), payload.subarray(i)],
    async (method) => {
      peak = Math.max(peak, ++active)
      await setImmediate()
      if (method === 'execute') revision++
      active--
      return { revision }
    },
  )
  assert.equal(peak, 1)
  assert.deepEqual(
    calls,
    messages.map(({ method, params }) => [method, params ?? {}]),
  )
  assert.deepEqual(
    replies,
    messages.map(({ id }, index) => ({ id, ok: true, result: { revision: Number(index > 0) } })),
  )
})

test('stdio rejects malformed packets and unsafe or unsupported arguments without dispatching them', async () => {
  const { calls, replies } = await exchange('stdio', [
    '{bad\n',
    Buffer.from([255, 10]),
    '[]\nnull\n{}\n',
    { id: 5, method: 'shell' },
    { id: 6, method: 'save', params: { path: 'other.cure8' } },
    { id: 7, method: 'export', params: { format: 'mp3' } },
    { id: 8, method: 'export', params: { format: 'wav', seconds: 0 } },
    { id: 9, method: 'state', params: { track: 0 } },
    { id: 10, method: 'state', params: { limit: 513 } },
    { id: 11, method: 'execute', params: { commands: [] } },
    { id: 12, method: 'execute', params: { ...command, dryRun: 'false' } },
    { id: 13, method: 'execute', params: { commands: Array(65).fill({ action: 'mute' }) } },
    '{"id":14,"method":"execute","params":{"commands":[{"action":"mute","__proto__":{"a":1}}]}}\n',
    '{"id":15,"method":"execute","params":{"commands":[{"action":"mute","value":1e999}]}}\n',
    { id: 16, method: 'save', params: { revision: -1 } },
    { id: 17, method: 'export', params: { format: 'midi' } },
  ])
  assert.deepEqual(calls, [['export', { format: 'midi' }]])
  assert.deepEqual(
    replies.slice(0, 6).map((r) => r.error.code),
    [
      'PARSE_ERROR',
      'PARSE_ERROR',
      'INVALID_REQUEST',
      'INVALID_REQUEST',
      'INVALID_REQUEST',
      'METHOD_NOT_FOUND',
    ],
  )
  for (const [i, item] of replies.slice(6, -1).entries()) {
    assert.equal(item.id, 6 + i)
    assert.equal(item.ok, false)
    assert.equal(item.error.code, 'INVALID_PARAMS')
  }
  assert.equal(replies.at(-1).ok, true)
})

test('stdio limits lines and responses, masks filesystem failures and recovers from rejected edits', async () => {
  const { replies } = await exchange(
    'stdio',
    [
      'x'.repeat(256 * 1024),
      'x'.repeat(256 * 1024),
      'x\n{"id":1,"method":"state"}\n',
      { id: 2, method: 'save' },
      { id: 3, method: 'execute', params: command },
      { id: 4, method: 'tools' },
    ],
    (method) => {
      if (method === 'state') return { data: 'x'.repeat(4 * 1024 * 1024) }
      if (method === 'save')
        throw Object.assign(Error('Failed to open private-path'), { code: 'ENOENT', path: 'private-path' })
      if (method === 'execute') throw Object.assign(Error('Stale revision.'), { code: 'STALE_REVISION' })
      return { alive: true }
    },
  )
  assert.deepEqual(
    replies.map((r) => r.error?.code),
    ['REQUEST_TOO_LARGE', 'RESPONSE_ERROR', 'ENOENT', 'STALE_REVISION', undefined],
  )
  assert.doesNotMatch(JSON.stringify(replies), /private-path/)
  assert.deepEqual(replies.at(-1), { id: 4, ok: true, result: { alive: true } })
})

test('MCP supports legacy handshakes, ignores notifications and exposes five bounded tools', async () => {
  const { calls, replies } = await exchange('mcp', [
    packet(0, 'initialize', {
      protocolVersion: '2025-11-25',
      clientInfo: { name: 'Test', version: '1' },
      capabilities: {},
    }),
    packet(undefined, 'notifications/initialized'),
    packet(1, 'ping'),
    packet(2, 'tools/list'),
    call(3, 'cure8_tools'),
    call(4, 'cure8_state', { track: 1 }),
    call(5, 'cure8_execute', command),
    call(6, 'cure8_save', { revision: 1 }),
    call(7, 'cure8_export', { format: 'midi' }),
  ])
  assert.equal(replies[0].result.protocolVersion, '2025-11-25')
  assert.deepEqual(replies[0].result.capabilities, { tools: {} })
  assert.deepEqual(
    replies.map((r) => r.id),
    [0, 1, 2, 3, 4, 5, 6, 7],
  )
  assert.deepEqual(replies[1].result, {})
  const list = replies[2].result.tools
  assert.deepEqual(
    list.map((t) => t.name),
    ['cure8_tools', 'cure8_state', 'cure8_execute', 'cure8_save', 'cure8_export'],
  )
  assert.deepEqual(
    list.map((t) => t.annotations.readOnlyHint),
    [true, true, false, false, false],
  )
  assert.ok(list.every((t) => !t.inputSchema.additionalProperties))
  assert.deepEqual(calls, [
    ['tools', {}],
    ['state', { track: 1 }],
    ['execute', command],
    ['save', { revision: 1 }],
    ['export', { format: 'midi' }],
  ])
  for (const { result } of replies.slice(3))
    assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
})

test('MCP discovers without initialization, reports negotiated metadata and rejects incompatible versions', async () => {
  const { replies, calls } = await exchange('mcp', [
    packet(1, 'server/discover', { _meta: meta }),
    call(2, 'cure8_state', {}, meta),
    call(3, 'cure8_state', {}, { ...meta, 'io.modelcontextprotocol/protocolVersion': '9999-01-01' }),
    call(4, 'cure8_state', {}, { 'io.modelcontextprotocol/protocolVersion': modern }),
  ])
  assert.ok(replies[0].result.supportedVersions.includes(modern))
  assert.equal(replies[1].result.resultType, 'complete')
  assert.equal(replies[1].result._meta['io.modelcontextprotocol/serverInfo'].name, 'cure8daw-cli')
  assert.equal(replies[2].error.code, -32022)
  assert.ok(replies[2].error.data.supported.includes('2025-11-25'))
  assert.equal(replies[3].error.code, -32602)
  assert.deepEqual(calls, [['state', {}]])
})

test('MCP separates protocol errors from failed tool invocations and continues reading', async () => {
  const { replies, calls } = await exchange(
    'mcp',
    [
      '!\n',
      'null\n',
      packet(2, 'shell'),
      call(3, 'cure8_terminal'),
      call(4, 'cure8_export', { format: 'wav', path: 'x.wav' }),
      call(5, 'cure8_execute', command),
      call(6, 'cure8_state'),
    ],
    (method) => {
      if (method === 'execute') throw Error('Bad note.')
      return { revision: 1 }
    },
  )
  assert.deepEqual(
    replies.slice(0, 5).map((r) => r.error.code),
    [-32700, -32600, -32601, -32602, -32602],
  )
  assert.equal(replies[5].result.isError, true)
  assert.equal(replies[5].result.content[0].text, 'Bad note.')
  assert.equal(replies[6].result.structuredContent.revision, 1)
  assert.equal(calls.length, 2)
})

test('MCP suppresses cancelled work in the queue and drops late results', async () => {
  const { calls, replies } = await exchange(
    'mcp',
    [
      call(1, 'cure8_state', {}, meta),
      call(2, 'cure8_execute', command, meta),
      ...[2, 1].map((requestId) => packet(undefined, 'notifications/cancelled', { requestId })),
      call(3, 'cure8_state', {}, meta),
    ],
    async () => {
      await setImmediate()
      return { revision: 0 }
    },
  )
  assert.ok(calls.every(([method]) => method === 'state'))
  assert.deepEqual(
    replies.map((r) => r.id),
    [3],
  )
})

test('EOF waits for deferred writes and preserves the caller-owned output', async () => {
  const text = '{"id":12,"method":"state"}'.padEnd(256 * 1024) + '\r\n'
  const input = Readable.from([text.slice(0, -1), '\n'])
  const lines = []
  const output = new Writable({
    write(chunk, encoding, done) {
      setImmediate().then(() => {
        lines.push(chunk.toString())
        done()
      })
    },
  })
  await serveStdio('stdio', async () => ({ revision: 5 }), { input, output })
  assert.equal(output.writableEnded, false)
  assert.equal(lines.length, 1)
  assert.deepEqual(JSON.parse(lines[0]), { id: 12, ok: true, result: { revision: 5 } })
})
