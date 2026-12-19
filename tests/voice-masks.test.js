import assert from 'node:assert/strict'
import { test } from 'node:test'
import { splitVoice } from '../src/voice-masks.js'

const energy = (samples) => samples.reduce((sum, x) => sum + x * x, 0)
const residual = (reference, observed) => reference.reduce((sum, x, i) => sum + (x - observed[i]) ** 2, 0)

// Independent source signals let us measure separation, not just reconstruction.
// A pitched hum changes every half second. Between changes alternate a lip pop
// with a broadband tongue sound while the hummed notes continue.
function example(rate, pitches = [220, 196, 277, 247]) {
  const voice = new Float32Array(rate * 2)
  const beat = new Float32Array(voice.length)
  let phase = 0
  let seed = 8273
  for (let i = 0; i < voice.length; i++) {
    const t = i / rate
    const u = t % 0.5
    phase += (2 * Math.PI * pitches[Math.floor(t * 2)] * (1 + 0.012 * Math.sin(33 * t))) / rate
    voice[i] =
      0.3 *
      (Math.sin(phase) + 0.34 * Math.sin(2 * phase) + 0.18 * Math.sin(3 * phase)) *
      Math.min(1, u / 0.025, (0.5 - u) / 0.015)
    seed = (seed * 16807) % 2147483647
    const age = (t + 0.09) % 0.25
    if (t < 0.1) continue
    beat[i] =
      (t + 0.09) % 0.5 < 0.25
        ? 0.5 * Math.sin(2 * Math.PI * (72 * age + (5 * age) / (age + 0.04))) * Math.exp(-age / 0.038)
        : 0.62 * ((2 * seed) / 2147483647 - 1) * Math.exp(-age / 0.025)
  }
  return { voice, beat, mix: voice.map((x, i) => x + beat[i]) }
}

function verifySplit(input, { tonal, percussion }) {
  assert.equal(tonal.length, input.length)
  assert.equal(percussion.length, input.length)
  for (const [c, original] of input.entries()) {
    assert.equal(tonal[c].length, original.length)
    assert.equal(percussion[c].length, original.length)
    assert.notEqual(tonal[c].buffer, original.buffer)
    assert.notEqual(percussion[c].buffer, original.buffer)
    let largest = 0
    for (let i = 0; i < original.length; i++)
      largest = Math.max(largest, Math.abs(original[i] - tonal[c][i] - percussion[c][i]))
    assert(largest < 1e-7, 'Sum is aligned sample-for-sample with the input')
  }
}

for (const rate of [8000, 44100, 48000, 96000]) {
  test('split overlapping hum, lip pops and noisy attacks at ' + rate + ' Hz', () => {
    const { voice, beat, mix } = example(rate)
    const untouched = mix.slice()
    const progress = []
    const parts = splitVoice([mix], rate, (value) => progress.push(value))
    assert.deepEqual(mix, untouched)
    assert.equal(progress[0], 0)
    assert.equal(progress.at(-1), 1)
    assert(progress.every((x, i) => !i || x >= progress[i - 1]))
    verifySplit([mix], parts)
    assert(residual(voice, parts.tonal[0]) < 0.03 * energy(voice), 'Tonal part follows the hum')
    assert(residual(beat, parts.percussion[0]) < 0.12 * energy(beat), 'Beat part follows the attacks')
  })
}

test('low hummed notes and their harmonics remain together without strong false percussion', () => {
  const { voice } = example(44100, [98, 131, 147, 165])
  const { percussion } = splitVoice([voice], 44100)
  assert(energy(percussion[0]) < 0.002 * energy(voice))
})

test('isolated mouth bursts do not become a strong melody', () => {
  const { beat } = example(48000)
  const { tonal } = splitVoice([beat], 48000)
  assert(energy(tonal[0]) < 0.02 * energy(beat))
})

test('linked mask retains opposite phases and does not alias or share output channels', () => {
  const { mix } = example(16000)
  const left = mix.subarray(53, mix.length - 37)
  const right = left.map((x) => -x)
  for (const pair of [
    [left, right],
    [left, left],
  ]) {
    const split = splitVoice(pair, 16000)
    verifySplit(pair, split)
    for (const [a, b] of [split.tonal, split.percussion]) {
      assert.notEqual(a.buffer, b.buffer)
      const compare = pair[0] === pair[1] ? a : a.map((x) => -x)
      assert(residual(compare, b) < 1e-9 * energy(a))
    }
  }
})

test('silent channel stays silent while first, middle and last impulses preserve their offsets', () => {
  const signal = new Float32Array(12007)
  for (const i of [0, 5107, 12006]) signal[i] = -0.85
  const silent = new Float32Array(signal.length)
  const split = splitVoice([silent, signal], 44100)
  verifySplit([silent, signal], split)
  assert.equal(energy(split.tonal[0]), 0)
  assert.equal(energy(split.percussion[0]), 0)
  assert.deepEqual(split.percussion[1], signal)
  const quiet = splitVoice([silent], 44100)
  assert.equal(energy(quiet.tonal[0]) + energy(quiet.percussion[0]), 0)
})

test('reject invalid PCM, channel shapes, rates and durations before producing stems', () => {
  const audio = new Float32Array(1200)
  assert.throws(() => splitVoice([], 8000), /aligned/)
  assert.throws(() => splitVoice([audio, audio.subarray(1)], 8000), /aligned/)
  assert.throws(() => splitVoice([audio, audio, audio], 8000), /aligned/)
  assert.throws(() => splitVoice([audio], Infinity), /rate|kHz/)
  assert.throws(() => splitVoice([audio.subarray(1)], 8000), /150 ms/)
  assert.throws(() => splitVoice([new Float32Array(2400001)], 8000), /300 seconds/)
  assert.doesNotThrow(() => splitVoice([audio], 8000))
  audio[42] = NaN
  assert.throws(() => splitVoice([audio], 8000), /Invalid/)
})
