import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PitchTracker } from '../src/take-pitch.js'

// Reference tones, unquantized note boundaries, and repeatable noise.
function pcm(rate, phrase, o = {}) {
  const out = new Int16Array(Math.round(rate * phrase.reduce((s, x) => s + x[1], 0)) * 2)
  let index = 0,
    phase = 0,
    seed = 99
  for (const [pitch, sec, amplitude = 0.5] of phrase) {
    for (let j = 0; j < Math.round(rate * sec); j++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const t = j / rate,
        midi = pitch + (o.vibrato || 0) * Math.sin(Math.PI * 2 * 5 * t + (o.phase || 0))
      const level = amplitude * Math.exp(-(o.decay || 0) * t)
      phase += (Math.PI * 2 * 440 * Math.pow(2, (midi - 69) / 12)) / rate
      let sample =
        (pitch
          ? Math.sin(phase) + (o.harm || 0) * Math.sin(2 * phase) + (o.harm3 || 0) * Math.sin(3 * phase)
          : 0) *
          level +
        (seed / 2 ** 32 - 0.5) * (o.noise || 0)
      const pcm = Math.max(-32767, Math.min(32767, Math.round(sample * 32767)))
      out[index++] = pcm * (o.left ?? 1)
      out[index++] = pcm * (o.right ?? 1)
    }
  }
  return out
}

function take(phrase, options = {}, rate = 44100) {
  const p = new PitchTracker(rate, 60)
  p.push(pcm(rate, phrase, options))
  return p.finish()
}
const pitches = ({ notes }) => notes.map((n) => n.pitch)

test('live tuner shows the held note and cents before the performance ends', () => {
  const rate = 48000
  const p = new PitchTracker(rate, 120)
  const first = p.push(pcm(rate, [[69.17, 0.095]]))
  assert.equal(first.pitch, 69)
  assert.ok(Math.abs(first.cents - 17) <= 2)
  assert.equal(first.count, 1)
  assert.equal(first.notes[0].pitch, 69)
  const second = p.push(pcm(rate, [[72, 0.2]]))
  assert.equal(second.pitch, 72)
  assert.deepEqual(pitches(second), [69, 72])
  const gap = p.push(pcm(rate, [[0, 0.15]]))
  assert.equal(gap.pitch, null)
  assert.equal(gap.cents, 0)
  assert.equal(first.count, 1)
  assert.deepEqual(pitches(first), [69])
})

test('microphone chunking preserves sample timing and the original stereo bytes', () => {
  const rate = 44100
  const samples = pcm(rate, [
    [0, 0.13],
    [60, 0.321],
    [62, 0.221],
    [64, 0.3],
    [0, 0.25],
    [64, 0.307],
  ])
  const original = samples.slice()
  const tracker = new PitchTracker(rate, 112.5)
  const reference = new PitchTracker(rate, 112.5)
  reference.push(samples)
  let i = 0
  while (i < samples.length) {
    const end = i + (i % 4130) + 16
    tracker.push(samples.subarray(i, end))
    i = end
  }
  const result = tracker.finish()
  assert.deepEqual(samples, original)
  assert.deepEqual(result, reference.finish())
  assert.deepEqual(pitches(result), [60, 62, 64, 64])
  for (const [j, n] of result.notes.entries()) {
    assert.ok(Math.abs(n.start - ([0.13, 0.451, 0.672, 1.222][j] * 112.5) / 60) < 0.04)
    assert.ok(n.velocity > 0 && n.velocity <= 1)
    assert.ok(n.duration > 0)
    if (j) assert.ok(result.notes[j - 1].start + result.notes[j - 1].duration <= n.start + 1e-9)
  }
  const last = result.notes.at(-1)
  assert.ok(last.start + last.duration <= ((samples.length / 2 / rate) * 112.5) / 60 + 1e-9)
  assert.deepEqual(tracker.finish(), result)
  assert.throws(() => tracker.push(samples), /finished/)
})

test('legato semitones survive expressive vibrato without spurious extra notes', () => {
  for (const phase of [0, 1, 2, 3, 4, 5]) {
    const result = take(
      [
        [64, 0.7],
        [65, 0.8],
        [67, 0.8],
      ],
      { vibrato: 0.62, phase },
    )
    assert.deepEqual(pitches(result), [64, 65, 67])
    assert.equal(result.guess, 'voice')
  }
})

test('a rapid sung slide settles on the new pitch without adding intermediate notes', () => {
  const rate = 44100
  const frames = new Int16Array(rate * 4)
  let phase = 0
  for (let i = 0; i < frames.length / 2; i++) {
    const t = i / rate
    const pitch = 60 + 7 * Math.max(0, Math.min(1, (t - 0.75) / 0.1)) + 0.31 * Math.sin(2 * Math.PI * 5 * t)
    phase += (2 * Math.PI * 440 * 2 ** ((pitch - 69) / 12)) / rate
    frames[i * 2] = frames[i * 2 + 1] = 12000 * Math.sin(phase)
  }
  const p = new PitchTracker(rate, 120)
  p.push(frames)
  assert.deepEqual(pitches(p.finish()), [60, 67])
})

test('separated and freshly attacked repeated notes retrigger', () => {
  assert.deepEqual(
    pitches(
      take(
        [
          [60, 0.2],
          [60, 0.2],
          [60, 0.2],
        ],
        { decay: 12 },
      ),
    ),
    [60, 60, 60],
  )
  const separated = take([
    [69, 0.3],
    [0, 0.1],
    [69, 0.3],
    [0, 0.5],
  ])
  assert.deepEqual(pitches(separated), [69, 69])
  assert.ok(separated.notes[0].duration < 0.32)
  assert.ok(separated.notes[1].start > 0.38)
})

test('dominant overtone, modest noise, opposite polarity and single-channel inputs', () => {
  for (const rate of [8000, 44100, 48000, 96000, 192000]) {
    const phrase = [
      [60, 0.4],
      [72, 0.5],
      [67, 0.8],
    ]
    assert.deepEqual(
      pitches(take(phrase, { harm: 1.8, harm3: 0.25, noise: 0.08, right: -1 }, rate)),
      [60, 72, 67],
    )
    assert.deepEqual(pitches(take(phrase, { left: 0 }, rate)), [60, 72, 67])
  }
})

test('bass through high strings, no duplicate attacks from slow waveforms', () => {
  const line = [23, 24, 28, 31, 35, 40, 42, 49, 52, 53, 55, 60, 62, 64, 67, 69, 72, 77, 81, 84, 88, 93, 95]
  for (const rate of [44100, 48000])
    assert.deepEqual(
      pitches(
        take(
          line.map((n) => [n, 0.3]),
          {},
          rate,
        ),
      ),
      line,
    )
})

test('live snapshots are bounded and finish returns the complete melody', () => {
  const notes = Array.from({ length: 70 }, (_, i) => [60 + (i % 7), 0.13])
  const p = new PitchTracker(48000, 90)
  const snapshot = p.push(pcm(48000, notes))
  assert.equal(snapshot.count, 70)
  assert.equal(snapshot.notes.length, 32)
  assert.deepEqual(
    pitches(snapshot),
    notes.slice(-32).map((n) => n[0]),
  )
  snapshot.notes[0].pitch = 4
  assert.deepEqual(
    pitches(p.finish()),
    notes.map((n) => n[0]),
  )
})

test('silence, DC, unpitched noise, very short transients and empty takes return no notes', () => {
  for (const frames of [
    new Int16Array(),
    new Int16Array(30000).fill(10000),
    pcm(48000, [[0, 2]], { noise: 1 }),
    pcm(48000, [
      [60, 0.01],
      [0, 0.2],
      [60, 0.02],
      [0, 0.7],
    ]),
  ]) {
    const p = new PitchTracker(48000, 120)
    p.push(frames)
    const r = p.finish()
    assert.deepEqual(r.notes, [])
    assert.equal(r.guess, 'unknown')
    assert.equal(r.confidence, 0)
  }
})

test('instrument hints respond to range, attacks, sustain and brightness, and allow uncertainty', () => {
  for (const [expected, phrase, options] of [
    ['unknown', [[69, 1]], {}],
    ['unknown', [[69.32, 1]], {}],
    [
      'bassTab',
      [
        [28, 0.8],
        [33, 0.6],
      ],
      {},
    ],
    [
      'guitar',
      [
        [60, 0.6],
        [64, 0.6],
        [67, 0.6],
      ],
      { decay: 4, harm: 0.3 },
    ],
    [
      'piano',
      [
        [48, 0.6],
        [64, 0.6],
        [84, 0.6],
      ],
      { decay: 4, harm: 0.3 },
    ],
    [
      'altoSax',
      [
        [60, 1.4],
        [62, 1.4],
      ],
      { harm: 0.75, harm3: 1 },
    ],
  ]) {
    const r = take(phrase, options)
    assert.equal(r.guess, expected)
    assert.ok(r.reason.length > 5)
    assert.ok(r.confidence >= 0 && r.confidence < 0.8)
  }
  const p = new PitchTracker(44100, 120)
  for (let i = 0; i < 5; i++) {
    p.push(pcm(44100, [[0, 0.06]], { noise: 0.8 }))
    p.push(pcm(44100, [[0, 0.34]]))
  }
  const result = p.finish()
  assert.equal(result.guess, 'kit')
  assert.equal(result.count, 0)
})

test('vocal envelopes separate repeated syllables without a silence threshold crossing', () => {
  const rate = 48000
  for (const gap of [0, 0.01, 0.02, 0.04]) {
    const len = Math.round((0.35 + gap) * rate)
    const samples = new Int16Array(2 * 5 * len)
    for (let i = 0; i < samples.length / 2; i++) {
      const t = (i % len) / rate
      const envelope = Math.max(0, Math.min(1, t / 0.02, (0.35 - t) / 0.02))
      const phase = (2 * Math.PI * 261.626 * i) / rate
      const signal = envelope * (Math.sin(phase) + 0.5 * Math.sin(phase * 2))
      samples[2 * i] = samples[2 * i + 1] = Math.round(
        5400 * signal + 80 * Math.sin((i * 2 * Math.PI * 60) / rate),
      )
    }
    const tracker = new PitchTracker(rate, 60, { voice: true })
    tracker.push(samples)
    const take = tracker.finish()
    assert.deepEqual(pitches(take), [60, 60, 60, 60, 60])
    for (let i = 0; i < 5; i++) assert.ok(Math.abs(take.notes[i].start - i * (0.35 + gap)) < 0.04)
  }
})

test('steady mode tolerates wide vibrato while fast mode captures a short melody', () => {
  const rate = 48000
  const tracker = new PitchTracker(rate, 60, { response: 'steady', voice: true })
  tracker.push(pcm(rate, [[60, 1.4]], { vibrato: 0.8 }))
  assert.deepEqual(pitches(tracker.finish()), [60])
  const fast = new PitchTracker(rate, 60, { response: 'fast', voice: true })
  const line = [60, 62, 64, 65, 67, 69, 71, 72]
  fast.push(
    pcm(
      rate,
      line.map((n) => [n, 0.09]),
      { harm: 0.45 },
    ),
  )
  assert.deepEqual(pitches(fast.finish()), line)
})

test('short overtone bursts are ignored while a sustained octave survives', () => {
  const p = new PitchTracker(48000, 60, { voice: true })
  p.push(
    pcm(48000, [
      [57, 0.25],
      [69, 0.04],
      [57, 0.3],
      [69, 0.4],
    ]),
  )
  assert.deepEqual(pitches(p.finish()), [57, 69])
})

test('invalid stream settings fail explicitly', () => {
  assert.throws(() => new PitchTracker(0, 120), /sample rate/)
  assert.throws(() => new PitchTracker(48000, NaN), /tempo/)
  const p = new PitchTracker(48000, 120)
  assert.throws(() => p.push(new Int16Array(5)), /stereo/)
  assert.throws(() => p.push(new Float32Array(6)), /16-bit/)
})
