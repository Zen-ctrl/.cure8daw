// Shared policy for the Electron host, renderer and optional tab handoff.
// Accept DNS names on HTTPS only. Chromium canonicalizes numeric IPv4 variants
// before checking the hostname. No explicit IP addresses or credentials.
const blocked = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/
export function safeAgentUrl(value) {
  const invalid = () => {
    throw Error('Use a public HTTPS address without a login, custom port or IP address.')
  }
  if (
    typeof value !== 'string' ||
    value.length > 2048 ||
    blocked.test(value) ||
    !/^https:\/\/[^/\\\s]/i.test(value) ||
    /[\\\s]/.test(value)
  )
    invalid()
  let parsed
  try {
    parsed = new URL(value)
  } catch {
    invalid()
  }
  const { protocol, username, password, hostname, port, href } = parsed
  if (
    protocol !== 'https:' ||
    username ||
    password ||
    port ||
    href.length > 2048 ||
    hostname.length > 253 ||
    value.split('/')[2].includes('@')
  )
    invalid()
  if (
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/i.test(hostname) ||
    /\.(?:localhost|local|lan|internal|home|arpa|onion|corp|intranet|private|invalid)$/i.test(hostname)
  )
    invalid()
  return href
}
export const google = (query) => webSearch(query)
export function webSearch(query, provider) {
  if (provider !== undefined && provider !== 'freesound') throw Error('Unknown search provider.')
  if (typeof query !== 'string' || !query.trim() || query.trim().length > 512 || blocked.test(query))
    throw Error('Enter a search of up to 512 characters.')
  const url = new URL(
    provider === 'freesound' ? 'https://freesound.org/search/' : 'https://www.google.com/search',
  )
  // A musical loop often appears as an arpeggio, riff or pad. Freesound
  // treats a trailing type word as mandatory even on exact key and BPM matches.
  const terms = query.trim()
  const bare = /^("[\d.]+ BPM" "[A-G][b#]? (?:minor|major)") (?:loop|sample)$/i.exec(terms)
  url.searchParams.set('q', provider === 'freesound' && bare ? bare[1] : terms)
  if (provider === 'freesound') url.searchParams.set('f', 'license:"Creative Commons 0"')
  return safeAgentUrl(url.href)
}
export function address(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (/^(?:site|filetype|intitle|inurl|before|after):/i.test(text)) return google(text)
  if (/^https?:/i.test(text) || /^[^\s/?#]+\.[^\s/?#]+(?:[/?#]|$)/.test(text)) {
    return safeAgentUrl(/^https?:/i.test(text) ? text : 'https://' + text)
  }
  if (
    /^[a-z][\w+.-]*:(?:\/\/|[^\s])/i.test(text) ||
    text.startsWith('//') ||
    text.includes('\\') ||
    /^(?:localhost|\[.*\])(?::|\/|$)/i.test(text)
  )
    throw Error('Only public HTTPS websites can open here.')
  return google(text)
}
export function cleanTitle(value, length = 120) {
  return typeof value === 'string'
    ? value
        .slice(0, 512)
        .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, length)
    : ''
}
export function boundedRect(rect, size) {
  if (!rect || ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)) return null
  const x = Math.max(0, Math.ceil(rect.x)),
    y = Math.max(76, Math.ceil(rect.y))
  const width = Math.min(size[0], Math.floor(rect.x + rect.width)) - x
  const height = Math.min(size[1] - 24, Math.floor(rect.y + rect.height)) - y
  return width >= 180 && height >= 70 ? { x, y, width, height } : null
}
