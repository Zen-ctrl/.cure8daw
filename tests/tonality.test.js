import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeLoop } from '../src/web/tonality.js'
import { scales } from '../src/music.js'

function chord(notes, sampleRate = 8000, seconds = 2) {
  const phase = notes.map((n) => (2 * Math.PI * 440 * 2 ** ((n - 69) / 12)) / sampleRate)
  return Float32Array.from({ length: Math.round(sampleRate * seconds) }, (_, i) => {
    let sum = 0
    for (const step of phase) sum += Math.sin(step * i)
    return sum / notes.length
  })
}

test('one-bar F minor chord remains recognizable with opposite-phase stereo channels', () => {
  const left = chord([53, 56, 60], 48000)
  const right = left.map((v) => -v)
  const before = left.slice()
  const result = analyzeLoop([left, right], 48000, 120, 5, true)
  assert.equal(result.detectedKey, 'F minor')
  assert.equal(result.targetKey, 'F minor')
  assert.ok(result.confidence > 0.7 && result.confidence <= 1)
  assert.equal(result.bars, 1)
  assert.equal(result.estimatedBpm, 120)
  assert.equal(result.compatible, true)
  assert.equal(result.suggestedSemitones, 0)
  assert.deepEqual(result.inScaleNotes.sort(), ['A♭', 'C', 'F'])
  assert.deepEqual(result.outOfScaleNotes, [])
  assert.deepEqual(left, before)
})

test('an A minor sample recommends four semitones down for an F minor project', () => {
  const pcm = chord([57, 60, 64])
  const result = analyzeLoop([pcm], 8000, 120, 5, true)
  assert.equal(result.detectedKey, 'A minor')
  assert.ok(result.scaleFit < 0.5)
  assert.equal(result.compatible, false)
  assert.deepEqual(result.inScaleNotes, ['C'])
  assert.deepEqual(result.outOfScaleNotes.sort(), ['A', 'E'])
  assert.equal(result.suggestedSemitones, -4)
  const fit = scales.Minor.reduce((sum, interval) => sum + result.chroma[(5 + interval + 4) % 12], 0)
  assert.ok(Math.abs(result.shiftedScaleFit - fit) < 1e-10)
  assert.ok(result.shiftedScaleFit > 0.99)
  const matched = analyzeLoop([pcm], 8000, 120, 9, true)
  assert.equal(matched.suggestedSemitones, 0)
  assert.equal(matched.compatible, true)
})

test('major and relative minor scales share pitch classes and confidence reflects ambiguity', () => {
  const pcm = chord([60, 64, 67], 44100)
  const major = analyzeLoop([pcm], 44100, 120, 0, false)
  const relativeMinor = analyzeLoop([pcm], 44100, 120, 9, true)
  assert.equal(major.detectedKey, 'C major')
  assert.equal(major.suggestedSemitones, 0)
  assert.equal(major.compatible, true)
  assert.equal(relativeMinor.compatible, true)
  assert.ok(Math.abs(major.scaleFit - relativeMinor.scaleFit) < 1e-10)
  const ambiguous = analyzeLoop([chord([52, 55, 59, 62])], 8000, 120, 7, false)
  assert.ok(ambiguous.confidence < major.confidence)
})

test('duration checks infer one or even bars, tolerate minor codec padding and flag tempo drift', () => {
  const duration = (frames) => analyzeLoop([new Float32Array(frames)], 44100, 108, 5, true)
  const exact = duration(784000)
  assert.equal(exact.durationSeconds, 784000 / 44100)
  assert.equal(exact.tempoFits, true)
  assert.equal(exact.bars, 8)
  assert.equal(exact.bpmError, 0)
  assert.equal(exact.estimatedBpm, 108)
  assert.equal(duration(392004).tempoFits, true)
  assert.equal(duration(784000 + 4410).tempoFits, false)
  const nine = duration(882000)
  assert.equal(nine.bars, 8)
  assert.equal(nine.estimatedBpm, 96)
  assert.equal(nine.tempoFits, false)
  assert.equal(nine.bpmError, 12)
})

test('silence, short attacks, a lone tone and broadband noise do not trigger pitch suggestions', () => {
  let seed = 426
  const noise = Float32Array.from({ length: 32000 }, () => {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0
    return seed / 2147483648
  })
  for (const pcm of [noise, new Float32Array(24000), chord([48]), chord([48, 52, 55], 8000, 0.05)]) {
    const result = analyzeLoop([pcm], 8000, 120, 0, false)
    assert.equal(result.detectedKey, null)
    assert.equal(result.confidence, 0)
    assert.equal(result.compatible, false)
    assert.equal(result.suggestedSemitones, null)
    assert.ok(result.chroma.every(Number.isFinite))
  }
})

test('rejects invalid channel shapes, sample rates, project tempos and key modes', () => {
  const pcm = chord([36, 40, 43])
  for (const args of [
    [[], 44100, 120, 0, false],
    [[pcm, pcm.subarray(1)], 8000, 120, 0, false],
    [[pcm], 0, 120, 0, false],
    [[pcm], 8000, Infinity, 0, false],
    [[pcm], 8000, 120, 12, false],
    [[pcm], 8000, 120, 0, 'major'],
  ])
    assert.throws(() => analyzeLoop(...args))
})
