import assert from 'node:assert/strict'
import { test } from 'node:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { createTakeSynth } from '../src/take-synth.js'
import { performancePlan } from '../src/take-performance.js'
import { voicePlayer } from '../src/take-player.js'

const rate = 48000
const note = { pitches: [69], velocity: 1, cents: 0, attack: 0 }

// Schedule all events before starting the native render. Only the time of
// each detector update is simulated. The oscillator, envelope and audio
// graph run in the real offline context without racing suspend() calls.
async function render(patch, first, changes = []) {
  const ctx = new OfflineAudioContext(1, rate, rate)
  const clock = {
    currentTime: 0,
    destination: ctx.destination,
    createPeriodicWave: ctx.createPeriodicWave.bind(ctx),
    createOscillator: ctx.createOscillator.bind(ctx),
    createGain: ctx.createGain.bind(ctx),
  }
  const synth = createTakeSynth(clock, patch)
  synth.update(first)
  for (const [block, run] of changes) {
    clock.currentTime = (block * 512) / rate
    run(synth)
  }
  return (await ctx.startRendering()).getChannelData(0)
}

function peak(pcm, start = 0, end = 1) {
  let value = 0
  for (let i = Math.round(rate * start); i < rate * end; i++) value = Math.max(value, Math.abs(pcm[i]))
  return value
}

function fundamental(pcm, start, end) {
  let first,
    last,
    cycles = 0
  for (let i = Math.round(rate * start); i < rate * end; i++) {
    if (pcm[i] <= 0 && pcm[i + 1] > 0) {
      last = i - pcm[i] / (pcm[i + 1] - pcm[i])
      first ??= last
      cycles++
    }
  }
  return ((cycles - 1) * rate) / (last - first)
}

test('all monitor patches sound at concert pitch and stop if the worker goes quiet', async () => {
  for (const patch of ['lead', 'pad', 'bass', 'piano']) {
    const pcm = await render(patch, note)
    assert.ok(peak(pcm) <= 0.12 && peak(pcm, 0.07, 0.2) > 0.07, patch)
    assert.ok(Math.abs(fundamental(pcm, 0.08, 0.2) - 440) < 0.1, patch)
    assert.equal(peak(pcm, 0.3), 0, patch)
  }
})

test('a sung chord can drive the local monitor, a MIDI device or both independently', async () => {
  const plan = performancePlan({ root: 5, scale: 'Minor' }, { mode: 'bassTriad', patch: 'pad' })
  for (const [monitor, external] of [
    [true, false],
    [false, true],
    [true, true],
  ]) {
    const ctx = new OfflineAudioContext(1, 22050, 44100)
    const sent = []
    const output = external ? { send: (data) => sent.push(data) } : undefined
    const player = voicePlayer(ctx, { performance: plan, output, monitor })
    player.update({ pitch: 65, notes: [{ pitch: 65, velocity: 0.8, start: 0 }] }, 0.5)
    assert.equal(player.warning, '')
    assert.deepEqual(player.current.pitches, [53, 65, 68, 72])
    const pcm = (await ctx.startRendering()).getChannelData(0)
    player.dispose()
    assert.equal(peak(pcm, 0, 0.2) > 0.01, monitor)
    const expected = external ? [53, 65, 68, 72] : []
    for (const status of [144, 128]) {
      assert.deepEqual(
        sent.filter((m) => m[0] === status).map((m) => m[1]),
        expected,
      )
    }
  }
})

test('a chord contains up to four unique MIDI tones at a bounded total level', async () => {
  const pcm = await render('pad', { ...note, pitches: [null, -1, 128, 60, 60, 64, 67, 71, 74], velocity: 2 })
  function magnitude(pitch) {
    const w = (2 * Math.PI * 440 * 2 ** ((pitch - 69) / 12)) / rate
    let a = 0,
      b = 0
    for (let i = 0.08 * rate; i < 0.24 * rate; i++) {
      a += pcm[i] * Math.cos(w * i)
      b += pcm[i] * Math.sin(w * i)
    }
    return (2 * Math.hypot(a, b)) / (0.16 * rate)
  }
  assert.ok(peak(pcm) <= 0.23)
  for (const pitch of [60, 64, 67, 71]) assert.ok(magnitude(pitch) > 0.03)
  assert.ok(magnitude(74) < 0.004)
})

test('held notes glide through a bend and follow velocity without a new attack', async () => {
  const pcm = await render('lead', note, [
    [12, (s) => s.update({ ...note, cents: 100 })],
    [24, (s) => s.update({ ...note, cents: -180, velocity: 0.5 })],
  ])
  const glide = fundamental(pcm, 0.13, 0.139)
  assert.ok(glide > 444 && glide < 463)
  assert.ok(Math.abs(fundamental(pcm, 0.2, 0.25) - 466.16) < 0.1)
  assert.ok(Math.abs(fundamental(pcm, 0.33, 0.4) - 415.3) < 0.1)
  assert.ok(Math.abs(peak(pcm, 0.35, 0.4) - 0.055) < 0.001)
})

test('live frames extend a decaying note until a new attack beat or pitch retriggers it', async () => {
  const pcm = await render('piano', note, [
    ...Array.from({ length: 48 }, (_, i) => [i + 1, (s) => s.update(note)]),
    [54, (s) => s.update({ ...note, attack: 1 })],
    [72, (s) => s.update({ ...note, attack: 1, pitches: [72] })],
  ])
  const held = peak(pcm, 0.5, 0.56)
  assert.ok(held > 0.035 && held < 0.055)
  assert.ok(peak(pcm, 0.62, 0.69) > 0.09)
  assert.ok(Math.abs(fundamental(pcm, 0.85, 0.95) - 523.25) < 0.1)
})

test('rests and releases allow replay while disposal silences late worker frames', async () => {
  const pcm = await render('bass', note, [
    [12, (s) => s.update({ ...note, pitches: [] })],
    [24, (s) => s.update(note)],
    [36, (s) => s.release()],
    [48, (s) => s.update(note)],
    [60, (s) => s.dispose()],
    [61, (s) => s.dispose()],
    [72, (s) => s.update(note)],
  ])
  assert.ok(peak(pcm, 0, 0.1) > 0.09)
  assert.equal(peak(pcm, 0.18, 0.24), 0)
  assert.ok(peak(pcm, 0.3, 0.35) > 0.09)
  assert.equal(peak(pcm, 0.44, 0.5), 0)
  assert.ok(peak(pcm, 0.56, 0.6) > 0.09)
  assert.equal(peak(pcm, 0.7), 0)
})

test('queued attacks cannot stack a burst of release tails when analysis resumes', async () => {
  const chord = { ...note, pitches: [60, 64, 67, 71] }
  const pcm = await render('piano', chord, [
    [
      36,
      (s) => {
        for (let attack = 0; attack < 64; attack++) s.update({ ...chord, attack })
      },
    ],
  ])
  assert.equal(peak(pcm, 0.3, 0.38), 0)
  assert.ok(peak(pcm, 0.4, 0.55) > 0.08)
  assert.ok(peak(pcm) < 0.3)
  assert.equal(peak(pcm, 0.7), 0)
})
