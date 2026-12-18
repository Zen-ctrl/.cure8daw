import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanRecording, cleanNotes } from '../src/take-clean.js'

const wave = (t, f) => Math.sin(2 * Math.PI * f * t)
const pcm = (rate, seconds, sample) =>
  Float32Array.from({ length: rate * seconds }, (_, i) => sample(i / rate))

// Measure a whole number of cycles well away from the padded filter edges.
function tone(channel, rate, f, start, end) {
  let sin = 0,
    cos = 0
  for (let i = start * rate; i < end * rate; i++) {
    sin += channel[i] * wave(i / rate, f)
    cos += channel[i] * Math.cos((2 * Math.PI * f * i) / rate)
  }
  return { level: (2 * Math.hypot(sin, cos)) / ((end - start) * rate), phase: Math.atan2(cos, sin) }
}

test('rumble reduction preserves bass fundamentals and the phase of sustained instruments', () => {
  for (const rate of [8000, 44100, 48000, 192000]) {
    const dry = pcm(rate, 2, (t) => 0.05 + 0.06 * wave(t, 8) + 0.15 * wave(t, 41) + 0.25 * wave(t, 440))
    const {
      channels: [clean],
    } = cleanRecording([dry], rate)
    const measure = (hz) => tone(clean, rate, hz, 0.5, 1.5)
    const ref = measure(440)
    assert.ok(ref.level > 0.24)
    assert.ok(measure(8).level / 0.06 < (0.06 * ref.level) / 0.25)
    assert.ok(measure(41).level / 0.15 > (0.96 * ref.level) / 0.25)
    assert.ok(Math.abs(measure(41).phase) < 1e-5 && Math.abs(ref.phase) < 1e-5)
  }
})

test('room tone recedes in the gaps without gating to silence or losing the note attack', () => {
  const rate = 48000
  const dry = pcm(rate, 3, (t) => 0.002 * wave(t, 1230) + (t >= 1 && t < 2 ? 0.2 * wave(t, 500) : 0))
  const original = dry.slice()
  const {
    channels: [clean],
  } = cleanRecording([dry], rate)
  assert.notEqual(dry.buffer, clean.buffer)
  assert.deepEqual(dry, original)
  for (const [from, to] of [
    [0.2, 0.8],
    [2.6, 3],
  ]) {
    const noise = tone(clean, rate, 1230, from, to).level
    assert.ok(noise > 0.0002 && noise < 0.001)
  }
  assert.ok(tone(clean, rate, 500, 1, 1.1).level > 0.19)
  assert.ok(tone(clean, rate, 500, 1.2, 1.8).level > 0.19)
})

test('stereo cleanup retains alignment, polarity and balance on a transient, even on the last partial block', () => {
  for (const rate of [44100, 48000]) {
    const left = new Float32Array(2 * rate + 53)
    left[rate] = 1
    left[left.length - 27] = -0.7
    const right = left.map((x) => -x * 0.5)
    const {
      channels: [a, b],
      peak,
    } = cleanRecording([left, right], rate)
    assert.equal(a.length, left.length)
    assert.equal(b.length, right.length)
    assert.equal(a.indexOf(peak), rate)
    assert.ok(peak > 0.84 && peak < 0.9)
    assert.ok(a[a.length - 27] < -0.5)
    for (let i = 0; i < a.length; i++) {
      assert.ok(Math.abs(a[i]) <= peak && Math.abs(b[i]) <= peak)
      assert.ok(Math.abs(a[i] * 0.5 + b[i]) < 1e-7)
    }
    const reused = cleanRecording([left, right], rate, { inPlace: true })
    assert.equal(reused.channels[0], left)
    assert.deepEqual(reused.channels, [a, b])
  }
})

test('silence, DC, a single sample and invalid mic data', () => {
  for (const samples of [new Float32Array(1), new Float32Array(44101), new Float32Array(1234).fill(0.4)]) {
    const {
      channels: [out],
      peak,
    } = cleanRecording([samples], 44100)
    assert.equal(out.length, samples.length)
    assert.equal(peak, 0)
  }
  assert.throws(() => cleanRecording([new Float32Array(10)], 0), /sample rate/)
  assert.throws(() => cleanRecording([new Float32Array(0)], 44100), /aligned/)
  assert.throws(() => cleanRecording([new Float32Array(10), new Float32Array(11)], 44100), /aligned/)
  assert.throws(() => cleanRecording([Float32Array.of(0, NaN, 1)], 44100), /sample/)
})

const note = (pitch, start, duration, velocity = 0.65) => Object.freeze({ pitch, start, duration, velocity })
const config = { bpm: 120, duration: 4, grid: 0 }
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8)

test('cleans a brief pitch glitch in a sustained chord and preserves the first interpretation', () => {
  const raw = Object.freeze([
    note(60, 0.54, 0.46),
    note(60, 0, 0.5),
    note(61, 0.5, 0.04, 0.2),
    note(64, 0, 1),
  ])
  const tidy = cleanNotes(raw, config)
  assert.deepEqual(tidy, [note(60, 0, 1), note(64, 0, 1)])
  assert.notEqual(tidy[1], raw[3])
  assert.equal(raw.length, 4)
  assert.equal(raw[1].duration, 0.5)
})

test('keeps adjacent repeated notes, accented attacks and intentional rests', () => {
  const raw = [note(60, 0, 0.5), note(60, 0.5, 0.47), note(60, 1, 0.45, 0.95), note(60, 1.6, 0.4)]
  const tidy = cleanNotes(raw, config)
  assert.equal(tidy.length, raw.length)
  for (let i = 0; i < raw.length; i++) {
    close(tidy[i].start, raw[i].start)
    close(tidy[i].duration, raw[i].duration)
    assert.equal(tidy[i].velocity, raw[i].velocity)
  }
})

test('the drum pass keeps short hits and does not join adjacent hits across tiny gaps', () => {
  const notes = [note(36, 0, 0.04), note(42, 0, 0.11), note(42, 0.13, 0.11)]
  const hits = cleanNotes(notes, { ...config, mode: 'drums' })
  assert.deepEqual(
    hits.map((n) => n.pitch),
    [36, 42, 42],
  )
})

test('gentle grid nudging preserves chord alignment, legato and the end of a take', () => {
  const raw = [note(60, 0.27, 0.46), note(67, 0.27, 0.46), note(62, 0.73, 4)]
  const [a, b, c] = cleanNotes(raw, { bpm: 120, duration: 2 })
  assert.ok(a.start > 0.25 && a.start < 0.27)
  close(a.start, b.start)
  close(a.duration, b.duration)
  close(a.start + a.duration, c.start)
  assert.ok(c.start > 0.73 && c.start < 0.75)
  close(c.start + c.duration, 2)
  const free = cleanNotes(raw, { ...config, duration: 2 })
  close(free[0].start, 0.27)
  close(free[2].start, 0.73)
})

test('deduplicates identical pitches, trims overlaps, clips to the take and ignores impossible hits', () => {
  const raw = [
    note(60, 0, 0.8),
    note(60, 0, 0.45, 0.9),
    note(60, 0.63, 0.5),
    note(67, 3.8, 0.7),
    note(68, 4, 0.3),
    note(300, 0, 2),
    note(65, NaN, 2),
  ]
  const [a, b, c, ...tail] = cleanNotes(raw, config)
  assert.equal(a.velocity, 0.9)
  close(a.start + a.duration, b.start)
  close(b.start, 0.63)
  close(c.start + c.duration, 4)
  assert.deepEqual(tail, [])
  assert.deepEqual(cleanNotes([], config), [])
  assert.throws(() => cleanNotes(raw, { ...config, grid: -1 }), /grid/)
  assert.throws(() => cleanNotes(raw, { ...config, bpm: 0 }), /tempo/)
})

test('a fast series of even reattacks remains separate despite tiny rests', () => {
  const raw = Array.from({ length: 12 }, (_, i) => note(60, i * 0.25, 0.2))
  const tidy = cleanNotes(raw, config)
  assert.equal(tidy.length, raw.length)
  for (let i = 0; i < raw.length; i++) close(tidy[i].start, raw[i].start)
})

test('a duplicated mono input cannot be filtered twice in place', () => {
  const mono = pcm(8000, 0.5, (t) => 0.25 * wave(t, 330))
  const ref = cleanRecording([mono], 8000)
  const other = cleanRecording([mono, mono], 8000, { inPlace: true })
  assert.deepEqual(other.channels, [ref.channels[0], ref.channels[0]])
  assert.notEqual(other.channels[0].buffer, other.channels[1].buffer)
})
