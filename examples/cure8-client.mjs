// Node 20+ client for agents on the same PC. Pass credentials from a secret store.
export function cure8({ port, token } = { port: process.env.CURE8_PORT, token: process.env.CURE8_TOKEN }) {
  const n = Number(port)
  if (!Number.isInteger(n) || n < 1024 || n > 65535 || !token)
    throw Error('Set CURE8_PORT and CURE8_TOKEN from AI connections.')
  const url = 'http://127.0.0.1:' + n + '/v1/'
  async function request(route, body) {
    const response = await fetch(url + route, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(24000),
    })
    const result = await response.json()
    if (!response.ok) throw Error(result.error || 'Request failed · ' + response.status)
    return result
  }
  return Object.freeze({
    tools: () => request('tools'),
    state: (params = {}) => request('state?' + new URLSearchParams(params)),
    execute: (commands, revision) => request('execute', { commands, revision }),
  })
}
