import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OfflineAudioContext } from 'node-web-audio-api'
import { playSlice, renderPhrase, renderPhraseBuffer, slicePoints } from '../src/phrase-sound.js'

// Entire suite uses offline contexts. No sound device or microphone access.
const rate = 44100
const hit = { start: 0, duration: 0.25, pitch: 60, velocity: 0.8, slice: 0 }
function context(t, seconds = 1) {
  const old = globalThis.OfflineAudioContext
  globalThis.OfflineAudioContext = OfflineAudioContext
  t.after(() => {
    if (old) globalThis.OfflineAudioContext = old
    else delete globalThis.OfflineAudioContext
  })
  return new OfflineAudioContext(2, Math.ceil(rate * seconds), rate)
}
function tone(ctx, hz = 220, seconds = 1) {
  const wave = ctx.createBuffer(1, 48000 * seconds, 48000)
  const data = wave.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = 0.5 * Math.sin((i * 2 * Math.PI * hz) / wave.sampleRate)
  return wave
}
function peak(buffer, start = 0, end = buffer.duration, channel = 0) {
  const data = buffer.getChannelData(channel)
  let max = 0
  for (let i = Math.round(start * rate); i < Math.min(data.length, Math.round(end * rate)); i++)
    max = Math.max(max, Math.abs(data[i]))
  return max
}
function frequency(buffer, start, end) {
  const data = buffer.getChannelData(0)
  let n = 0
  for (let i = Math.round(start * rate); i < Math.round(end * rate); i++)
    if (data[i] <= 0 && data[i + 1] > 0) n++
  return n / (end - start)
}

test('smart slicing finds off-grid stereo attacks even when out of phase and falls back on held tones', (t) => {
  const ctx = context(t)
  const wave = ctx.createBuffer(2, 48000, 48000)
  const target = [0, 0.275, 0.43, 0.775, 1]
  for (const onset of target.slice(0, -1)) {
    const start = Math.round(onset * wave.sampleRate)
    wave.getChannelData(0).fill(0.5, start, start + 2400)
    wave.getChannelData(1).fill(-0.5, start, start + 2400)
  }
  const even = [0, 0.25, 0.5, 0.75, 1]
  const points = slicePoints(wave, 4)
  assert.equal(points.length, 5)
  for (let i = 0; i < points.length; i++) assert.ok(Math.abs(points[i] - target[i]) < 0.005)
  assert.deepEqual(slicePoints(wave, 4, false), even)
  assert.deepEqual(slicePoints(tone(ctx), 4), even)
  const uneven = slicePoints(tone(ctx), 13, false)
  assert.equal(uneven.length, 14)
  assert.equal(uneven.at(-1), 1)
  assert.equal(uneven[1], Math.round(48000 / 13) / 48000)
  assert.deepEqual(slicePoints(wave, 1), [0, 1])
})

test('slice order, isolated reversal, stereo and bit depth survive rendering without modifying the source', async (t) => {
  const ctx = context(t)
  const wave = ctx.createBuffer(2, rate, rate)
  const left = wave.getChannelData(0)
  left.fill(0.25, 0, rate / 4)
  left.fill(0.75, rate / 4, rate / 2)
  left.fill(-0.5, rate / 2)
  wave.getChannelData(1).set(left.map((x) => x * 0.5))
  const copy = left.slice()
  const notes = [
    { ...hit, slice: 1 },
    { ...hit, start: 1, reverse: true },
  ]
  const points = slicePoints(wave, 2, false)
  const { bytes, buffer } = await renderPhrase(wave, points, notes, { mode: 'shot' })
  const wav = new DataView(bytes.buffer, bytes.byteOffset)
  assert.equal(wav.getUint16(34, true), 24)
  assert.equal(wav.getUint16(22, true), 2)
  assert.equal(wav.getUint32(24, true), rate)
  assert.equal(wav.getUint32(40, true), 6 * rate)
  assert.equal(buffer.duration, 1)
  const result = buffer.getChannelData(0)
  assert.ok(Math.abs(result[10000] + 0.4) < 1e-6)
  assert.ok(Math.abs(result[25000] - 0.6) < 1e-6)
  assert.ok(Math.abs(result[38000] - 0.2) < 1e-6)
  assert.ok(Math.abs(buffer.getChannelData(1)[25000] - 0.3) < 1e-6)
  assert.deepEqual(wave.getChannelData(0), copy)
  assert.equal(Math.abs(result[0]), 0)
  assert.ok(Math.abs(result.at(-1)) < 0.001)
  const compact = await renderPhrase(wave, points, notes, { mode: 'shot', bits: 16 })
  assert.equal(compact.bytes.length, 44 + 4 * rate)
  assert.deepEqual(compact.buffer.getChannelData(0), result)
})

test('preview scheduling matches print, handles sung transposition and keeps beatbox hits at root', async (t) => {
  const ctx = context(t)
  const wave = tone(ctx)
  const points = slicePoints(wave, 1)
  const notes = [
    { ...hit, start: 0.125, duration: 0.25, pitch: 72 },
    { ...hit, start: 0.5, duration: 0.25, pitch: 36, unpitched: true },
  ]
  const settings = { root: 60, bpm: 60, attackMs: 5, releaseMs: 50 }
  for (const e of notes) playSlice(ctx, ctx.destination, wave, points, e, settings, e.start)
  const stop = playSlice(ctx, ctx.destination, wave, points, hit, settings, 0.02)
  stop()
  stop()
  const live = await ctx.startRendering()
  const { buffer } = await renderPhrase(wave, points, notes, settings)
  const audition = await renderPhraseBuffer(wave, points, notes, settings)
  assert.deepEqual(audition.getChannelData(0), buffer.getChannelData(0))
  assert.equal(peak(live, 0, 0.125), 0)
  assert.ok(Math.abs(frequency(live, 0.15, 0.35) - 440) < 6)
  assert.ok(peak(live, 0.38, 0.42) > 0)
  assert.equal(peak(live, 0.426, 0.5), 0)
  assert.ok(Math.abs(frequency(live, 0.52, 0.72) - 220) < 6)
  assert.equal(peak(live, 0.81, 1), 0)
  assert.deepEqual(live.getChannelData(0).slice(0, buffer.length), buffer.getChannelData(0))
  assert.deepEqual(buffer.getChannelData(1), buffer.getChannelData(0))
})

test('loops sustain short slices, limit wrap clicks, and overlap attenuation preserves stereo balance', async (t) => {
  const ctx = context(t)
  const wave = ctx.createBuffer(2, 4410, rate)
  const left = wave.getChannelData(0)
  for (let i = 0; i < left.length; i++) left[i] = (i / left.length) * 2 - 1
  wave.getChannelData(1).set(left.map((x) => x * 0.5))
  const notes = Array(6).fill({ ...hit, duration: 1 })
  const { buffer } = await renderPhrase(wave, slicePoints(wave, 1), notes, { mode: 'loop' })
  assert.ok(Math.abs(peak(buffer) - 0.98) < 0.0001)
  assert.ok(Math.abs(peak(buffer, 0, 0.4, 1) - 0.49) < 0.0001)
  assert.ok(peak(buffer, 0.31, 0.4) > 0.9)
  const data = buffer.getChannelData(0)
  for (let i = 1; i < data.length; i++) assert.ok(Math.abs(data[i] - data[i - 1]) < 0.04)
  const gate = await renderPhrase(wave, slicePoints(wave, 1), notes, { mode: 'gate' })
  assert.equal(gate.buffer.length, 4410)
})

test('invalid or stale cuts, silent and oversized renders, bad note data and cancellation are rejected', async (t) => {
  const ctx = context(t)
  const wave = tone(ctx)
  for (const n of [0, 17, '4', 2.5, NaN]) assert.throws(() => slicePoints(wave, n), /slice/)
  assert.throws(() => slicePoints(ctx.createBuffer(1, 400, rate), 4), /silent/)
  assert.throws(() => slicePoints(ctx.createBuffer(3, 400, rate), 4), /stereo/)
  assert.throws(() => slicePoints(ctx.createBuffer(1, 15 * rate + 1, rate), 4), /15 seconds/)
  for (const points of [
    [],
    [0],
    [0, 1.1],
    [0.1, 1],
    [0, 0.5, 0.5, 1],
    [0, NaN, 1],
    [0, 0.99],
    [0, 0.000001, 1],
  ])
    await assert.rejects(renderPhrase(wave, points, [hit]))
  const points = [0, 1]
  for (const bad of [
    { velocity: 0 },
    { velocity: 1.1 },
    { pitch: 128 },
    { pitch: 0.5 },
    { start: -1 },
    { start: 181 },
    { duration: Infinity },
    { duration: 0 },
    { reverse: 'no' },
    { unpitched: 1 },
    { slice: -1 },
    { slice: 1 },
  ])
    await assert.rejects(renderPhrase(wave, points, [{ ...hit, ...bad }]))
  for (const settings of [
    { bpm: 0 },
    { root: '60' },
    { releaseMs: -1 },
    { attackMs: NaN },
    { mode: 'hold' },
    { bits: 8 },
  ])
    await assert.rejects(renderPhrase(wave, points, [hit], settings))
  await assert.rejects(renderPhrase(wave, points, Array(1025).fill(hit)), /1024/)
  await assert.rejects(
    renderPhrase(wave, points, [{ ...hit, pitch: 0 }], { mode: 'shot', root: 127 }),
    /90 seconds/,
  )
  const controller = new AbortController()
  const pending = renderPhrase(wave, points, [hit], {}, controller.signal)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  await assert.rejects(renderPhrase(wave, points, [hit], {}, controller.signal), { name: 'AbortError' })
})
