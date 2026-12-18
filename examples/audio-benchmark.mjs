// node examples/audio-benchmark.mjs [--low-rate]
// Measures JS queue construction and scheduling overhead on identical fake Web
// Audio nodes. It neither opens an audio device nor measures hardware latency.
import { pathToFileURL } from 'node:url'
import { project, track, clip, note } from '../src/music.js'
import { audio, render } from '../src/sound.js'

class Param {
  constructor(ctx, value = 0) {
    this.ctx = ctx
    this.value = value
    this.events = []
  }
  setTargetAtTime(value, when, tc) {
    this.ctx.writes++
    this.value = value
    if (this.ctx.capture) this.events.push(['target', value, when, tc])
  }
  setValueAtTime(value, when) {
    this.value = value
    if (this.ctx.capture) this.events.push(['set', value, when])
  }
  exponentialRampToValueAtTime(value, when) {
    if (this.ctx.capture) this.events.push(['exp', value, when])
  }
  linearRampToValueAtTime(value, when) {
    if (this.ctx.capture) this.events.push(['linear', value, when])
  }
}
class Node {
  constructor(ctx) {
    this.ctx = ctx
  }
  connect(target) {
    if (this.ctx.capture) this.target = target
    return target
  }
  disconnect() {
    this.disconnected = true
  }
  start(when, offset) {
    this.when = when
    this.offset = offset
    this.ctx.started++
    if (this.ctx.capture) this.ctx.scheduled.push(this)
  }
  stop(when) {
    this.stopAt = when
  }
  addEventListener(name, fn) {
    if (name === 'ended') this.ended = fn
  }
  end() {
    this.onended?.()
    this.ended?.()
  }
}
export class Probe {
  static offline
  static captureOffline = false
  constructor(channels = 2, frames = 1, rate = 8000) {
    this.currentTime = 10
    this.sampleRate = rate
    this.length = frames
    this.destination = new Node(this)
    this.started = this.writes = 0
    this.scheduled = []
    this.capture = arguments.length ? Probe.captureOffline : true
    if (arguments.length) Probe.offline = this
  }
  resume() {
    return Promise.resolve()
  }
  startRendering() {
    return Promise.resolve({ length: this.length, sampleRate: this.sampleRate })
  }
  createBuffer(channels, frames, rate) {
    const data = Array.from({ length: channels }, () => new Float32Array(frames))
    return { duration: frames / rate, sampleRate: rate, length: frames, getChannelData: (i) => data[i] }
  }
  node(...params) {
    const node = new Node(this)
    for (const name of params) node[name] = new Param(this)
    return node
  }
  createGain() {
    return this.node('gain')
  }
  createOscillator() {
    return this.node('frequency')
  }
  createBufferSource() {
    return this.node()
  }
  createDynamicsCompressor() {
    return this.node('threshold', 'ratio', 'knee', 'attack', 'release')
  }
  createAnalyser() {
    return this.node()
  }
  createBiquadFilter() {
    return this.node('frequency', 'Q')
  }
  createDelay() {
    return this.node('delayTime')
  }
  createStereoPanner() {
    return this.node('pan')
  }
  createConvolver() {
    return this.node()
  }
  createWaveShaper() {
    return this.node()
  }
}
async function benchmark() {
  const p = project()
  p.bpm = 120
  for (let i = 0; i < 64; i++) {
    const t = track('Keys ' + i, 'bass', i)
    for (let j = 0; j < 96; j++) {
      const notes = Array.from({ length: 16 }, (_, n) => note(36 + (n % 8), n / 4, 0.22, 0.66))
      t.clips.push(clip('Phrase', 4 * j, 4, notes))
    }
    p.tracks.push(t)
  }
  const ctx = (audio.ctx = new Probe())
  ctx.sampleRate = process.argv.includes('--low-rate') ? 8000 : 44100
  ctx.capture = false
  globalThis.OfflineAudioContext = Probe
  audio.invalidate?.(p)
  const start = performance.now()
  audio.play(p, 0)
  audio.stop()
  const cold = performance.now() - start
  const seeks = []
  for (let i = 0; i < 24; i++) {
    const before = performance.now()
    audio.play(p, 320 + 2 * i)
    audio.stop()
    seeks.push(performance.now() - before)
  }
  audio.play(p, 350)
  const pans = []
  let writes
  for (let pass = 0; pass < 7; pass++) {
    ctx.writes = 0
    const before = performance.now()
    for (let n = 0; n < 1000; n++) {
      p.tracks[0].pan = n % 2 ? -0.5 : 0.5
      audio.graph.update()
    }
    pans.push(performance.now() - before)
    writes = ctx.writes
  }
  audio.stop()
  const renders = []
  for (let i = 0; i < 5; i++) {
    const before = performance.now()
    await render(p, ctx.sampleRate, 1)
    renders.push(performance.now() - before)
  }
  const median = (data) => +data.sort((a, b) => a - b)[data.length >> 1].toFixed(3)
  const piano = track('Preview', 'piano', 0)
  const pitches = Array.from({ length: 12 }, (_, i) => 48 + i)
  const beforePreview = performance.now()
  await audio.listen(piano, pitches)
  const previewMs = performance.now() - beforePreview
  console.log({
    tracks: 64,
    notes: 98304,
    sampleRate: ctx.sampleRate,
    coldMs: +cold.toFixed(3),
    seekMedianMs: median(seeks),
    pan1000MedianMs: median(pans),
    paramWrites: writes,
    render1sMedianMs: median(renders),
    sourcesInRender: Probe.offline.started,
    coldPiano12Ms: +previewMs.toFixed(3),
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await benchmark()
