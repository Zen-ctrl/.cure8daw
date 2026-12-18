import test from 'node:test'
import assert from 'node:assert/strict'
import { safeAgentUrl, address, google, boundedRect, cleanTitle } from '../src/web/policy.js'

test('address bar searches Google without treating search terms as additional parameters', () => {
  for (const query of [
    'C# major + scales',
    'hi-hat & snare = 108',
    'ソウル グルーヴ',
    'site:example.com bass loops',
  ]) {
    assert.equal(address(query), google(query))
    const dest = new URL(google(query))
    assert.equal(dest.origin, 'https://www.google.com')
    assert.equal(dest.pathname, '/search')
    assert.deepEqual([...dest.searchParams], [['q', query]])
  }
  assert.equal(address(' piano MIDI '), google('piano MIDI'))
  assert.equal(address('SAMPLES.example.org/Loops?a=2#3'), 'https://samples.example.org/Loops?a=2#3')
  assert.equal(address('https://example.org'), 'https://example.org/')
  for (const v of [undefined, {}, ' ', 'a'.repeat(513), '\nfoo']) assert.throws(() => google(v))
})
test('custom schemes, local URLs, credentials, embedded controls and IP variants stay out of navigation', () => {
  for (const url of [
    'file:///tracks/mix.wav',
    'http://example.com',
    'data:text/html,<body>',
    'javascript:alert(1)',
    'blob:https://example.com/id',
    '//example.com',
    'https://user:pass@example.com',
    'https://@example.org',
    'https://localhost:443',
    'https://pc.home',
    'https://a.local',
    'https://host.intranet',
    'https://example.org:8443',
    'https://[::1]',
    'https://127.0.0.1',
    'https://0x7f000001',
    'https://2130706433',
    'https://127.1',
    'https://example.com\\@evil.org',
    'https://a.org/\u202eexe',
    'https://a.org/\r\nq',
    'https://a.org/' + 'x'.repeat(2049),
  ]) {
    assert.throws(() => safeAgentUrl(url), undefined, url)
    assert.throws(() => address(url), undefined, url)
  }
  assert.equal(cleanTitle(' \u202eStudio\t\n demo '), 'Studio demo')
  assert.equal(cleanTitle('x'.repeat(500)).length, 120)
})
test('browser bounds stay below the transport and above status, ignoring collapsed and invalid rectangles', () => {
  const size = [1400, 900]
  assert.deepEqual(boundedRect({ x: 771.4, y: 155.7, width: 635, height: 730 }, size), {
    x: 772,
    y: 156,
    width: 628,
    height: 720,
  })
  assert.deepEqual(boundedRect({ x: -2, y: 2, width: 802, height: 534 }, size), {
    x: 0,
    y: 76,
    width: 800,
    height: 460,
  })
  for (const rect of [
    null,
    {},
    { x: 0, y: 90, width: 100, height: 300 },
    { x: NaN, y: 0, width: 900, height: 400 },
    { x: 1355, y: 80, width: 800, height: 400 },
  ])
    assert.equal(boundedRect(rect, size), null)
})
