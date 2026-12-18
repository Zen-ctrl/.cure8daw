import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { request } from 'node:http'
import { createWebConnect } from '../src/web/connect.js'
import { pair, selectedLink, sendLink } from '../extension/link.js'

const extension = 'a'.repeat(32)
const origin = 'chrome-extension://' + extension
const address = 'https://example.com/samples?q=snare'
const mac = (key, ...fields) =>
  createHmac('sha256', key)
    .update(JSON.stringify(['cure8-link-v1', ...fields]))
    .digest('hex')
const sign = (key, id, url = address) => ({
  authorization: 'Bearer ' + mac(key, 'extension', origin, id, url),
})

async function fixture(t, receive) {
  const calls = []
  const server = createWebConnect({ port: 0, receive: receive || ((url) => calls.push(url)) })
  assert.equal(server.status().active, false)
  t.after(() => server.stop())
  const { port, token } = await server.start()
  assert.deepEqual(server.status(), { active: true, port })
  function post(path, data, headers = {}, method = 'POST') {
    const body = typeof data === 'string' ? data : JSON.stringify(data)
    return new Promise((resolve, reject) => {
      const req = request(
        {
          hostname: '127.0.0.1',
          port,
          path,
          method,
          agent: false,
          headers: {
            origin,
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(body),
            ...headers,
          },
        },
        (res) => {
          let raw = ''
          res.setEncoding('utf8')
          res.on('data', (v) => {
            raw += v
          })
          res.on('end', () =>
            resolve({ raw, status: res.statusCode, allow: res.headers['access-control-allow-origin'] }),
          )
        },
      )
      req.on('error', reject)
      req.setTimeout(2000, () => req.destroy(new Error('timed out')))
      req.end(body)
    })
  }
  async function issue() {
    const nonce = randomUUID()
    const result = await post('/v1/challenge', { nonce })
    assert.equal(result.status, 200)
    const { id, proof } = JSON.parse(result.raw)
    assert.equal(proof, mac(token, 'daw', origin, nonce, id))
    return id
  }
  return { calls, server, port, token, post, issue }
}

test('pairing is local, opt-in and tied to a listening session', async (t) => {
  const { server, port, token } = await fixture(t)
  assert.match(token, /^[\w-]{43}$/)
  assert.deepEqual(await server.start(), { port, token })
  const other = createWebConnect({ receive() {}, port })
  t.after(() => other.stop())
  await assert.rejects(other.start(), /port/)
  assert.equal(other.status().active, false)
  await server.stop()
  assert.equal(server.status().active, false)
  assert.notEqual((await server.start()).token, token)
})

test('the listener accepts only small origin-bound extension POSTs', async (t) => {
  const { post, calls } = await fixture(t)
  const data = { nonce: randomUUID() }
  for (const override of [
    { origin: 'https://example.com' },
    { origin: 'null' },
    { origin: 'chrome-extension://anything' },
    { host: 'localhost:38928' },
  ]) {
    const r = await post('/v1/challenge', data, override)
    assert.equal(r.status, 403)
    assert.equal(r.allow, undefined)
  }
  assert.equal((await post('/v1/challenge', data, {}, 'PUT')).status, 405)
  assert.equal((await post('/v1/challenge', data, { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await post('/v1/challenge', data, { 'content-encoding': 'gzip' })).status, 415)
  assert.equal((await post('/v1/challenge', 'x'.repeat(4097))).status, 413)
  assert.equal((await post('/v1/challenge', '{')).status, 400)
  assert.equal((await post('/v1/challenge', { ...data, history: ['extra'] })).status, 400)
  assert.equal((await post('/v1/state', data)).status, 404)
  assert.deepEqual(calls, [])
})

test('requests require a fresh challenge, the exact signed URL and the same extension', async (t) => {
  const { post, issue, token, calls } = await fixture(t)
  const link = (id, h) => post('/v1/link', { id, url: address }, h)
  let id = await issue()
  assert.equal((await link(id, {})).status, 401)
  assert.equal((await link(id, sign(token, id))).status, 401)
  id = await issue()
  assert.equal((await link(id, sign(token, id, 'https://example.com/else'))).status, 401)
  id = await issue()
  assert.equal(
    (await link(id, { ...sign(token, id), origin: 'chrome-extension://' + 'b'.repeat(32) })).status,
    401,
  )
  assert.deepEqual(calls, [])
  const response = await link(id, sign(token, id))
  assert.equal(response.status, 202)
  assert.equal(response.raw, '')
  assert.equal((await link(id, sign(token, id))).status, 401)
  id = await issue()
  assert.equal((await link(id, sign(token, id))).status, 429)
  assert.deepEqual(calls, [address])
})

test('a slow client cannot replay an expired proof or accumulate unlimited challenges', async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const { post, issue, token, calls } = await fixture(t)
  const id = await issue()
  for (let i = 0; i < 15; i++) await issue()
  assert.equal((await post('/v1/challenge', { nonce: randomUUID() })).status, 429)
  now = 10001
  assert.equal((await post('/v1/link', { id, url: address }, sign(token, id))).status, 401)
  await issue()
  assert.deepEqual(calls, [])
})

test('refuses private links, strips fragments before transfer and does not reflect DAW errors', async (t) => {
  const { post, issue, token } = await fixture(t, () => {
    throw Error('Sensitive project state')
  })
  assert.equal(selectedLink({ url: address + '#part' }), address)
  assert.equal(selectedLink({ url: address, incognito: true }), null)
  for (const url of [
    'https://127.0.0.1/',
    'https://localhost/',
    'https://test.local/',
    'chrome://extensions/',
    'http://example.com/',
    'https://user:pass@example.com/',
    'https://example.com/?access_token=sample',
    'https://example.com/?Code=sample',
    'file:///a.wav',
  ]) {
    assert.equal(selectedLink({ url }), null)
    const id = await issue()
    assert.equal((await post('/v1/link', { id, url }, sign(token, id, url))).status, 400)
  }
  const id = await issue()
  const response = await post('/v1/link', { id, url: address }, sign(token, id))
  assert.equal(response.status, 409)
  assert.equal(response.raw, '')
})

test('extension verifies the listener before sharing a tab or saving a code', async (t) => {
  const manifest = JSON.parse(await readFile(new URL('../extension/manifest.json', import.meta.url), 'utf8'))
  assert.deepEqual(manifest.permissions, ['activeTab', 'storage'])
  assert.deepEqual(manifest.host_permissions, ['http://127.0.0.1:38928/*'])
  assert.equal(manifest.content_scripts, undefined)
  assert.equal(manifest.incognito, 'not_allowed')
  const { calls, port, token } = await fixture(t)
  let saved
  globalThis.chrome = {
    runtime: { id: extension },
    storage: {
      session: {
        set: ({ code }) => {
          saved = code
        },
      },
    },
  }
  t.after(() => {
    delete globalThis.chrome
  })
  const realFetch = globalThis.fetch
  const requests = []
  t.mock.method(globalThis, 'fetch', (path, init) => {
    const target = new URL(path)
    assert.equal(target.origin, 'http://127.0.0.1:38928')
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'error')
    assert.equal(init.referrerPolicy, 'no-referrer')
    assert.ok(!JSON.stringify(init).includes(token))
    requests.push(target.pathname)
    target.port = port
    return realFetch(target, { ...init, headers: { ...init.headers, origin } })
  })
  await assert.rejects(pair('x'.repeat(43)), /pair/)
  assert.equal(saved, undefined)
  await assert.rejects(sendLink(address, 'x'.repeat(43)), /pair/)
  await pair(token)
  assert.equal(saved, token)
  assert.deepEqual(requests, ['/v1/challenge', '/v1/challenge', '/v1/challenge'])
  await sendLink(address, saved)
  assert.deepEqual(calls, [address])
})
