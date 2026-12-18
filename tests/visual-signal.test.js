import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VisualSignal } from '../src/visual-signal.js'
import { project, track, clip, note } from '../src/music.js'
import { events } from '../src/sound.js'

// The analyser spy models a stationary sine with a parabolic log-magnitude
// peak, plus independent time-domain samples. No clock or audio hardware.
class Meter {
  constructor(rate) {
    this.outputs = new Set(['audio path'])
    this.fftSize = 128
    this.tones = []
    this.context = {
      sampleRate: rate,
      createAnalyser: () => {
        const owner = this
        return {
          get frequencyBinCount() {
            return this.fftSize / 2
          },
          getFloatTimeDomainData(samples) {
            samples.fill(0)
            for (const [hz, db] of owner.tones) {
              const peak = 10 ** (db / 20)
              for (let i = 0; i < samples.length; i++)
                samples[i] += peak * Math.sin((i * 2 * Math.PI * hz) / rate)
            }
          },
          getFloatFrequencyData(bins) {
            bins.fill(owner.noise ?? -Infinity)
            for (const [hz, db] of owner.tones) {
              const center = (hz * this.fftSize) / rate
              for (let i = Math.floor(center) - 2; i <= Math.ceil(center) + 2; i++) {
                if (i >= 0 && i < bins.length) bins[i] = Math.max(bins[i], db - 4.5 * (i - center) ** 2)
              }
            }
          },
        }
      },
    }
  }
  connect(analyser) {
    this.outputs.add(analyser)
    return analyser
  }
  disconnect(analyser) {
    if (!this.outputs.delete(analyser)) throw Error('Graph was already released')
  }
}

function session(rate = 48000) {
  const p = { ...project(), root: 0, scale: 'Major', bpm: 120, master: 0 }
  p.tracks = [track('Keys', 'piano', 0), track('Field recording', 'audio', 1), track('Kit', 'drums', 2)]
  const s = { p, t: 0, arm: -1 }
  const meter = new Meter(rate)
  const nodes = p.tracks.map(() => ({ meter: new Meter(rate) }))
  const audio = {
    project: p,
    playing: true,
    sec: 60 / p.bpm,
    graph: { meter, nodes },
    all: [{ start: 0, duration: 8, c: { audioId: 'take' }, index: 1 }],
  }
  const reader = new VisualSignal()
  let ms = 0
  return {
    s,
    audio,
    meter,
    nodes,
    reader,
    p,
    read: (at = 0, config = {}, held) =>
      reader.read(audio, s, at, (ms += 16), { smoothing: 0, ...config }, held),
  }
}

function active(chroma) {
  return Array.from(chroma).flatMap((v, i) => (v > 0.001 ? [i] : []))
}

test('visual analyser attaches once, leaves the audio path intact and releases on stop or hide', () => {
  const { audio, s, meter, nodes, reader, read } = session()
  meter.tones = [[440, -23]]
  const f = read()
  assert.ok(f.playing)
  assert.equal(f.bins.length, 96)
  assert.equal(f.wave.length, 256)
  assert.equal(f.chroma.length, 12)
  assert.equal(meter.fftSize, 128)
  const analyser = [...meter.outputs][1]
  assert.equal(analyser.fftSize, 4096)
  assert.equal(analyser.smoothingTimeConstant, 0)
  for (let i = 0; i < 10; i++) read(i * 0.1)
  assert.deepEqual([...meter.outputs], ['audio path', analyser])
  assert.equal(read(1, { source: 'track' }).rms, 0)
  assert.deepEqual([...meter.outputs], ['audio path'])
  assert.equal(nodes[0].meter.outputs.size, 2)
  nodes[1].meter.tones = [[880, -17]]
  s.t = 1
  assert.ok(read(1, { source: 'track' }).rms > 0)
  assert.equal(nodes[0].meter.outputs.size, 1)
  // Simulate graph.dispose() clearing all connections before the next tick.
  nodes[1].meter.outputs.clear()
  audio.graph.meter = new Meter(44100)
  assert.equal(read().rms, 0)
  assert.equal(audio.graph.meter.outputs.size, 2)
  audio.playing = false
  const stop = read()
  assert.ok(!stop.playing && stop.hit === 0 && !stop.chord && !stop.pitchSource)
  assert.ok([stop.chroma, stop.wave, stop.bins].every((values) => values.every((v) => v === 0)))
  assert.equal(audio.graph.meter.outputs.size, 1)
  audio.playing = true
  read()
  reader.release()
  reader.release()
  assert.deepEqual([...audio.graph.meter.outputs], ['audio path'])
})

test('single recorded tones light the right pitch class across sample rates and octave changes', () => {
  for (const rate of [44100, 48000, 96000]) {
    const { meter, read } = session(rate)
    for (const pitch of [28, 33, 40, 47, 52, 60, 63, 69, 71, 81, 91]) {
      const hz = 440 * 2 ** ((pitch - 69) / 12)
      meter.tones = [[hz, -18]]
      const f = read()
      assert.deepEqual(active(f.chroma), [pitch % 12], 'rate ' + rate + ' MIDI ' + pitch)
      assert.equal(f.chord, '')
      assert.equal(f.pitchSource, 'audio')
      assert.ok(f.chroma[pitch % 12] > 0.25)
    }
    meter.tones = [
      [220, -18],
      [440, -22],
      [660, -24],
      [880, -27],
      [1100, -30],
    ]
    assert.deepEqual(active(read().chroma), [9])
    meter.tones = [
      [261.625, -21],
      [329.628, -22],
      [391.995, -23],
    ]
    const chord = read()
    assert.deepEqual(active(chord.chroma), [0, 4, 7])
    assert.equal(chord.chord, '', 'audio estimates should not claim chord names')
    meter.noise = -22
    assert.equal(read().pitchSource, '')
    meter.noise = -Infinity
    meter.tones = []
    assert.deepEqual(active(read().chroma), [])
  }
})

test('frequency bands, onsets, gain and smoothing respond to the measured signal', () => {
  const { meter, read } = session()
  const silent = read()
  assert.ok(silent.rms === 0 && silent.hit === 0 && silent.bins.every((v) => v === 0))
  for (const [hz, band] of [
    [80, 'bass'],
    [440, 'mid'],
    [5432, 'high'],
  ]) {
    meter.tones = [[hz, -24]]
    const f = read()
    assert.ok(f[band] > 0.67)
    for (const other of ['bass', 'mid', 'high']) if (other !== band) assert.equal(f[other], 0)
    assert.ok(f.wave.some((v) => v > 0.05) && f.wave.some((v) => v < -0.05))
  }
  meter.tones = [[440, -40]]
  const quiet = read(1, { sensitivity: 0.25 }).rms
  const sensitive = read(1, { sensitivity: 3 }).rms
  assert.ok(sensitive > 3 * quiet)
  meter.tones = [[440, 3]]
  const peak = read(1, { sensitivity: 3 })
  assert.ok(peak.hit > 0.95)
  assert.ok(peak.wave.every((v) => v >= -1 && v <= 1))
  assert.ok(
    [peak.bass, peak.mid, peak.high, peak.rms, ...peak.bins, ...peak.chroma].every((v) => v >= 0 && v <= 1),
  )
  meter.tones = []
  const decay = read(1, { smoothing: 0.7 })
  assert.ok(decay.rms > 0 && decay.rms < 1 && decay.hit > 0 && decay.hit < 1)
  assert.equal(read().rms, 0)
})

test('held MIDI follows fades, inversions, drum exclusion, mutes, solos and selected source', () => {
  const { p, s, audio, read, meter } = session()
  const [keys, recording, kit] = p.tracks
  keys.clips.push({
    ...clip(
      'Inversion',
      0,
      4,
      [64, 67, 72, 84].map((pitch) => note(pitch, 0, 4)),
    ),
    fadeIn: 2,
    curveIn: 'linear',
    fadeOut: 1,
  })
  kit.clips.push(clip('Kick', 0, 4, [note(38, 0, 4)]))
  audio.all = events(p).concat(audio.all)
  meter.tones = [[440, -20]]
  assert.equal(read(0).pitchSource, 'audio', 'zero gain at fade boundary')
  const rise = read(0.5).chroma[0]
  const full = read(2)
  assert.equal(full.root, 0)
  assert.equal(full.key, 'C major')
  assert.deepEqual(active(full.chroma), [0, 4, 7])
  assert.equal(full.chord, 'C/E')
  assert.ok(full.chroma[0] > rise)
  assert.ok(read(3.9).chroma[0] < rise)
  keys.mute = true
  assert.equal(read(2).pitchSource, 'audio')
  keys.mute = false
  kit.solo = true
  assert.deepEqual(active(read(2).chroma), [])
  assert.equal(read(2).chord, '')
  kit.solo = false
  recording.volume = -60
  assert.equal(read(2).pitchSource, 'midi')
  p.master = -60
  assert.equal(read(2).pitchSource, '')
  assert.equal(read(2, { source: 'track' }).chord, 'C/E')
  s.t = 2
  assert.deepEqual(active(read(2, { source: 'track' }).chroma), [])
})

test('loop wrap, seek, long-held notes and appending a track never leave stale chords', () => {
  const { audio, p, read } = session()
  p.tracks[0].clips = [
    clip('Chords', 0, 32, [
      note(60, 0, 24),
      note(64, 0, 1),
      note(67, 0, 1),
      note(63, 20, 2),
      note(67, 20, 2),
    ]),
  ]
  audio.all = events(p)
  assert.equal(read(0.5).chord, 'C')
  assert.equal(read(20).chord, 'Cm')
  assert.equal(read(22).chord, '')
  assert.deepEqual(active(read(23).chroma), [0])
  assert.deepEqual(active(read(24).chroma), [])
  assert.equal(read(0).chord, 'C')
  p.tracks.push(track('Pad', 'pad', 3, [clip('Seventh', 0, 4, [note(71, 0, 1)])]))
  audio.all = events(p)
  assert.equal(read(0.2).chord, 'Cmaj7')
  audio.all = []
  assert.deepEqual(active(read(0.2).chroma), [])
})

test('recording and stopped keyboard previews light notes on the armed track', () => {
  const { audio, s, read } = session()
  s.arm = 0
  s.liveTake = clip(
    'Recording',
    4,
    4,
    [60, 63, 67].map((n) => note(n, 1, 1)),
  )
  assert.equal(read(5.5).chord, 'Cm')
  assert.equal(read(6.2).chord, '')
  audio.playing = false
  const held = new Map([60, 64, 67].map((n) => [n, { v: 0.8 }]))
  assert.equal(read(6.2, {}, held).chord, 'C')
  s.t = 1
  assert.equal(read(6.2, { source: 'track' }, held).chord, '')
  held.clear()
  assert.equal(read(6.2, {}, held).chord, '')
})

test('steady playback only walks new starts and sounding voices', () => {
  const { audio, read } = session()
  const starts = Array.from({ length: 20000 }, (_, i) => ({
    index: 0,
    start: i * 0.25,
    duration: 0.2,
    n: note(60, 0, 0.2),
  }))
  let access = 0
  audio.all = new Proxy(starts, {
    get(target, key) {
      access++
      return target[key]
    },
  })
  read(3500)
  access = 0
  for (let i = 1; i <= 60; i++) read(3500 + i / 32, { source: i % 2 ? 'track' : 'mix' })
  assert.ok(access < 300, 'Repeated full timeline scan')
})
