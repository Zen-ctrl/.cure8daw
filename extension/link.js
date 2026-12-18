// Never send the pairing code to the listener. Verify the DAW first, then
// derive a single-use bearer bound to the exact link and extension origin.
const service = 'http://127.0.0.1:38928/v1/'
const encode = new TextEncoder()
const message = (...fields) => encode.encode(JSON.stringify(['cure8-link-v1', ...fields]))
const hex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')

export function selectedLink(tab) {
  if (!tab?.url || tab.incognito || tab.url.length > 2048) return null
  let url
  try {
    url = new URL(tab.url)
  } catch {
    return null
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !/^(?:[a-z0-9-]+\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/i.test(url.hostname) ||
    /\.(?:localhost|local|lan|internal|home|arpa|onion|corp|intranet|private|invalid)$/i.test(url.hostname)
  )
    return null
  const privateParam =
    /^(?:access_token|auth|authorization|code|id_token|key|password|refresh_token|session|signature|token|x-amz-signature)$/i
  if ([...url.searchParams.keys()].some((k) => privateParam.test(k))) return null
  url.hash = ''
  return url.href
}

async function post(path, body, token) {
  const response = await fetch(service + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: JSON.stringify(body),
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(5000),
  })
  if (response.status === 409) throw Error('busy')
  if (response.status === 429) throw Error('slow')
  if (response.status === 400) throw Error('invalid')
  if (!response.ok) throw Error('pair')
  return response
}

async function verify(code) {
  if (typeof code !== 'string' || !/^[\w-]{43}$/.test(code)) throw Error('pair')
  const key = await crypto.subtle.importKey(
    'raw',
    encode.encode(code),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
  const nonce = crypto.randomUUID()
  const origin = 'chrome-extension://' + chrome.runtime.id
  const result = await post('challenge', { nonce })
  const size = Number(result.headers.get('content-length'))
  if (
    result.status !== 200 ||
    !Number.isInteger(size) ||
    size < 100 ||
    size > 512 ||
    result.headers.has('content-encoding')
  )
    throw Error('pair')
  const { id, proof } = await result.json()
  if (
    typeof id !== 'string' ||
    !/^[a-f0-9]{48}$/.test(id) ||
    typeof proof !== 'string' ||
    !/^[a-f0-9]{64}$/.test(proof)
  )
    throw Error('pair')
  const signature = Uint8Array.from(proof.match(/../g), (v) => Number.parseInt(v, 16))
  if (!(await crypto.subtle.verify('HMAC', key, signature, message('daw', origin, nonce, id))))
    throw Error('pair')
  return { key, id, origin }
}

export async function pair(code) {
  await verify(code)
  await chrome.storage.session.set({ code })
}

export async function sendLink(url, code) {
  const { key, id, origin } = await verify(code)
  const token = hex(await crypto.subtle.sign('HMAC', key, message('extension', origin, id, url)))
  const response = await post('link', { id, url }, token)
  if (response.status !== 202) throw Error('pair')
}
