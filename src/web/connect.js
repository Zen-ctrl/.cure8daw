// The extension shares a single URL by explicit click. This listener has no
// bridge to editor commands, browser history, profile files or agent state.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { safeAgentUrl } from './policy.js'

const host = '127.0.0.1'
const originPattern = /^chrome-extension:\/\/[a-p]{32}$/
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const privateParam =
  /^(?:access_token|auth|authorization|code|id_token|key|password|refresh_token|session|signature|token|x-amz-signature)$/i
const maxSize = 4096

function mac(key, ...fields) {
  return createHmac('sha256', key)
    .update(JSON.stringify(['cure8-link-v1', ...fields]))
    .digest('hex')
}

function reply(res, status, body) {
  if (res.writableEnded || res.destroyed) return
  const content = body ? JSON.stringify(body) : undefined
  res.writeHead(status, {
    ...(content && { 'Content-Length': Buffer.byteLength(content) }),
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json',
    'X-Content-Type-Options': 'nosniff',
    Connection: 'close',
  })
  res.end(content)
}

async function payload(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid body.')
  return data
}

function validateLink(value) {
  const url = new URL(safeAgentUrl(value))
  if (url.hash || [...url.searchParams.keys()].some((k) => privateParam.test(k))) throw Error('Private link.')
  return url.href
}

export function createWebConnect({ receive, port = 38928 }) {
  if (typeof receive !== 'function') throw Error('Missing link receiver.')
  let current

  function status() {
    return { active: !!current?.ready, port: current?.port ?? port }
  }

  async function stop() {
    const prior = current
    current = undefined
    if (!prior) return
    prior.ready = false
    await prior.starting.catch(() => {})
    if (prior.server.listening) {
      const closed = new Promise((resolve) => prior.server.close(resolve))
      prior.server.closeAllConnections()
      await closed
    }
  }

  async function start() {
    if (current) return current.starting
    const token = randomBytes(32).toString('base64url')
    const challenges = new Map()
    let lastOffer = -Infinity,
      windowStart = -Infinity,
      issued = 0
    const server = createServer({
      requestTimeout: 5000,
      headersTimeout: 3000,
      connectionsCheckingInterval: 1000,
      maxHeaderSize: 4096,
    })
    server.maxConnections = 10
    server.setTimeout(6000)
    const session = { server, port, ready: false }
    current = session
    const live = () => current === session && session.ready

    async function handle(req, res) {
      const h = req.headers
      const origin = h.origin
      if (
        !live() ||
        req.socket.remoteAddress !== host ||
        h.host !== host + ':' + session.port ||
        !originPattern.test(origin) ||
        req.headersDistinct.origin?.length !== 1
      )
        return reply(res, 403)
      if (!['/v1/challenge', '/v1/link'].includes(req.url)) return reply(res, 404)
      if (req.method === 'OPTIONS' && h['access-control-request-method'] === 'POST') {
        res.setHeader('Access-Control-Allow-Origin', origin)
        res.setHeader('Access-Control-Allow-Methods', 'POST')
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
        if (h['access-control-request-private-network'] === 'true')
          res.setHeader('Access-Control-Allow-Private-Network', 'true')
        return reply(res, 204)
      }
      if (req.method !== 'POST') return reply(res, 405)
      res.setHeader('Access-Control-Allow-Origin', origin)
      if (h['content-type'] !== 'application/json' || h['content-encoding']) return reply(res, 415)
      if (!h['content-length'] || h['transfer-encoding']) return reply(res, 411)
      if (Number(h['content-length']) > maxSize) return reply(res, 413)
      const data = await payload(req)
      if (!live()) return reply(res, 403)
      const now = performance.now()
      for (const [id, c] of challenges) if (c.expires <= now) challenges.delete(id)
      if (req.url === '/v1/challenge') {
        // The DAW proves knowledge of the pairing secret before a tab's address
        // is ever sent. A different listener on this port gets no saved code.
        if (Object.keys(data).length !== 1 || typeof data.nonce !== 'string' || !uuid.test(data.nonce))
          return reply(res, 400)
        if (now >= windowStart + 10000) {
          windowStart = now
          issued = 0
        }
        if (challenges.size >= 16 || issued >= 16) return reply(res, 429)
        issued++
        const id = randomBytes(24).toString('hex')
        challenges.set(id, { origin, expires: now + 10000 })
        return reply(res, 200, { id, proof: mac(token, 'daw', origin, data.nonce, id) })
      }
      const { id, url } = data
      if (Object.keys(data).length !== 2 || typeof id !== 'string' || typeof url !== 'string')
        return reply(res, 400)
      const challenge = challenges.get(id)
      if (!challenge || challenge.origin !== origin) return reply(res, 401)
      challenges.delete(id)
      const auth = Buffer.from(h.authorization || '')
      const expected = Buffer.from('Bearer ' + mac(token, 'extension', origin, id, url))
      if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) return reply(res, 401)
      const target = validateLink(url)
      if (now - lastOffer < 500) return reply(res, 429)
      lastOffer = now
      try {
        receive(target)
      } catch {
        return reply(res, 409)
      }
      reply(res, 202)
    }

    server.on('request', (req, res) => handle(req, res).catch(() => reply(res, 400)))
    session.starting = (async () => {
      try {
        server.listen({ host, port, exclusive: true })
        await once(server, 'listening')
      } catch {
        if (current === session) current = undefined
        throw Error('Link service unavailable. Check local port ' + port + '.')
      }
      if (current !== session) throw Error('Browser connection stopped.')
      server.on('error', () => {
        if (current === session) void stop()
      })
      session.port = server.address().port
      session.ready = true
      return { port: session.port, token }
    })()
    return session.starting
  }

  return { start, stop, status }
}
