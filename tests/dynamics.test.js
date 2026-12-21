import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bars, project, track, clip, normalize } from '../src/music.js'
import { audio, wav } from '../src/sound.js'
import { renderWav } from '../src/cli/audio.js'
import { projectEdit } from '../src/edits.js'
import { DynamicsEnvelope } from '../src/dynamics-processor.js'
import { prepareDynamics, dynamicsReady } from '../src/dynamics-node.js'
import { selectStem, sidechainSources } from '../src/dynamics.js'
import { pack, unpack } from '../src/files.js'

function session() {
  const p = project()
  p.bpm = 120
  p.tracks = ['Drone', 'Pulse'].map((name, i) =>
    track(name, 'audio', i, [{ ...clip(name, 0, 2), audioId: name, offset: 0 }]),
  )
  p.tracks[1].mute = true
  return p
}

const rate = 44100
function sample(amp, freq, pulse = false) {
  const data = Float32Array.from({ length: rate }, (_, i) =>
    pulse && (i < rate * 0.25 || i > rate * 0.55) ? 0 : amp * Math.sin((2 * Math.PI * i * freq) / rate),
  )
  return Buffer.from(wav({ length: rate, numberOfChannels: 1, sampleRate: rate, getChannelData: () => data }))
}
function clips() {
  return new Map([
    ['Drone', sample(0.62, 220)],
    ['Pulse', sample(0.9, 660, true)],
  ])
}

function peak(wave, start = 0, end = 1) {
  let value = 0
  for (let i = Math.floor(rate * start); i < Math.floor(rate * end); i++)
    value = Math.max(
      value,
      Math.abs(wave.readInt16LE(44 + 4 * i)) / 32768,
      Math.abs(wave.readInt16LE(46 + 4 * i)) / 32768,
    )
  return value
}

const duck = { compressor: true, threshold: -32, ratio: 10, sidechain: 2, compAttack: 1, compRelease: 50 }

test('a long reversed sidechain keeps the correct source window without lengthening a stem', () => {
  const p = session()
  Object.assign(p.tracks[0].fx, duck)
  Object.assign(p.tracks[1].clips[0], { reversed: true, duration: 24, offset: 0.125, fadeOut: 5 })
  const key = structuredClone(p.tracks[1].clips[0])
  assert.equal(bars(p), 6)
  selectStem(p, 0)
  assert.equal(bars(p), 4)
  assert.deepEqual(p.tracks[1].clips[0], key)
})

test('muted pre-fader key ducks only during trigger and is preserved for stems and solo', async () => {
  const p = session(),
    media = clips()
  const t = p.tracks[0]
  p.tracks[1].volume = -60
  Object.assign(t.fx, duck)
  assert.deepEqual([...sidechainSources(p)], [1])
  const options = { seconds: 1 }
  const mix = await renderWav(p, media, options)
  const before = peak(mix, 0.05, 0.18),
    during = peak(mix, 0.33, 0.5),
    after = peak(mix, 0.85, 0.99)
  assert.ok(
    before > 0.05 && during > 0 && during < before / 5 && after > before * 0.95,
    JSON.stringify({ before, during, after }),
  )
  const copy = structuredClone(p)
  selectStem(copy, 0)
  assert.deepEqual(await renderWav(copy, media, options), mix)
  p.tracks[1].mute = false
  p.tracks[1].volume = 12
  assert.deepEqual(await renderWav(p, media, { ...options, track: 1 }), mix)
  t.solo = true
  assert.deepEqual(await renderWav(p, media, options), mix)
  media.delete('Pulse')
  await assert.rejects(renderWav(p, media, options), /Missing embedded audio/)
  t.fx.compressor = false
  const plain = await renderWav(p, media, options)
  assert.ok(peak(plain, 0.33, 0.5) > during * 5)
  assert.equal(audio.ctx, null)
})

test('dry parallel compression preserves the mono pan law', async () => {
  const p = session(), media = clips(), options = { seconds: 0.2 }
  p.tracks[0].pan = -0.5
  const before = await renderWav(p, media, options)
  Object.assign(p.tracks[0].fx, { compressor: true, compMix: 0 })
  assert.deepEqual(await renderWav(p, media, options), before)
})

test('offline limiter caps both channels and self compressor accepts a parallel dry mix', async () => {
  const p = session(),
    media = clips()
  p.tracks[0].volume = 12
  p.master = 6
  p.limiter = true
  p.ceiling = -17
  const options = { seconds: 1 }
  const limited = await renderWav(p, media, options)
  assert.ok(Math.abs(peak(limited) - 10 ** (-17 / 20)) < 0.0001, String(peak(limited)))
  Object.assign(p.tracks[0].fx, duck, { sidechain: 0, compMix: 0 })
  assert.deepEqual(await renderWav(p, media, options), limited)
  p.tracks[0].fx.compMix = 1
  p.tracks[0].fx.makeup = -12
  const compressed = await renderWav(p, media, options)
  const during = peak(compressed, 0.25, 0.95)
  assert.ok(during > 0.055 && during < 0.08, String(during))
})

test('compressor timing, ratio, makeup and sample-peak limiting math', () => {
  const env = new DynamicsEnvelope()
  env.configure(48000, -20, 2, 10, 50, 0, 1, false)
  const first = env.sample(1)
  for (let i = 0; i < 4800; i++) env.sample(1)
  assert.ok(first > 0.99)
  assert.ok(Math.abs(20 * Math.log10(env.gain) + 10) < 0.01)
  for (let i = 0; i < 24000; i++) env.sample(0)
  assert.ok(env.gain > 0.999)
  env.configure(48000, -6, 2, 10, 50, 0, 1, true)
  for (const x of [0, 12, 0.01, 5, 100, 0.99]) assert.ok(x * env.sample(x) <= 10 ** (-6 / 20) + 1e-12)
})

test('routing and controls validate, survive file round trips and follow tracks across edits', () => {
  const p = session()
  const apply = (command) => projectEdit(p, 0, 0, 0, command).apply()
  apply({ action: 'setTrack', track: 1, fx: duck })
  apply({ action: 'setProject', limiter: true, ceiling: -1.5, limiterRelease: 240 })
  for (const sidechain of [1, 3, 0.5, -1])
    assert.throws(() => apply({ action: 'setTrack', track: 1, fx: { sidechain } }))
  assert.throws(() => apply({ action: 'setProject', ceiling: 1 }))
  assert.throws(() => apply({ action: 'setTrack', track: 1, fx: { compAttack: 0 } }))
  const decoded = unpack(pack(p, clips())).project
  assert.deepEqual(decoded.tracks[0].fx, p.tracks[0].fx)
  assert.equal(decoded.limiter, true)
  assert.equal(decoded.ceiling, -1.5)
  assert.equal(decoded.limiterRelease, 240)
  apply({ action: 'moveTrack', track: 2, toTrack: 1 })
  assert.equal(p.tracks[1].fx.sidechain, 1)
  apply({ action: 'removeTrack', track: 1 })
  assert.equal(p.tracks[0].fx.sidechain, 0)
  assert.equal(p.tracks[0].fx.compressor, false)
  Object.assign(p.tracks[0].fx, duck, { compMix: 1.5, ratio: -1 })
  const clean = normalize(p)
  assert.equal(clean.tracks[0].fx.compressor, false)
  assert.equal(clean.tracks[0].fx.compMix, 1)
  assert.equal(clean.tracks[0].fx.ratio, 1)
})

test('one worklet per context with retry after a failed load', async () => {
  let calls = 0
  const ctx = {
    audioWorklet: {
      async addModule(url) {
        assert.match(url.href, /dynamics-processor\.js$/)
        if (!calls++) throw Error('Unavailable')
      },
    },
  }
  await assert.rejects(prepareDynamics(ctx), /Unavailable/)
  assert.equal(dynamicsReady(ctx), false)
  await Promise.all([prepareDynamics(ctx), prepareDynamics(ctx)])
  await prepareDynamics(ctx)
  assert.equal(calls, 2)
  assert.equal(dynamicsReady(ctx), true)
})
