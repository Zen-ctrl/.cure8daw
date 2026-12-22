import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matchSlices } from '../src/phrase-match.js'

// A shuffled kit and a weaker imitation with different levels, tuning,
// delays, material, attack lengths and decay. No device or recorded audio.
function build(hz, list, guide = false, scale = 1) {
  let seed = guide ? 731 : 3435
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1
  const length = Math.round(list.length * hz * 0.3),
    pcm = new Float32Array(length)
  let prev = 0
  for (const [j, key] of list.entries()) {
    const delay = guide ? 0.01 : j * 0.003
    const start = Math.round((0.3 * j + delay) * hz)
    for (let k = 0; k < 0.22 * hz; k++) {
      const t = k / hz
      const next = rand()
      const hit = {
        kick: guide
          ? Math.sin(370 * t + 21 * (1 - Math.exp(-38 * t))) * Math.exp(-18 * t) +
            0.25 * next * Math.exp(-280 * t)
          : Math.sin(320 * t + 14 * (1 - Math.exp(-50 * t))) * Math.exp(-10 * t),
        snare: guide
          ? (0.3 * Math.sin(1200 * t) + 0.6 * next) * Math.exp(-20 * t)
          : (0.6 * Math.sin(1160 * t) + 0.45 * next) * Math.exp(-16 * t),
        hat: guide ? (next - prev) * Math.exp(-55 * t) : (next - prev) * Math.exp(-30 * t),
      }[key]
      pcm[start + k] = hit * 0.55 * scale
      prev = next
    }
  }
  return { numberOfChannels: 1, sampleRate: hz, length, getChannelData: () => pcm }
}
const keys = ['kick', 'snare', 'hat']
const phrase = {
  events: keys.map((key, i) => ({
    slice: i,
    pitch: [36, 38, 42][i],
    start: i * 0.6,
    duration: i === 2 ? 0.11 : 0.24,
    unpitched: true,
    velocity: 0.72,
    reverse: false,
  })),
  bass: [{ pitch: 35 }],
  drums: [{ pitch: 36 }],
}
const slices = ['hat', 'kick', 'snare']
const opts = { root: 60, bpm: 120 }
const edges = [0, 0.3, 0.6, 0.9]

test('mouth sounds select the matching shuffled drums rather than the first three pads', async () => {
  const before = structuredClone(phrase)
  for (const [guideRate, soundRate] of [
    [44100, 48000],
    [16000, 96000],
    [96000, 8000],
  ]) {
    const guide = build(guideRate, keys, true, 0.045)
    const sound = build(soundRate, slices)
    const left = sound.getChannelData(),
      right = left.map((x) => -x)
    const stereo = { ...sound, numberOfChannels: 2, getChannelData: (i) => (i ? right : left) }
    const original = [left.slice(), right.slice(), guide.getChannelData().slice()]
    const match = await matchSlices(phrase, guide, stereo, edges, opts)
    assert.deepEqual(
      match.events.map((n) => n.slice),
      [1, 2, 0],
    )
    assert.deepEqual(match, {
      ...before,
      events: before.events.map((n, i) => ({ ...n, slice: [1, 2, 0][i] })),
    })
    assert.deepEqual([left, right, guide.getChannelData()], original)
    assert.deepEqual(phrase, before)
  }
})

function tones(keys) {
  const pcm = new Float32Array(keys.length * 4000)
  for (const [i, [hz, fall = 0]] of keys.entries())
    for (let j = 0; j < 4000; j++)
      pcm[4000 * i + j] = 0.5 * Math.sin((2 * Math.PI * hz * j) / 16000) * Math.exp((-fall * j) / 16000)
  return { length: pcm.length, sampleRate: 16000, numberOfChannels: 1, getChannelData: () => pcm }
}
const melody = {
  events: [{ start: 0, duration: 0.5, pitch: 69, velocity: 0.7, slice: 0, unpitched: false, reverse: false }],
  bass: [],
  drums: [],
}
const cuts = [0, 0.25, 0.5]

test('takes the source root, reverse playback and attack envelope into account', async () => {
  const guide = tones([[440]])
  const source = tones([[440], [220]])
  const changed = await matchSlices(melody, guide, source, cuts, { ...opts, root: 57 })
  assert.equal(changed.events[0].slice, 1)
  assert.equal((await matchSlices(changed, guide, source, cuts, { ...opts, root: 69 })).events[0].slice, 0)

  const pluck = tones([[440, 38]])
  const twin = tones([
    [440, 38],
    [440, 38],
  ])
  twin.getChannelData().subarray(4000).reverse()
  const reversed = { ...melody, events: [{ ...melody.events[0], reverse: true }] }
  const matched = await matchSlices(reversed, pluck, twin, cuts, { ...opts, root: 69 })
  assert.deepEqual(matched.events, [{ ...reversed.events[0], slice: 1 }])
})

test('silent slices are ignored, and silence, equal candidates and guide gaps keep the existing assignment', async () => {
  const voice = tones([[440]])
  const source = tones([[0], [440]])
  const options = { root: 69, bpm: 120 }
  const match = await matchSlices(melody, voice, source, cuts, options)
  assert.equal(match.events[0].slice, 1)
  assert.deepEqual(await matchSlices(melody, tones([[0]]), source, cuts, options), melody)
  assert.deepEqual(await matchSlices(match, voice, tones([[440], [440]]), cuts, options), match)
  const later = { ...melody, events: [{ ...melody.events[0], start: 1 }] }
  assert.deepEqual(await matchSlices(later, voice, source, cuts, options), later)
})

test('cancel before starting or between batches without mutating any events', async () => {
  const dense = { ...melody, events: Array.from({ length: 1024 }, () => ({ ...melody.events[0] })) }
  const snapshot = structuredClone(dense)
  const run = (signal) => matchSlices(dense, tones([[440]]), tones([[0], [220]]), cuts, opts, signal)
  await assert.rejects(run(AbortSignal.abort()), { name: 'AbortError' })
  const controller = new AbortController()
  const pending = run(controller.signal)
  setTimeout(() => controller.abort(), 0)
  await assert.rejects(pending, { name: 'AbortError' })
  assert.deepEqual(dense, snapshot)
})

test('invalid boundaries, event times and nonfinite samples fail before a replacement is returned', async () => {
  const voice = tones([[440]])
  const source = tones([[220], [440]])
  await assert.rejects(matchSlices(melody, voice, source, [0, 0, 0.5], opts), /boundaries/)
  await assert.rejects(matchSlices(melody, voice, source, [0, NaN, 0.5], opts), /boundaries/)
  const invalid = { ...melody, events: [{ ...melody.events[0], start: NaN }] }
  await assert.rejects(matchSlices(invalid, voice, source, cuts, opts), /timing/)
  source.getChannelData()[42] = NaN
  await assert.rejects(matchSlices(melody, voice, source, cuts, opts), /samples/)
})
