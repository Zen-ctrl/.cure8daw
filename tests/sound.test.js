import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Probe } from '../examples/audio-benchmark.mjs'
import { project, track, clip, note } from '../src/music.js'
import { audio, media, events, render } from '../src/sound.js'

function session(t, ...tracks) {
  const p = project()
  p.bpm = 120
  p.tracks = tracks
  audio.invalidate(p)
  const ctx = (audio.ctx = new Probe())
  t.after(() => {
    audio.stop(true)
    audio.loop = audio.metro = audio.recording = false
    audio.ctx = null
    media.clear()
  })
  return { p, ctx }
}
function near(a, b, tolerance = 1e-8) {
  assert.ok(Math.abs(a - b) < tolerance, a + ' != ' + b)
}
const keys = (notes) => track('Keys', 'piano', 0, [clip('Clip', 0, 16, notes)])
const sounding = (ctx) => ctx.scheduled.filter((v) => v.buffer)
const ticks = (ctx) => ctx.scheduled.filter((v) => v.frequency)

function imported(ctx, start, duration = 4) {
  const audioId = 'sample'
  media.set(audioId, ctx.createBuffer(2, ctx.sampleRate * duration, ctx.sampleRate))
  return track('Sample', 'audio', 1, [{ ...clip('Loop', start, duration), audioId }])
}

test('live sample insertion keeps the audio clock, active voices and scheduled notes intact', (t) => {
  const { p, ctx } = session(t, keys([note(60, 0, 6), note(61, 2, 1), note(63, 4, 1)]))
  audio.metro = true
  audio.play(p)
  const { graph, anchor, timer } = audio
  const [held] = sounding(ctx)
  const end = held.stopAt
  ctx.currentTime = anchor + 0.95
  audio.schedule()
  const queued = sounding(ctx).at(-1)
  near(queued.when, anchor + 1)
  const clicks = ticks(ctx).length
  p.tracks.push(imported(ctx, 2))
  assert.ok(audio.appendTracks(p, 1))
  assert.equal(audio.graph, graph)
  assert.equal(audio.anchor, anchor)
  assert.equal(audio.timer, timer)
  near(audio.now(), 1.9)
  assert.equal(held.stopAt, end)
  assert.equal(graph.nodes[0].input.disconnected, undefined)
  assert.equal(ticks(ctx).length, clicks)
  assert.equal(sounding(ctx).length, 3)
  assert.equal(sounding(ctx)[1], queued)
  const sample = sounding(ctx)[2]
  assert.equal(sample.buffer, media.get('sample'))
  near(sample.when, queued.when)
  near(sample.offset, 0)
  ctx.currentTime = anchor + 1.85
  audio.schedule()
  assert.equal(sounding(ctx).length, 4)
  near(sounding(ctx).at(-1).when, anchor + 2)
  assert.deepEqual(audio.all, events(p))
  audio.play(p, 2)
  assert.equal(graph.nodes[1].input.disconnected, true)
  assert.ok(
    sounding(ctx)
      .slice(4)
      .some((v) => v.buffer === sample.buffer),
  )
})

test('late live insertion skips expired events and phase-aligns the remaining portion', (t) => {
  const { p, ctx } = session(t, keys([note(60, 0, 1), note(63, 9, 1)]))
  audio.play(p, 5)
  ctx.currentTime = audio.anchor + 3
  const lane = imported(ctx, 4)
  lane.clips[0].offset = 0.75
  p.tracks.push(lane, keys([note(70, 0, 2), note(71, 7, 0.75)]))
  assert.ok(audio.appendTracks(p, 1))
  const [sample] = sounding(ctx)
  assert.equal(sounding(ctx).length, 1)
  near(sample.offset, 0.75 + sample.when - (audio.anchor + 2))
  near(sample.stopAt, audio.anchor + 4)
  const visible = []
  audio.forEachInRange(p, 5, 8, (e) => visible.push(e.n.pitch))
  assert.deepEqual(visible, [71])
  ctx.currentTime = audio.anchor + 3.4
  audio.schedule()
  assert.equal(sounding(ctx).length, 2)
  near(sounding(ctx)[1].when, audio.anchor + 3.5)
})

test('live sample enters the queued loop exactly once, even before a delayed scheduler wrap', (t) => {
  const { p, ctx } = session(t, keys([note(60, 0, 1)]))
  audio.loop = true
  audio.play(p)
  const boundary = audio.anchor + 8
  ctx.currentTime = boundary - 0.12
  audio.schedule()
  const future = sounding(ctx)[1]
  p.tracks.push(imported(ctx, 0))
  assert.ok(audio.appendTracks(p, 1))
  assert.equal(sounding(ctx).length, 3)
  near(sounding(ctx)[2].when, boundary)
  assert.equal(sounding(ctx)[2].buffer, media.get('sample'))
  assert.ok(future.stopAt > boundary)
  ctx.currentTime = boundary + 0.03
  p.tracks.push(keys([note(72, 0, 0.5)]))
  assert.ok(audio.appendTracks(p, 2))
  audio.schedule()
  assert.equal(sounding(ctx).length, 4)
  near(audio.now(), 0.06)
  assert.deepEqual(audio.all, events(p))
})

test('extending a playing project removes the old queued loop downbeat and preserves the current pass', (t) => {
  const { p, ctx } = session(t, keys([note(48, 0, 0.25)]))
  audio.loop = audio.metro = true
  audio.play(p)
  const boundary = audio.anchor + 8
  ctx.currentTime = boundary - 0.16
  audio.schedule()
  const future = sounding(ctx)[1],
    oldClick = ticks(ctx).at(-1)
  p.tracks.push(imported(ctx, 16))
  assert.ok(audio.appendTracks(p, 1))
  assert.equal(audio.end, 20)
  assert.equal(future.stopAt, undefined)
  assert.equal(oldClick.stopAt, undefined)
  near(ticks(ctx).at(-1).when, boundary)
  near(sounding(ctx)[2].when, boundary)
  ctx.currentTime = boundary + 0.17
  audio.schedule()
  near(audio.now(), 16.34)
  assert.equal(sounding(ctx).length, 3)
  ctx.currentTime = boundary + 1.9
  audio.schedule()
  near(sounding(ctx).at(-1).when, boundary + 2)
})

test('live append declines other projects, replaced tracks and tempo changes', (t) => {
  const { p, ctx } = session(t, keys([]))
  assert.equal(audio.appendTracks(p, 0), false)
  audio.play(p)
  const mixer = audio.graph
  p.tracks.push(imported(ctx, 2))
  assert.equal(audio.appendTracks({ ...p }, 1), false)
  assert.equal(audio.appendTracks(p, 0), false)
  p.bpm = 108
  assert.equal(audio.appendTracks(p, 1), false)
  p.bpm = 120
  p.tracks[0] = keys([])
  assert.equal(audio.appendTracks(p, 1), false)
  assert.equal(mixer.nodes.length, 1)
  assert.equal(audio.graph, mixer)
})

test('range index retains long sustained notes and clip trims across multiple blocks and invalidation', (t) => {
  const notes = Array.from({ length: 2900 }, (_, i) => note(38 + (i % 7), ((i * 983) % 3000) / 200, 0.1))
  notes.push(note(78, 0, 40), note(51, 14.5, 0.2, 0))
  const { p } = session(t, keys(notes))
  const all = events(p)
  for (const [from, to] of [
    [0, 1],
    [0.35, 3],
    [13.75, 14],
    [15.95, 16],
    [16, 17],
    [20, 30],
  ]) {
    const visible = []
    audio.forEachInRange(p, from, to, (e) => visible.push(e))
    assert.deepEqual(
      visible,
      all.filter((e) => e.start < to && e.start + e.duration > from),
    )
  }
  p.tracks[0].clips[0].start = 20
  audio.invalidate(p)
  const moved = []
  audio.forEachInRange(p, 20, 21, (e) => moved.push(e))
  assert.ok(moved.every((e) => e.start >= 20))
  assert.ok(moved.some((e) => e.n.pitch === 78 && e.duration === 16))
})

test('seek restores sample trim and held note phase, skipping expired one-shot voices', (t) => {
  const { ctx, p } = session(
    t,
    track('Bass', 'bass', 0, [clip('Held', 0, 16, [note(48, 0, 16)])]),
    track('Tape', 'audio', 1, [{ ...clip('Cut', 4, 12), audioId: 'take', offset: 1.25 }]),
    keys([note(60, 0, 16)]),
  )
  const tape = ctx.createBuffer(1, ctx.sampleRate * 8, ctx.sampleRate)
  media.set('take', tape)
  audio.play(p, 12)
  const [bass, sample] = sounding(ctx)
  assert.equal(sounding(ctx).length, 2)
  assert.equal(sample.buffer, tape)
  near(sample.offset, 5.25)
  near(sample.stopAt - sample.when, 2)
  near(bass.when, sample.when)
  near(bass.offset, bass.loopStart + ((6 - bass.loopStart) % (bass.loopEnd - bass.loopStart)))
  assert.ok(bass.offset < bass.loopEnd)
  bass.end()
  assert.equal(audio.voices.size, 1)
  audio.stop()
  assert.equal(audio.voices.size, 0)
  assert.equal(audio.all, null)
  assert.equal(audio.project, null)
})

test('loop queues the next downbeat on the audio clock once, preserving mixer tails and click envelopes', (t) => {
  const { p, ctx } = session(t, keys([note(60, 0, 0.125)]))
  audio.metro = audio.loop = true
  audio.play(p)
  const mixer = audio.graph,
    boundary = audio.anchor + 8
  ctx.currentTime = boundary - 0.09
  audio.schedule()
  assert.equal(sounding(ctx).length, 2)
  near(sounding(ctx)[1].when, boundary)
  const click = ticks(ctx).at(-1)
  near(click.when, boundary)
  assert.equal(click.frequency.value, 1360)
  assert.deepEqual(click.target.gain.events[0], ['set', 0.07, boundary])
  ctx.currentTime = boundary + 0.03
  near(audio.now(), 0.06)
  audio.schedule()
  near(audio.now(), 0.06)
  assert.equal(audio.graph, mixer)
  assert.equal(sounding(ctx).length, 2)
  assert.equal(ticks(ctx).length, 2)
  audio.metro = false
  audio.schedule()
  assert.equal(audio.clicks.size, 0)
  assert.equal(click.stopAt, undefined)
})

test('starting a recording cancels queued loop voices and continues beyond the project end', (t) => {
  const { p, ctx } = session(t, keys([note(65, 0, 0.25)]))
  audio.loop = true
  audio.play(p)
  const boundary = audio.anchor + 8
  ctx.currentTime = boundary - 0.12
  audio.schedule()
  const future = sounding(ctx)[1]
  assert.ok(future.stopAt > boundary)
  audio.recording = true
  audio.schedule()
  assert.equal(future.stopAt, undefined)
  ctx.currentTime = boundary + 0.1
  audio.schedule()
  near(audio.now(), 16.2)
  assert.equal(audio.playing, true)
})

test('muted and -60 dB tracks retain live sources and only changed parameters schedule automation', (t) => {
  const left = keys([note(48, 0, 2)]),
    right = keys([note(60, 0, 2)])
  left.volume = -60
  right.mute = true
  const { ctx, p } = session(t, left, right)
  audio.play(p)
  assert.equal(sounding(ctx).length, 2)
  audio.graph.update()
  assert.equal(ctx.writes, 0)
  left.volume = -7
  right.mute = false
  audio.graph.update()
  assert.equal(ctx.writes, 2)
  left.pan = 0.7
  audio.graph.update()
  audio.graph.update()
  assert.equal(ctx.writes, 3)
  right.solo = true
  audio.graph.update()
  assert.equal(ctx.writes, 4)
  p.master = -12
  audio.graph.update()
  assert.equal(ctx.writes, 5)
})

test('a cold chord starts at one timestamp and matches the original analytic waveforms', async (t) => {
  const { ctx } = session(t)
  ctx.sampleRate = 11025
  const create = ctx.createBuffer.bind(ctx)
  ctx.createBuffer = (...args) => {
    ctx.currentTime += 0.015
    return create(...args)
  }
  const voices = {
    piano: (p, t) =>
      (0.63 * Math.sin(p + 0.32 * Math.sin(2 * p) * Math.exp(-6 * t)) +
        0.24 * Math.sin(p * 2.002) * Math.exp(-2 * t) +
        0.12 * Math.sin(p * 3.01) * Math.exp(-3 * t) +
        0.1 * Math.sin(p * 0.998)) *
      Math.exp(-1.27 * t),
    bass: (p) => 0.75 * Math.sin(p) + 0.14 * Math.sin(2 * p) + 0.09 * Math.sin(3 * p),
    lead: (p) =>
      0.56 * Math.sin(p + 0.52 * Math.sin(p * 2)) +
      0.14 * Math.sin(1.002 * p) +
      0.18 * Math.sin(p * 2) +
      0.055 * Math.sin(3 * p),
    pad: (p) =>
      0.29 * Math.sin(p) +
      0.2 * Math.sin(0.995 * p) +
      0.2 * Math.sin(1.005 * p) +
      0.12 * Math.sin(2 * p) +
      0.06 * Math.sin(3 * p),
    pluck: (p, t) =>
      (0.72 * Math.sin(p) +
        0.29 * Math.sin(3.001 * p) * Math.exp(-5 * t) +
        0.12 * Math.sin(5.39 * p) * Math.exp(-8 * t)) *
      Math.exp(-2.9 * t),
  }
  for (const [kind, f] of Object.entries(voices)) {
    await audio.listen(track(kind, kind, 0), [69, 72, 76])
    const [first, second, third] = ctx.scheduled.slice(-3)
    assert.equal(first.when, second.when)
    assert.equal(first.when, third.when)
    assert.ok(first.when >= ctx.currentTime)
    const pcm = first.buffer.getChannelData(0)
    for (let i = 0; i < pcm.length; i += 71) {
      const time = i / ctx.sampleRate
      if (first.loop && time > first.loopEnd - 0.01 && time <= first.loopEnd) continue
      near(pcm[i], f(Math.PI * 2 * 440 * time, time), 2e-7)
    }
    if (first.loop)
      near(
        pcm[Math.round(first.loopEnd * ctx.sampleRate) - 1],
        pcm[Math.round(first.loopStart * ctx.sampleRate) - 1],
        0.001,
      )
  }
})

test('offline render only schedules events in the requested time window on audible tracks', async (t) => {
  const overloaded = Array(120001).fill(note(61, 2, 0.25))
  const future = keys(overloaded),
    muted = keys(Array(120001).fill(note(55, 0, 0.2))),
    lead = keys([note(72, 1, 2)])
  muted.mute = true
  const { p } = session(t, lead, future, muted)
  globalThis.OfflineAudioContext = Probe
  Probe.captureOffline = true
  t.after(() => {
    delete globalThis.OfflineAudioContext
    Probe.captureOffline = false
    Probe.offline = null
  })
  const out = await render(p, 8000, 1)
  assert.equal(out.length, 8000)
  assert.equal(Probe.offline.started, 1)
  near(Probe.offline.scheduled[0].when, 0.5)
  muted.mute = false
  await assert.rejects(render(p, 8000, 1), /120,000/)
  muted.mute = true
  await assert.rejects(render(p, 8000, 1.5), /120,000/)
  lead.solo = true
  await render(p, 8000, 1.5)
  assert.equal(Probe.offline.started, 1)
})
