import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OfflineAudioContext } from 'node-web-audio-api'
import { readSample, sampleWav } from '../src/plugins/circuit-sampler.js'
import { wav } from '../src/sound.js'
import { auditionPhrase } from '../src/plugins/circuit.js'
import { clipSample, sampleRegion } from '../src/sampler.js'

test('sampler trim, normalize and reverse keep the original recording unchanged', (t) => {
  const c = ctx(t),
    b = sample(c, 2)
  const original = b.getChannelData(0).slice()
  const slice = sampleRegion(c, b, 250, 2250, true, true)
  assert.equal(slice.length, 2000)
  assert.ok(Math.abs(peak(slice.getChannelData(0)) - 0.96) < 0.001)
  assert.ok(Math.abs(peak(slice.getChannelData(1)) - 0.48) < 0.001)
  assert.deepEqual(b.getChannelData(0), original)
  const take = clipSample(c, { clip: { duration: 0.5, offset: 0.125, reversed: true }, buffer: b }, 120)
  assert.deepEqual(take.getChannelData(0), original.slice(6000, 18000).reverse())
  assert.throws(() => sampleRegion(c, b, 20, 20), /region/)
})

test('one-shot ignores short note-off and held loops extend short recordings', async (t) => {
  const c = ctx(t),
    b = sample(c),
    short = sample(c, 1, 4800)
  const play = async (buf, mode) => pcm(await sampleWav(buf, 60, { ...phrase, mode }))
  assert.ok(peak(await play(b, 'shot'), 0.4, 0.5) > 0.15)
  assert.equal(peak(await play(b, 'gate'), 0.4, 0.5), 0)
  const loop = await play(short, 'loop')
  assert.ok(peak(loop, 0.15, 0.25) > 0.15)
  assert.equal(peak(loop, 0.4, 0.5), 0)
  await assert.rejects(sampleWav(b, 60, { ...phrase, mode: 'unknown' }), /settings/)
})

const rate = 44100
const hit = { pitch: 60, velocity: 0.8, start: 0, duration: 0.5 }
const phrase = { bpm: 120, duration: 1, notes: [hit] }
function ctx(t) {
  const old = globalThis.OfflineAudioContext
  globalThis.OfflineAudioContext = OfflineAudioContext
  t.after(() => {
    if (old) globalThis.OfflineAudioContext = old
    else delete globalThis.OfflineAudioContext
  })
  return new OfflineAudioContext(2, 1, rate)
}
function sample(c, channels = 1, frames = 48000, volume = 0.5) {
  const b = c.createBuffer(channels, frames, 48000)
  for (let k = 0; k < channels; k++)
    b.copyToChannel(
      Float32Array.from(
        { length: frames },
        (_, i) => (volume / (k + 1)) * Math.sin((2 * Math.PI * 220 * i) / 48000),
      ),
      k,
    )
  return b
}
function pcm(bytes, channel = 0) {
  const data = new DataView(bytes.buffer, bytes.byteOffset + 44, bytes.byteLength - 44)
  return Float32Array.from(
    { length: data.byteLength / 4 },
    (_, i) => data.getInt16(4 * i + 2 * channel, true) / 32767,
  )
}
function peak(channel, from = 0, to = 1) {
  let result = 0
  for (let i = Math.round(from * rate); i < Math.min(channel.length, Math.round(to * rate)); i++)
    result = Math.max(Math.abs(channel[i]), result)
  return result
}
function hz(channel, from, to) {
  let count = 0
  for (let i = Math.round(from * rate); i < Math.round(to * rate); i++)
    if (channel[i] <= 0 && channel[i + 1] > 0) count++
  return count / (to - from)
}
test('Circuit renders the selected recording to stereo PCM16 at 44.1 kHz with MIDI timing, pitch and release', async (t) => {
  const c = ctx(t)
  const b = sample(c)
  const original = b.getChannelData(0).slice()
  const bytes = await sampleWav(b, undefined, {
    ...phrase,
    notes: [
      { ...hit, start: 0.25 },
      { ...hit, start: 1, pitch: 72, velocity: 0.4 },
    ],
  })
  assert.ok(bytes instanceof Uint8Array)
  const d = new DataView(bytes.buffer, bytes.byteOffset)
  assert.equal(Buffer.from(bytes.slice(0, 4)).toString(), 'RIFF')
  assert.equal(d.getUint16(20, true), 1)
  assert.equal(d.getUint16(22, true), 2)
  assert.equal(d.getUint32(24, true), rate)
  assert.equal(d.getUint16(34, true), 16)
  assert.equal(d.getUint32(40, true), 4 * rate)
  const left = pcm(bytes)
  assert.deepEqual(pcm(bytes, 1), left)
  assert.equal(peak(left, 0, 0.124), 0)
  assert.ok(Math.abs(hz(left, 0.15, 0.35) - 220) < 6)
  assert.ok(Math.abs(hz(left, 0.51, 0.71) - 440) < 6)
  assert.ok(Math.abs(peak(left, 0.15, 0.35) - 0.4) < 0.005)
  assert.ok(Math.abs(peak(left, 0.51, 0.71) - 0.2) < 0.005)
  assert.ok(peak(left, 0.38, 0.405) > 0)
  assert.equal(peak(left, 0.415, 0.495), 0)
  assert.equal(peak(left, 0.8, 1), 0)
  assert.deepEqual(b.getChannelData(0), original)
})
test('A local WAV retains stereo balance and simultaneous voices do not clip or loop', async (t) => {
  const c = ctx(t)
  const b = await readSample(new File([wav(sample(c, 2, 12000))], 'Note.wav'), c)
  assert.equal(b.numberOfChannels, 2)
  const bytes = await sampleWav(b, 72, { ...phrase, notes: Array(4).fill({ ...hit, duration: 1.8 }) })
  const left = pcm(bytes),
    right = pcm(bytes, 1)
  assert.ok(Math.abs(hz(left, 0.05, 0.45) - 110) < 3)
  assert.ok(Math.abs(peak(left) - 0.98) < 0.005)
  assert.ok(Math.abs(peak(right) - 0.49) < 0.005)
  assert.equal(peak(left, 0.501, 1), 0)
  for (const drums of [false, true]) {
    const demo = auditionPhrase([], 120, drums)
    assert.ok(peak(pcm(await sampleWav(b, 60, demo))) > 0)
  }
})
test('Sample import rejects non-files, invalid data, oversized files, silence and unsupported channels', async (t) => {
  const c = ctx(t)
  await assert.rejects(readSample('https://example.test/sample', c), /local/)
  await assert.rejects(readSample(new Blob([]), c), /local/)
  await assert.rejects(readSample(new Blob([new Uint8Array(10 * 1024 * 1024 + 1)]), c), /10 MB/)
  await assert.rejects(readSample(new Blob(['invalid']), c), /decode/)
  await assert.rejects(readSample(new Blob([wav(sample(c, 1, 12000, 0))]), c), /silent/)
  await assert.rejects(sampleWav(sample(c, 3), 60, phrase), /mono or stereo/)
  await assert.rejects(sampleWav(sample(c, 1, 15 * 48000 + 1), 60, phrase), /15 seconds/)
  await assert.rejects(sampleWav(sample(c, 1, 22050, 0), 60, phrase), /silent/)
})
test('Invalid timing and MIDI data are rejected before allocating an offline render', async (t) => {
  const b = sample(ctx(t), 1, 2048)
  for (const root of [null, -1, 60.25, '60', 128, NaN])
    await assert.rejects(sampleWav(b, root, phrase), /root/)
  for (const invalid of [
    { bpm: 0 },
    { bpm: Infinity },
    { duration: NaN },
    { duration: 0 },
    { duration: 180.01 },
    { notes: [] },
    { notes: Array(8193).fill(hit) },
  ])
    await assert.rejects(sampleWav(b, 60, { ...phrase, ...invalid }))
  for (const bad of [
    { velocity: -1 },
    { velocity: 0 },
    { velocity: 1.01 },
    { start: -1 },
    { start: 10 },
    { pitch: 1.2 },
    { pitch: 128 },
    { duration: 0 },
    { duration: 4 },
    { duration: NaN },
  ])
    await assert.rejects(sampleWav(b, 60, { ...phrase, notes: [{ ...hit, ...bad }] }))
})
