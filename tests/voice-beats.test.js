import test from 'node:test'
import assert from 'node:assert/strict'
import { detectBeats } from '../src/voice-beats.js'
import { splitVoice } from '../src/voice-masks.js'

function recording(rate, length = 2) {
  const pcm = new Float32Array(Math.round(rate * length))
  let seed = 235
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1
  function add(at, duration, sample) {
    const offset = Math.round(at * rate)
    for (let j = 0; j < rate * duration && j + offset < pcm.length; j++) pcm[j + offset] += sample(j / rate)
  }
  function pop(at, level = 0.7) {
    add(
      at,
      0.18,
      (t) =>
        level *
        (Math.sin(370 * t + 21 * (1 - Math.exp(-38 * t))) * Math.exp(-18 * t) +
          0.25 * rand() * Math.exp(-280 * t)),
    )
  }
  function snare(at) {
    add(at, 0.13, (t) => (0.3 * Math.sin(1200 * t) + 0.6 * rand()) * Math.exp(-20 * t))
  }
  function hat(at, level = 0.23) {
    let prev = 0
    add(at, 0.085, (t) => {
      const x = rand()
      const y = x - prev
      prev = x
      return y * level * Math.exp(-55 * t)
    })
  }
  function detect(options = {}) {
    return detectBeats([pcm], rate, {
      bpm: 120,
      duration: 2 * length,
      ...options,
    })
  }
  return { pcm, rand, add, pop, snare, hat, detect }
}

for (const rate of [8000, 16000, 44100, 48000, 96000]) {
  test('Mouth pops, pf snares, hissing hats and dynamics at ' + rate, () => {
    const { pcm, pop, snare, hat, detect } = recording(rate)
    pop(0)
    hat(0.26)
    snare(0.5)
    pop(0.75, 0.2)
    hat(0.9)
    snare(1)
    hat(1.22, 0.1)
    const original = pcm.slice()
    const hits = detect()
    assert.deepEqual(
      hits.map((n) => n.pitch),
      [36, 42, 38, 36, 42, 38, 42],
    )
    ;[0, 0.52, 1, 1.5, 1.8, 2, 2.44].forEach((beat, i) => assert.ok(Math.abs(hits[i].start - beat) < 0.015))
    assert.ok(hits[0].velocity > hits[3].velocity)
    assert.ok(hits[1].velocity > hits[6].velocity)
    assert.deepEqual(pcm, original)
    const against = pcm.map((x) => -x)
    assert.deepEqual(detectBeats([pcm, against], rate, { bpm: 120, duration: 4 }), hits)
    assert.deepEqual(detectBeats([pcm.map(() => 0), against], rate, { bpm: 120, duration: 4 }), hits)
  })
}
test('Sustained voice, brief pitched bleed, silence and isolated impulses are not beats', () => {
  for (const rate of [8000, 44100, 96000]) {
    const { pcm, add, detect, rand } = recording(rate)
    assert.deepEqual(detect(), [])
    pcm[3] = 1
    add(0, 2, () => rand() * 0.0003)
    add(0.1, 0.36, (t) => 0.15 * Math.sin(Math.PI * 2 * 110 * t))
    add(0.6, 0.18, (t) => 0.1 * Math.sin(Math.PI * 2 * 220 * t))
    add(1, 0.04, (t) => 0.04 * Math.sin(Math.PI * 2 * 260 * t) * Math.exp(-30 * t))
    add(1.26, 0.06, (t) => 0.15 * Math.sin(Math.PI * 2 * 440 * t))
    assert.deepEqual(detect(), [])
  }
})
test('Beatbox only recovers lip pops above the bass range and longer open hats', () => {
  for (const rate of [16000, 44100, 48000, 96000]) {
    const { add, rand, detect } = recording(rate, 1)
    add(0.1, 1 / 6, (t) => {
      const pop = 0.22 * Math.sin(2 * Math.PI * (300 - 400 * t) * t)
      const overtone = 0.09 * Math.sin(2 * Math.PI * 480 * t)
      return (pop + overtone) * Math.exp(-12 * t) + 0.34 * rand() * Math.exp(-110 * t)
    })
    add(0.55, 1 / 6, (t) => 0.19 * rand() * Math.max(0, Math.min(1, t * 200, (0.135 - t) * 60)))
    const notes = detect()
    assert.deepEqual(notes.map((n) => n.pitch), [36, 42])
    assert.ok(Math.abs(notes[0].start - 0.2) < 0.015)
    assert.ok(Math.abs(notes[1].start - 1.1) < 0.015)
  }
})
test('Quantized repeats, attack strength and clip edge', () => {
  const { hat, pop, detect } = recording(48000)
  pop(0.25)
  hat(0.71)
  hat(0.79, 0.09)
  pop(1.95)
  const notes = detect({ grid: 0.25 })
  assert.deepEqual(
    notes.map((n) => [n.pitch, n.start]),
    [
      [36, 0.5],
      [42, 1.5],
    ],
  )
  assert.ok(detect().every((n) => n.start + n.duration <= 4 && n.velocity > 0 && n.velocity <= 1))
})
test('Sensitivity recovers quieter attacks and validation rejects unusable inputs', () => {
  const { pop, detect, pcm } = recording(44100)
  pop(0.2)
  pop(1.2, 0.017)
  assert.equal(detect({ sensitivity: 0.5 }).length, 1)
  assert.equal(detect({ sensitivity: 2 }).length, 2)
  assert.throws(() => detect({ grid: -1 }))
  pcm[0] = NaN
  assert.throws(() => detect())
})
test('The percussion mask follows the beat, not the changes in the hummed line', () => {
  for (const rate of [16000, 44100, 48000]) {
    const { pcm, add, pop, hat, snare } = recording(rate, 4)
    for (const [i, pitch] of [53, 56, 60, 63, 61, 60, 58, 53].entries()) {
      const hz = 440 * 2 ** ((pitch - 69) / 12)
      add(i / 2, 0.48, (t) => {
        const phase = 2 * Math.PI * hz * t + 0.2 * Math.sin(32 * t)
        const envelope = Math.min(1, t / 0.015, (0.48 - t) / 0.015)
        return 0.2 * envelope * (Math.sin(phase) + 0.4 * Math.sin(2 * phase) + 0.1 * Math.sin(3 * phase))
      })
    }
    const extract = () => {
      const { tonal, percussion } = splitVoice([pcm], rate)
      return detectBeats(percussion, rate, { bpm: 120, duration: 8, tonal })
    }
    assert.deepEqual(extract(), [])
    // Only the first half has percussion. Notes continue for two seconds.
    for (const second of [0, 1]) {
      pop(second)
      hat(second + 0.25)
      snare(second + 0.5)
      hat(second + 0.75)
    }
    const hits = extract()
    assert.deepEqual(
      hits.map((n) => n.pitch),
      [36, 42, 38, 42, 36, 42, 38, 42],
    )
    hits.forEach((n, i) => assert.ok(Math.abs(n.start - i * 0.5) < 0.045))
  }
})
test('Steady noise, malformed channel layouts and sample rate limits', () => {
  const { pcm, rand, add, detect } = recording(16000, 4)
  add(0, 4, () => rand() * 0.02)
  assert.deepEqual(detect(), [])
  const options = { bpm: 120, duration: 8 }
  assert.throws(() => detectBeats([pcm], 7999, options))
  assert.throws(() => detectBeats([pcm], 96001, options))
  assert.throws(() => detectBeats([pcm, pcm.subarray(1)], 16000, options))
  assert.throws(() => detectBeats([pcm], 16000, { ...options, tonal: [pcm.subarray(1)] }))
})
test('Five minutes of stereo keeps the last beat on time', () => {
  const { pcm, pop, hat, snare } = recording(16000, 300)
  for (let s = 0; s < 300; s++) {
    pop(s)
    hat(s + 0.25)
    snare(s + 0.5)
    hat(s + 0.75)
  }
  const hits = detectBeats([pcm, pcm.slice()], 16000, {
    bpm: 120,
    duration: 600,
  })
  assert.equal(hits.length, 1200)
  assert.equal(hits.at(-1).start, 599.5)
})
