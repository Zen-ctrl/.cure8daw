import test from 'node:test'
import assert from 'node:assert/strict'
import { sampleLinks, sourcePage } from '../src/web/freesound.js'
import { webSearch } from '../src/web/policy.js'
import { matchPitch } from '../src/web/pitch.js'
import { audio } from '../src/sound.js'

const search = webSearch('"120 BPM" "F minor" loop', 'freesound')
const sound = 'https://freesound.org/people/Musician_1/sounds/123456/'
const mp3 = 'https://cdn.freesound.org/previews/123/123456_333-hq.mp3'
const card = { title: ' Lead\u202e\tArp.WAV', url: sound, id: '123456', cc0: true, duration: '16' }
const share = { ...card, url: mp3, userId: '333' }

test('Freesound sends project terms and an independent CC0 filter, preserving specific requests', () => {
  for (const [input, terms] of [
    ['"120 BPM" "F minor" loop', '"120 BPM" "F minor"'],
    ['"109.5 BPM" "Bb major" sample', '"109.5 BPM" "Bb major"'],
    ['"90 BPM" "C# minor" snare loop', '"90 BPM" "C# minor" snare loop'],
    ['bass &f=other#lead', 'bass &f=other#lead'],
  ]) {
    const url = new URL(webSearch(input, 'freesound'))
    assert.equal(url.origin + url.pathname, 'https://freesound.org/search/')
    assert.deepEqual(
      [...url.searchParams],
      [
        ['q', terms],
        ['f', 'license:"Creative Commons 0"'],
      ],
    )
    assert.equal(url.hash, '')
    assert.equal(new URL(webSearch(input)).searchParams.get('q'), input)
  }
  assert.throws(() => webSearch('piano', 'unknown'), /provider/)
  for (const invalid of ['', ' ', 'a'.repeat(513), 'bad\nquery']) {
    assert.throws(() => webSearch(invalid, 'freesound'))
  }
})

test('only canonical Freesound result links with matching IDs, durations and CC0 flags are listed', () => {
  assert.deepEqual(sourcePage(search), { search: true })
  assert.deepEqual(sourcePage(sound), { author: 'Musician_1', id: '123456' })
  assert.deepEqual(sampleLinks(search, [card]), [
    { url: sound, text: 'Lead Arp · 16.00 s · CC0', host: 'freesound.org', kind: 'result' },
  ])
  for (const url of [
    sound.replace('https:', 'http:'),
    sound.replace('freesound.org', 'freesound.org.example.com'),
    sound.replace('freesound.org', 'user@freesound.org'),
    sound.replace('freesound.org', 'freesound.org:9443'),
    sound + 'download/',
    sound.replace('123456', 'other'),
  ]) {
    assert.equal(sourcePage(url), null)
    assert.deepEqual(sampleLinks(url, [share]), [])
    assert.deepEqual(sampleLinks(search, [{ ...card, url }]), [])
  }
  for (const invalid of [
    { url: sound + '?next=foo' },
    { url: search },
    { cc0: false },
    { title: '  ' },
    { id: '123455' },
    { duration: 0 },
    { duration: Infinity },
    { duration: 3600 },
    { duration: 'unknown' },
  ]) {
    assert.deepEqual(sampleLinks(search, [{ ...card, ...invalid }]), [])
  }
  assert.equal(sampleLinks(search, Array(25).fill(card)).length, 20)
})

test('only the detail page’s own published CC0 high-quality MP3 is eligible for download', () => {
  assert.deepEqual(sampleLinks(sound, [share]), [
    {
      url: mp3,
      text: 'Lead Arp · CC0 MP3',
      host: 'cdn.freesound.org',
      kind: 'sample',
      title: 'Lead Arp',
      author: 'Musician_1',
      soundId: '123456',
    },
  ])
  for (const invalid of [
    { cc0: false },
    { id: '123457' },
    { userId: '332' },
    { url: mp3 + '?token=abc' },
    { url: mp3.replace('cdn.freesound.org', 'other.example.com') },
    { url: mp3.replace('/123/', '/124/') },
    { url: mp3.replace('123456_', '123457_') },
    { url: mp3.replace('-hq.', '-lq.') },
    { url: mp3.replace('.mp3', '.wav') },
  ]) {
    assert.deepEqual(sampleLinks(sound, [{ ...share, ...invalid }]), [])
  }
})

// A one-bar A minor chord with non-constant PCM and no external media.
const sampleRate = 22050
const pcm = Float32Array.from({ length: 2 * sampleRate }, (_, i) =>
  [220, 261.625565, 329.627557].reduce(
    (sum, hz) => sum + 0.22 * Math.sin((2 * Math.PI * hz * i) / sampleRate),
    0,
  ),
)
const settings = { channels: [pcm], sampleRate, bpm: 120, root: 5, minor: true, semitones: -4 }

test('SoundTouch corrects to F minor without changing PCM input, grid length or stereo balance', () => {
  const original = pcm.slice()
  const offset = pcm.map((v) => v * 0.5)
  const { before, after, bytes } = matchPitch({ ...settings, channels: [pcm, offset] })
  assert.equal(before.detectedKey, 'A minor')
  assert.equal(after.detectedKey, 'F minor')
  assert.equal(after.compatible, true)
  assert.ok(after.scaleFit > 0.8 && after.scaleFit > before.scaleFit, String(after.scaleFit))
  assert.equal(after.durationSeconds, before.durationSeconds)
  assert.deepEqual(pcm, original)
  const wav = Buffer.from(bytes)
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
  assert.equal(wav.readUInt32LE(24), sampleRate)
  assert.equal(wav.readUInt16LE(22), 2)
  assert.equal(wav.readUInt16LE(34), 16)
  assert.equal(wav.readUInt32LE(40), 4 * pcm.length)
  assert.equal(wav.length, 44 + pcm.length * 4)
  let energy = 0
  for (let i = 44; i < wav.length; i += 4) {
    const left = wav.readInt16LE(i),
      right = wav.readInt16LE(i + 2)
    assert.ok(Math.abs(left - 2 * right) <= 2)
    energy += left * left
  }
  assert.ok(Math.sqrt(energy / pcm.length) > 1000)
})

test('pitch correction rejects invalid input, unsupported shifts, mismatched keys and off-grid loops', () => {
  for (const invalid of [
    { semitones: 0 },
    { semitones: 0.5 },
    { semitones: 7 },
    { semitones: 1 },
    { sampleRate: 96001 },
    { channels: [] },
    { channels: [pcm, pcm, pcm] },
    { channels: [pcm.subarray(0, 8000)] },
    { channels: [pcm, pcm.subarray(2)] },
    { channels: [new Float32Array(pcm.length)] },
    { bpm: 112 },
    { root: 9 },
  ])
    assert.throws(() => matchPitch({ ...settings, ...invalid }))
})

test('the project pitch check is opt-in for correction, project-specific and invalidated by tempo or key', async (t) => {
  const file = { status: 'ready', id: 'file', sample: { title: 'Lead' } }
  const project = { bpm: 120, root: 5, scale: 'Minor' }
  const tab = { id: 'project', web: {}, state: { p: project } }
  const calls = []
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  globalThis.window = {
    studio: {
      web(...args) {
        calls.push(args)
        return new Uint8Array(8)
      },
      pitchLoop(args, id) {
        calls.push(id)
        return { ...matchPitch(args), id: 'shifted' }
      },
    },
  }
  t.after(() => {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
    else delete globalThis.window
  })
  t.mock.method(audio, 'ensure', () => ({
    decodeAudioData: async () => ({
      sampleRate,
      duration: 2,
      numberOfChannels: 1,
      getChannelData: () => pcm,
    }),
  }))
  const { getFit, checkFit, fitted } = await import('../src/web/fit.js')
  checkFit(tab, { ...file, sample: undefined }, () => {})
  checkFit(tab, { ...file, status: 'downloading' }, () => {})
  assert.equal(getFit(tab, file.id), null)
  await new Promise((resolve) => {
    checkFit(tab, file, resolve)
    checkFit(tab, file, resolve)
    assert.equal(getFit(tab, file.id).pending, true)
  })
  const fit = getFit(tab, file.id)
  assert.deepEqual(calls, [['analyze', 'project', { id: 'file' }]])
  assert.equal(fit.pending, false)
  assert.equal(fit.enabled, false)
  assert.equal(fit.shift, -4)
  fit.enabled = true
  const result = await fitted(tab, file, fit)
  assert.equal(result.audio.name, 'Lead (-4 st)')
  assert.equal(result.audio.id, 'shifted')
  assert.equal(calls.at(-1), tab.id)
  for (const change of [{ bpm: 100 }, { root: 9 }, { scale: 'Major' }]) {
    tab.state.p = { ...project, ...change }
    assert.equal(getFit(tab, file.id), null)
  }
  tab.state.p = project
  const pending = fitted(tab, file, fit)
  tab.state.p = { ...project, root: 1 }
  await assert.rejects(pending, /changed/)
})
