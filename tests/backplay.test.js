import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Probe } from '../examples/audio-benchmark.mjs'
import { clip, note, project, track } from '../src/music.js'
import { audio, media } from '../src/sound.js'
import { reverseRange } from '../src/backplay.js'

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' != ' + b)

function setup(t) {
  const p = { ...project('Backwards'), bpm: 120 }
  p.tracks = [track('Piano', 'piano', 0, [clip('One', 0, 6, [note(60, 1, 2)])])]
  const original = globalThis.OfflineAudioContext
  const ctx = (audio.ctx = new Probe())
  let renders = 0
  const gate = { count: () => renders }
  globalThis.OfflineAudioContext = class extends Probe {
    async startRendering() {
      renders++
      await gate.render?.()
      const out = this.createBuffer(2, this.length, this.sampleRate)
      out.numberOfChannels = 2
      out.getChannelData(0).set([0.25, 0.5])
      out.getChannelData(1).set([-0.25, -0.5])
      return out
    }
  }
  t.after(() => {
    audio.stop(true)
    audio.loop = audio.metro = audio.recording = false
    audio.ctx = null
    audio.invalidate(p)
    media.clear()
    if (original) globalThis.OfflineAudioContext = original
    else delete globalThis.OfflineAudioContext
  })
  return { ctx, p, gate }
}

test('backward extent uses audible MIDI and online samples, not padded bars or muted tracks', (t) => {
  const { p } = setup(t)
  p.tracks.push(track('Audio', 'audio', 1, [{ ...clip('Sky', 3, 5), audioId: 'a' }]))
  p.tracks.push(track('Silent', 'piano', 2, [clip('Rest', 0, 200, [note(53, 0, 1, 0)])]))
  assert.deepEqual(reverseRange(p, media, 0), { sec: 0.5, end: 6, begin: 6 })
  media.set('a', {})
  assert.deepEqual(reverseRange(p, media, 100), { sec: 0.5, end: 8, begin: 8 })
  assert.deepEqual(reverseRange(p, media, 1.25), { sec: 0.5, end: 8, begin: 1.25 })
  p.tracks[0].solo = true
  assert.equal(reverseRange(p, media, 0).end, 6)
  p.tracks[0].mute = true
  assert.throws(() => reverseRange(p, media, 0), /unmute/)
})

test('reverse stereo post-mix seeks, pauses, resumes and ends without mutating the session', async (t) => {
  const { p, ctx, gate } = setup(t)
  const original = structuredClone(p)
  const starting = audio.playBackward(p)
  assert.ok(audio.preparing && audio.backward && !audio.playing)
  assert.ok(await starting)
  assert.ok(audio.playing && audio.backward && !audio.preparing)
  assert.deepEqual(p, original)
  assert.equal(audio.now(), 6)
  const source = audio.backwardSource
  const mix = source.buffer
  assert.deepEqual([...mix.getChannelData(0).slice(-2)], [0.5, 0.25])
  assert.deepEqual([...mix.getChannelData(1).slice(-2)], [-0.5, -0.25])
  assert.equal(source.offset, 0)
  assert.equal(audio.graph.nodes.length, 0)
  assert.equal(audio.graph.meter.target, ctx.destination)
  ctx.currentTime = audio.anchor + 0.75
  close(audio.now(), 4.5)
  audio.stop()
  assert.ok(!audio.playing && !audio.backward && !audio.preparing && source.disconnected)
  close(audio.beat, 4.5)
  ctx.currentTime += 2.7
  assert.ok(await audio.playBackward(p))
  assert.equal(audio.backwardSource.buffer, mix)
  close(audio.backwardSource.offset, 0.75)
  close(audio.now(), 4.5)
  const stale = audio.backwardSource.onended
  assert.ok(await audio.playBackward(p, 1))
  assert.equal(gate.count(), 1)
  close(audio.backwardSource.offset, 2.5)
  stale()
  assert.equal(audio.now(), 1)
  ctx.currentTime = audio.anchor + 0.51
  assert.equal(audio.now(), 0)
  audio.backwardSource.end()
  assert.ok(!audio.playing && !audio.backward && audio.graph === null && !audio.voices.size)
  assert.equal(audio.beat, 0)
})

test('native reverse loops retain beat phase across wraps and loop toggle', async (t) => {
  const { p, ctx } = setup(t)
  audio.loop = true
  await audio.playBackward(p, 1)
  const src = audio.backwardSource
  assert.ok(src.loop)
  ctx.currentTime = audio.anchor + 3.75
  close(audio.now(), 5.5)
  audio.loop = false
  assert.ok(!src.loop)
  close(audio.now(), 5.5)
  ctx.currentTime += 0.5
  close(audio.now(), 4.5)
  audio.loop = true
  assert.ok(src.loop)
  ctx.currentTime += 3
  close(audio.now(), 4.5)
})

test('timeline edits, mixer changes and switching to forward cannot keep an obsolete backwards preview', async (t) => {
  const { p, gate, ctx } = setup(t)
  await audio.playBackward(p, 4)
  assert.equal(audio.appendTracks(p, 0), false)
  ctx.currentTime = audio.anchor + 0.25
  p.master = -20
  audio.graph.update()
  assert.ok(!audio.playing && !audio.backward)
  close(audio.now(), 3.5)
  await audio.playBackward(p)
  assert.equal(gate.count(), 2)
  p.tracks[0].clips[0].notes[0].pitch = 75
  audio.invalidate(p)
  assert.ok(!audio.playing && !audio.backward)
  await audio.playBackward(p, 1)
  assert.equal(gate.count(), 3)
  const ended = audio.backwardSource.onended
  audio.play(p, 2)
  ended()
  assert.ok(audio.playing && !audio.backward)
  assert.equal(audio.now(), 2)
})

test('rapid backwards seeks serialize preparation and cancelled requests never start sound', async (t) => {
  const { p, gate, ctx } = setup(t)
  const entered = Promise.withResolvers(),
    finish = Promise.withResolvers()
  gate.render = () => {
    entered.resolve()
    return finish.promise
  }
  const first = audio.playBackward(p)
  await entered.promise
  const second = audio.playBackward(p, 2)
  const latest = audio.playBackward(p, 4)
  assert.equal(gate.count(), 1)
  assert.ok(!ctx.scheduled.length)
  finish.resolve()
  assert.deepEqual(await Promise.all([first, second, latest]), [false, false, true])
  assert.equal(gate.count(), 1)
  assert.equal(ctx.scheduled.length, 1)
  close(audio.now(), 4)
  audio.stop()
  const abort = audio.playBackward(p)
  audio.stop(true)
  assert.equal(await abort, false)
  assert.equal(audio.beat, 0)
  assert.equal(ctx.scheduled.length, 1)
})

test('cancelling or editing during a render cannot start audio in another tab', async (t) => {
  const { p, gate, ctx } = setup(t)
  for (const cancel of [() => audio.stop(), () => audio.invalidate(p)]) {
    const entered = Promise.withResolvers(),
      finish = Promise.withResolvers()
    gate.render = () => {
      entered.resolve()
      return finish.promise
    }
    const first = audio.playBackward(p, 1.25)
    await entered.promise
    cancel()
    finish.resolve()
    assert.equal(await first, false)
    assert.ok(!audio.playing && !audio.preparing && !audio.backward)
    assert.equal(ctx.scheduled.length, 0)
    close(audio.now(), 1.25)
  }
})

test('reverse preview rejects overlong mixes before rendering and recovers from errors', async (t) => {
  const { p, gate } = setup(t)
  p.tracks[0].clips[0].duration = 1201
  await assert.rejects(audio.playBackward(p), /10 minutes/)
  p.tracks[0].clips[0].duration = 3
  await assert.rejects(audio.playBackward(p, NaN), /position/)
  audio.recording = true
  await assert.rejects(audio.playBackward(p), /recording/)
  audio.recording = false
  assert.equal(gate.count(), 0)
  gate.render = () => {
    throw Error('Offline engine unavailable')
  }
  await assert.rejects(audio.playBackward(p), /Offline engine/)
  assert.ok(!audio.playing && !audio.backward && !audio.preparing)
  delete gate.render
  assert.ok(await audio.playBackward(p))
})
