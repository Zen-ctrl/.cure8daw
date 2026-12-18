import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Probe } from '../examples/audio-benchmark.mjs'
import { project, track, clip, note } from '../src/music.js'
import { clipFade, fadeGain, fadeBus } from '../src/fade-audio.js'
import { audio, media, events } from '../src/sound.js'

function near(a, b, epsilon = 1e-9) {
  assert.ok(Math.abs(a - b) < epsilon, a + ' != ' + b)
}

function value(events, at) {
  let previous
  for (const e of events) {
    const [op, gain, time] = e
    if (time > at) {
      if (op === 'set') return previous[1]
      const t = (at - previous[2]) / (time - previous[2])
      return previous[1] + (gain - previous[1]) * t
    }
    previous = e
  }
  return previous[1]
}

function setup(t, ...clips) {
  const p = { ...project(), bpm: 120, tracks: [track('Instrument', 'bass', 0, clips)] }
  const ctx = (audio.ctx = new Probe())
  audio.invalidate(p)
  t.after(() => {
    audio.stop(true)
    audio.loop = audio.recording = audio.metro = false
    audio.ctx = null
    media.clear()
  })
  return { ctx, p }
}

test('power envelopes preserve combined energy, linear preserves amplitude, crossed ends multiply', () => {
  for (let i = 0; i <= 101; i++) {
    const time = i / 101
    for (const curve of ['linear', 'power']) {
      const fade = clipFade(
        { start: 4, duration: 2, fadeIn: 2, fadeOut: 2, curveIn: curve, curveOut: curve },
        0.5,
      )
      const a = fadeGain({ ...fade, fadeOut: 0 }, time)
      const b = fadeGain({ ...fade, fadeIn: 0 }, time)
      near(fadeGain(fade, time), a * b)
      near(curve === 'power' ? a * a + b * b : a + b, 1)
    }
  }
  const fade = clipFade({ start: 8, duration: 4, fadeIn: 12, fadeOut: -4 }, 0.5)
  near(fade.start, 4)
  near(fade.fadeIn, 2)
  near(fade.fadeOut, 0)
  near(fadeGain(fade, 1), Math.SQRT1_2)
  near(fadeGain(fade, 9), 1)
})

test('scheduled gain follows the requested edges at asymmetric lengths and seeks, even when the edges cross', () => {
  const ctx = new Probe()
  for (const [fadeIn, fadeOut] of [
    [0, 2],
    [1, 0],
    [1, 1],
    [1, 3],
    [0.02, 4],
    [4, 3],
    [4, 4],
  ]) {
    for (const curveIn of ['power', 'linear'])
      for (const curveOut of ['power', 'linear']) {
        const fade = clipFade({ start: 8, duration: 4, fadeIn, fadeOut, curveIn, curveOut }, 0.5)
        for (const offset of [0, 0.005, 0.25, 1, 1.5, 1.92]) {
          const pass = { anchor: 10 },
            origin = pass.anchor + fade.start
          const bus = fadeBus(ctx, pass, fade, ctx.destination, origin + offset, false)
          const points = bus.node.gain.events
          near(points[0][2], origin + offset)
          near(points[0][1], fadeGain(fade, offset))
          for (let i = 1; i < points.length; i++) assert.ok(points[i][2] >= points[i - 1][2])
          for (let i = 0; i <= 257; i++) {
            const position = offset + (i / 257) * (2.1 - offset)
            near(value(points, origin + position), fadeGain(fade, position), 0.0001)
          }
          bus.release()
          assert.equal(pass.fadeBuses.size, 0)
        }
      }
  }
})

test('plain clips keep existing voice graph and timeline shape', (t) => {
  const { ctx, p } = setup(t, clip('Test', 0, 4, [note(50, 0, 4)]))
  audio.play(p)
  const [src] = ctx.scheduled
  assert.equal(src.target.target, audio.graph.nodes[0].input)
  assert.ok(!events(p).some((e) => Object.hasOwn(e, 'fade')))
  assert.equal(audio.fadeBuses, null)
})

test('MIDI and recording resume at clip gain, independent of note onset, media offset and anti-click automation', (t) => {
  const held = {
    ...clip('Held', 4, 8, [note(40, 1, 7), note(50, 2, 5)]),
    fadeIn: 4,
    curveIn: 'linear',
    fadeOut: 2,
  }
  const sample = { ...clip('Tape', 4, 4), audioId: 'tape', offset: 1.25, fadeOut: 2 }
  const { ctx, p } = setup(t, held, sample)
  media.set('tape', ctx.createBuffer(2, ctx.sampleRate * 4, ctx.sampleRate))
  audio.play(p, 7)
  const [tape, a, b] = ctx.scheduled
  near(tape.offset, 2.75)
  const midiBus = a.target.target,
    tapeBus = tape.target.target
  assert.equal(midiBus, b.target.target)
  assert.notEqual(midiBus, tapeBus)
  assert.equal(audio.fadeBuses.size, 2)
  near(midiBus.gain.events[0][1], 0.75)
  near(tapeBus.gain.events[0][1], Math.SQRT1_2)
  near(tape.target.gain.events[0][1], 0)
  near(a.target.gain.events[0][1], 0)
  near(midiBus.gain.events.at(-1)[2], audio.anchor + 6)
  near(tapeBus.gain.events.at(-1)[2], audio.anchor + 4)
  a.end()
  assert.ok(!midiBus.disconnected)
  b.end()
  assert.equal(midiBus.disconnected, true)
  assert.equal(audio.fadeBuses.size, 1)
  tape.end()
  assert.equal(audio.fadeBuses.size, 0)
})

test('fades on a new loop use the upcoming audio clock and retain shared gain across the wrap', (t) => {
  const phrase = { ...clip('Loop', 0, 16, [note(40, 0, 10), note(43, 0.75, 8)]), fadeIn: 4, fadeOut: 4 }
  const { ctx, p } = setup(t, phrase)
  audio.loop = true
  audio.play(p)
  const boundary = audio.anchor + 8
  ctx.currentTime = boundary - 0.1
  audio.schedule()
  const future = ctx.scheduled.at(-1)
  near(future.when, boundary)
  const futureBus = future.target.target
  assert.notEqual(futureBus, ctx.scheduled[0].target.target)
  near(futureBus.gain.events[0][2], boundary)
  near(futureBus.gain.events.at(-1)[2], boundary + 8)
  ctx.currentTime = boundary + 0.2
  audio.schedule()
  assert.equal(ctx.scheduled.at(-1).target.target, futureBus)
  near(ctx.scheduled.at(-1).when, boundary + 0.375)
})
