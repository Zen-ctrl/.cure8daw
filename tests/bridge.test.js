import test from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { createBridge } from '../src/bridge.js'

const command = { revision: 7, commands: [{ action: 'tempo', value: 112 }] }
const modern = '2026-07-28'

async function harness(t, route) {
  const calls = []
  const bridge = createBridge(async (method, params) => {
    calls.push({ method, params })
    if (route) return route(method, params)
    return { revision: 7, method, params }
  })
  assert.deepEqual(bridge.info(), { enabled: false, token: '', port: 0 })
  const config = await bridge.start()
  t.after(() => bridge.stop())
  const auth = 'Bearer ' + config.token
  const authority = '127.0.0.1:' + config.port
  const send = (path, body, headers = {}, verb = body === undefined ? 'GET' : 'POST') =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port: config.port,
          path,
          method: verb,
          agent: false,
          headers: {
            authorization: auth,
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            ...headers,
          },
        },
        (res) => {
          let raw = ''
          res
            .setEncoding('utf8')
            .on('data', (chunk) => (raw += chunk))
            .on('end', () => {
              try {
                resolve({
                  status: res.statusCode,
                  headers: res.headers,
                  body: raw ? JSON.parse(raw) : undefined,
                })
              } catch (err) {
                reject(err)
              }
            })
        },
      )
      req.on('error', reject)
      req.setTimeout(3000, () => req.destroy(new Error('No response')))
      if (body !== undefined) req.write(typeof body === 'string' ? body : JSON.stringify(body))
      req.end()
    })
  let id = 0
  const rpc = async (method, params = {}, headers = {}) => {
    const message = { jsonrpc: '2.0', id: ++id, method, params }
    const response = await send('/mcp', message, headers)
    assert.equal(response.body.id, message.id)
    assert.equal(response.body.jsonrpc, '2.0')
    return response
  }
  return { bridge, send, rpc, calls, authority, config }
}

test('bridge binds on request, stops accepting traffic and rotates bearer tokens', async (t) => {
  const { bridge, send, config } = await harness(t)
  assert.deepEqual(config, bridge.info())
  assert.match(config.token, /^[\w-]{43}$/)
  assert.equal((await send('/v1/state')).status, 200)
  const fresh = await bridge.start(config.port)
  assert.notEqual(fresh.token, config.token)
  assert.equal((await send('/v1/state')).status, 401)
  assert.equal((await send('/v1/state', undefined, { authorization: 'Bearer ' + fresh.token })).status, 200)
  await bridge.stop()
  await bridge.stop()
  assert.equal(bridge.info().enabled, false)
  assert.equal(bridge.info().token, '')
  await assert.rejects(send('/v1/state'), /ECONNREFUSED/)
})

test('invalid and occupied ports cannot expose a new listener', async (t) => {
  const { config } = await harness(t)
  const second = createBridge(() => null)
  t.after(() => second.stop())
  await assert.rejects(second.start(-1), /Invalid/)
  await assert.rejects(second.start(65536), /Invalid/)
  await assert.rejects(second.start(config.port), /EADDRINUSE/)
  assert.equal(second.info().enabled, false)
  assert.equal((await second.start()).enabled, true)
})

test('bridge rejects wrong hosts, cross-origin calls, duplicate headers and missing tokens before dispatch', async (t) => {
  const { send, calls, authority, config } = await harness(t)
  for (const headers of [
    { host: 'cure8.invalid' },
    { origin: 'null' },
    { origin: 'https://unrelated.invalid' },
    { origin: 'http://127.0.0.1:1' },
    { origin: ['http://' + authority, 'https://unrelated.invalid'] },
  ])
    assert.equal((await send('/v1/execute', command, headers)).status, 403)
  for (const authorization of [
    '',
    'Bearer bad',
    'Bearer ' + '0'.repeat(43),
    ['Bearer ' + config.token, 'Bearer bad'],
  ]) {
    const r = await send('/v1/state', undefined, { authorization })
    assert.equal(r.status, 401)
    assert.match(r.headers['www-authenticate'], /Bearer/)
    assert.equal(r.headers['access-control-allow-origin'], undefined)
    assert.equal(r.headers['cache-control'], 'no-store')
    assert.equal(JSON.stringify(r.body).includes(config.token), false)
  }
  assert.equal(calls.length, 0)
  assert.equal((await send('/v1/state', undefined, { origin: 'http://' + authority })).status, 200)
})

test('manual requests accept a topic alone and never forward invalid combinations', async t=>{
  const {send,calls}=await harness(t)
  assert.equal((await send('/v1/state?manual=select%20all')).status,200)
  for (const q of ['manual=', 'manual=+', 'manual=q&manual=q','manual=q&track=1','manual='+'x'.repeat(161)])
    assert.equal((await send('/v1/state?'+q)).status,400)
  assert.deepEqual(calls,[{method:'state',params:{manual:'select all'}}])
})

test('REST routes pass bounded numeric pages and command batches to the editor', async (t) => {
  const { send, calls } = await harness(t)
  assert.equal((await send('/v1/state?track=2&clip=3&offset=0&limit=512')).status, 200)
  assert.equal((await send('/v1/tools')).body.method, 'tools')
  assert.equal((await send('/v1/execute', command)).status, 200)
  assert.deepEqual(calls, [
    { method: 'state', params: { track: 2, clip: 3, offset: 0, limit: 512 } },
    { method: 'tools', params: {} },
    { method: 'execute', params: command },
  ])
  for (const query of [
    '?track=1&track=2',
    '?clip=0',
    '?offset=-1',
    '?limit=513',
    '?limit=2e2',
    '?limit=0',
    '?x=2',
  ])
    assert.equal((await send('/v1/state' + query)).status, 400)
  assert.equal((await send('/v1/tools?track=1')).status, 400)
  assert.equal((await send('/v1/file')).status, 404)
  assert.equal((await send('/v1/execute')).status, 405)
  assert.equal((await send('/v1/state', {})).status, 405)
  assert.equal(calls.length, 3)
})

test('bridge rejects malformed, oversized and unbounded inputs', async (t) => {
  const { send, calls } = await harness(t)
  for (const payload of [
    '{bad',
    [],
    null,
    {},
    { commands: [] },
    { commands: [null] },
    { commands: ['tempo'] },
    { commands: [{ action: 1 }] },
    { commands: Array(65).fill({ action: 'stop' }) },
    { ...command, revision: -1 },
    { ...command, extra: true },
    '{"commands":[{"action":"volume","value":1e999}]}',
    '{"commands":[{"action":"tempo","__proto__":{"mutate":true}}]}',
    '['.repeat(30) + '0' + ']'.repeat(30),
  ])
    assert.equal((await send('/v1/execute', payload)).status, 400)
  assert.equal((await send('/v1/execute', command, { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await send('/v1/execute', command, { 'content-encoding': 'gzip' })).status, 415)
  assert.equal((await send('/v1/execute', { ...command, x: 'x'.repeat(270000) })).status, 413)
  assert.equal(calls.length, 0)
})

test('MCP negotiates handshake clients and exposes only three mapped tools', async (t) => {
  const { send, rpc, calls } = await harness(t)
  for (const protocolVersion of ['2025-03-26', '2025-06-18', '2025-11-25']) {
    const init = await rpc('initialize', {
      protocolVersion,
      capabilities: {},
      clientInfo: { name: 'Test', version: '1' },
    })
    assert.equal(init.body.result.protocolVersion, protocolVersion)
    assert.deepEqual(init.body.result.capabilities, { tools: {} })
  }
  const notice = await send('/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' })
  assert.equal(notice.status, 202)
  assert.equal(notice.body, undefined)
  assert.equal((await send('/mcp')).status, 405)
  const tools = (await rpc('tools/list')).body.result.tools
  assert.deepEqual(
    tools.map((x) => x.name),
    ['cure8_state', 'cure8_tools', 'cure8_execute'],
  )
  assert.deepEqual(
    tools.map((x) => x.annotations.readOnlyHint),
    [true, true, false],
  )
  for (const [name, args] of [
    ['cure8_tools', {}],
    ['cure8_state', { track: 1 }],
    ['cure8_execute', command],
  ]) {
    const { result } = (await rpc('tools/call', { name, arguments: args })).body
    assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
    assert.deepEqual(calls.at(-1), { method: name.slice(6), params: args })
  }
  assert.equal((await rpc('tools/call', { name: 'unknown' })).body.error.code, -32602)
  assert.equal((await rpc('forbidden')).body.error.code, -32601)
  assert.equal(
    (await rpc('tools/call', { name: 'cure8_execute', arguments: { commands: [] } })).body.result.isError,
    true,
  )
  assert.equal((await send('/mcp', '{bad')).body.error.code, -32700)
  assert.equal(
    (
      await send('/mcp', {
        jsonrpc: '2.0',
        method: 'tools/call',
        params: { name: 'cure8_execute', arguments: command },
      })
    ).status,
    400,
  )
  assert.equal(calls.length, 3)
})

test('MCP discovery and modern calls verify method, name and version metadata', async (t) => {
  const { rpc, calls } = await harness(t)
  const _meta = {
    'io.modelcontextprotocol/protocolVersion': modern,
    'io.modelcontextprotocol/clientInfo': { name: 'Test', version: '1' },
    'io.modelcontextprotocol/clientCapabilities': {},
  }
  const headers = { 'Mcp-Protocol-Version': modern, 'Mcp-Method': 'server/discover' }
  const discover = await rpc('server/discover', { _meta }, headers)
  assert.equal(discover.body.result.resultType, 'complete')
  assert.ok(discover.body.result.supportedVersions.includes(modern))
  const args = { name: 'cure8_execute', arguments: command, _meta }
  assert.equal((await rpc('tools/call', args, headers)).body.error.code, -32020)
  assert.equal(
    (await rpc('tools/call', args, { 'Mcp-Protocol-Version': '2080-01-01' })).body.error.code,
    -32022,
  )
  headers['Mcp-Method'] = 'tools/call'
  headers['Mcp-Name'] = 'cure8_state'
  assert.equal((await rpc('tools/call', args, headers)).body.error.code, -32020)
  assert.equal(calls.length, 0)
  headers['Mcp-Name'] = args.name
  assert.equal((await rpc('tools/call', args, headers)).body.result.resultType, 'complete')
  assert.equal(calls.length, 1)
})

test('errors reach REST and MCP clients, simultaneous writes do not overlap', async (t) => {
  const hold = Promise.withResolvers()
  const started = Promise.withResolvers()
  const { send, rpc, calls } = await harness(t, async (method, args) => {
    if (method !== 'execute') return { revision: 7 }
    if (args.revision !== 7) throw new Error('Stale revision.')
    started.resolve()
    await hold.promise
    return { revision: 8, status: 'applied' }
  })
  const stale = { ...command, revision: 1 }
  const error = await send('/v1/execute', stale)
  assert.equal(error.status, 422)
  assert.equal(error.body.error, 'Stale revision.')
  const rpcError = await rpc('tools/call', { name: 'cure8_execute', arguments: stale })
  assert.equal(rpcError.body.result.isError, true)
  const first = send('/v1/execute', command)
  await started.promise
  try {
    assert.equal((await send('/v1/execute', command)).status, 429)
    assert.equal((await send('/v1/state')).body.revision, 7)
    assert.equal(calls.length, 4)
  } finally {
    hold.resolve()
  }
  assert.equal((await first).body.status, 'applied')
})
