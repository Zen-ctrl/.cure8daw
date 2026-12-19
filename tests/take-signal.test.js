import assert from 'node:assert/strict'
import test from 'node:test'
import { PitchTracker } from '../src/take-pitch.js'

const rate = 48000
const pitches = ({ notes }) => notes.map((n) => n.pitch)
const voice = (response = 'balanced') => new PitchTracker(rate, 60, { voice: true, response })

// Phase-continuous syllables. Integrate instantaneous frequency so both
// vibrato and slides have a known pitch even during fast motion.
function sing(line, options = {}) {
  const {
    duration = 0.25,
    vibrato = 0,
    phase = 0,
    slide = 0,
    ramp = 0,
    harmonics = [1, 0.45, 0.34, 0.2, 0.16],
  } = options
  const length = Math.round(rate * duration)
  const data = new Int16Array(2 * length * line.length)
  let angle = 0
  for (let i = 0; i < data.length / 2; i++) {
    const n = Math.floor(i / length)
    const t = (i % length) / rate
    let midi = line[n] + vibrato * Math.sin((10 * Math.PI * i) / rate + phase)
    if (n && t < slide) midi += (line[n - 1] - line[n]) * (1 - t / slide)
    angle += (2 * Math.PI * 440 * 2 ** ((midi - 69) / 12)) / rate
    let y = 0
    for (let j = 0; j < harmonics.length; j++) y += harmonics[j] * Math.sin((j + 1) * angle + 0.31 * j)
    const envelope = ramp ? Math.min(1, t / ramp, (duration - t) / ramp) : 1
    data[i * 2] = data[i * 2 + 1] = Math.round(8000 * y * envelope)
  }
  return data
}

test('live vocal lock takes two hops of look-ahead and preserves the partial final block', () => {
  const data = sing([60.21], { duration: 0.237, ramp: 0.012 })
  for (const [mode, ms] of [
    ['fast', 50],
    ['balanced', 60],
    ['steady', 80],
  ]) {
    const live = voice(mode)
    const cut = (2 * rate * ms) / 1000
    const snap = live.push(data.subarray(0, cut))
    assert.equal(snap.pitch, 60)
    assert.ok(Math.abs(snap.cents - 21) <= 2)
    for (let i = cut; i < data.length; i += 254) live.push(data.subarray(i, i + 254))
    const whole = voice(mode)
    whole.push(data)
    const result = live.finish()
    assert.deepEqual(result, whole.finish())
    assert.equal(result.notes[0].start, 0)
    assert.ok(Math.abs(result.notes[0].duration - 0.237) < 1e-6)
  }
})

test('wide vibrato stays on one sung note while the live tuner follows both crests', () => {
  for (const phase of [0, 1, 2, 3, 4, 5]) {
    const data = sing([60], { duration: 0.55, vibrato: 0.9, phase })
    const p = voice()
    const cents = []
    for (let i = 0; i < data.length; i += 960) {
      const snap = p.push(data.subarray(i, i + 960))
      if (i > data.length / 2 && snap.pitch === 60) cents.push(snap.cents)
    }
    assert.deepEqual(pitches(p.finish()), [60])
    assert.ok(Math.max(...cents) > 80 && Math.min(...cents) < -80)
  }
})

test('rapid sung slides skip passing pitches while short chromatic steps survive', () => {
  const line = [60, 62, 64, 62, 60]
  for (const phase of [0, 1, 2, 3, 4, 5]) {
    const p = voice()
    p.push(sing(line, { vibrato: 0.3, slide: 0.08, ramp: 0.012, phase }))
    assert.deepEqual(pitches(p.finish()), line)
  }
  const steps = [60, 61, 62, 61, 60]
  for (const response of ['balanced', 'fast']) {
    const p = voice(response)
    p.push(sing(steps, { duration: 0.07, vibrato: 0.1 }))
    assert.deepEqual(pitches(p.finish()), steps)
  }
})

test('weak odd harmonics recover the fundamental without halving bright high notes', () => {
  for (const [line, harmonics] of [
    [
      [60, 62, 64, 66, 68, 70],
      [0.09, 1, 0.04, 0.3],
    ],
    [
      [60, 62, 64, 65, 67],
      [0.1, 0.15, 0.9, 0.03, 0.07, 0.4],
    ],
    [
      [72, 74, 76, 77, 79, 81, 83, 84],
      [1, 0.55, 0.45, 0.3, 0.24, 0.14],
    ],
  ]) {
    const p = voice()
    p.push(sing(line, { duration: 0.34, harmonics, vibrato: 0.3 }))
    const result = p.finish()
    assert.deepEqual(pitches(result), line)
    for (const [i, note] of result.notes.entries()) assert.ok(Math.abs(note.start - 0.34 * i) <= 0.055)
  }
})
