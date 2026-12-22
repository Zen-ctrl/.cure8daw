import { Worker } from 'node:worker_threads'
import { test, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { OfflineAudioContext } from 'node-web-audio-api'
import { analyzeGuide, listenGuide, readGuide } from '../src/phrase-input.js'

// Run the shipped workers in actual threads. Simulate only the audio device
// and the communication protocol between the browser and workers.
const running = new Set()
const globals = ['Worker', 'AudioWorkletNode', 'navigator'].map((key) => [
  key,
  Object.getOwnPropertyDescriptor(globalThis, key),
])
afterEach(() => assert.equal(running.size, 0))
after(() => {
  for (const [key, desc] of globals) {
    if (desc) Object.defineProperty(globalThis, key, desc)
    else delete globalThis[key]
  }
})
class BrowserWorker {
  constructor(url) {
    const launch = [
      "import {parentPort} from 'node:worker_threads'",
      'globalThis.WorkerGlobalScope = class {}',
      'globalThis.self = globalThis',
      'self.postMessage = (data, transfer) => parentPort.postMessage(data, transfer)',
      'await import(' + JSON.stringify(url.href) + ')',
      "parentPort.on('message', data => self.onmessage({ data }))",
    ].join('\n')
    this.child = new Worker(new URL('data:text/javascript,' + encodeURIComponent(launch)))
    this.child.on('message', (data) => {
      this.onmessage({ data })
      this.resolve?.()
    })
    this.child.on('error', (error) => this.onerror({ message: error.message, preventDefault() {} }))
    running.add(this)
  }
  postMessage(data, transfers) {
    this.child.postMessage(data, transfers)
  }
  terminate() {
    running.delete(this)
    return this.child.terminate()
  }
}
before(() => {
  globalThis.Worker = BrowserWorker
})
function sample(rate = 16000, kind = 'mix', pitches = [53, 56, 60, 63]) {
  const pcm = new Float32Array(Math.round((rate * pitches.length) / 2))
  let seed = 235
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1
  let prev = 0
  for (const [i, pitch] of pitches.entries()) {
    const hz = 440 * 2 ** ((pitch - 69) / 12)
    for (let j = 0; j < rate * 0.5; j++) {
      const t = j / rate
      const phase = 2 * Math.PI * hz * t + 0.2 * Math.sin(32 * t)
      const amp = Math.max(0, Math.min(1, t / 0.015, (0.48 - t) / 0.015))
      const hum = 0.2 * amp * (Math.sin(phase) + 0.4 * Math.sin(2 * phase) + 0.1 * Math.sin(3 * phase))
      const hit =
        i % 2 === 0
          ? 0.7 *
            (Math.sin(370 * t + 21 * (1 - Math.exp(-38 * t))) * Math.exp(-18 * t) +
              0.25 * rand() * Math.exp(-280 * t))
          : (0.3 * Math.sin(1200 * t) + 0.6 * rand()) * Math.exp(-20 * t)
      const next = rand()
      const hiss = t >= 0.25 && t < 0.335 ? 0.2 * (next - prev) * Math.exp(-55 * (t - 0.25)) : 0
      prev = next
      pcm[Math.round(i * rate * 0.5) + j] = (kind === 'beats' ? 0 : hum) + (kind === 'voice' ? 0 : hit + hiss)
    }
  }
  return {
    length: pcm.length,
    sampleRate: rate,
    numberOfChannels: 1,
    duration: pcm.length / rate,
    getChannelData: () => pcm,
    copyFromChannel(out, index, start) {
      out.set(pcm.subarray(start, start + out.length))
    },
  }
}

function microphone(rate = 16000, grant) {
  const state = { opens: 0, released: 0, closed: 0 }
  const track = Object.assign(new EventTarget(), { stop: () => state.released++ })
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] }
  const mediaDevices = {
    async getUserMedia({ audio }) {
      state.options = audio
      state.opens++
      if (grant) await grant.promise
      return stream
    },
  }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices } })
  globalThis.AudioWorkletNode = class {
    constructor() {
      state.node = this
      this.port = {
        postMessage: (data) => {
          if (data === 'stop') queueMicrotask(() => this.port.onmessage({ data: { done: true } }))
          else state.plan = data
        },
        close: () => state.closed++,
      }
    }
    connect() {}
    disconnect() {}
  }
  const offline = new OfflineAudioContext(2, rate, rate)
  const ctx = {
    sampleRate: rate,
    currentTime: 0,
    async resume() {},
    audioWorklet: { async addModule() {} },
    createMediaStreamSource: () => ({ connect() {}, disconnect() {} }),
    createBuffer: offline.createBuffer.bind(offline),
    decodeAudioData: offline.decodeAudioData.bind(offline),
  }
  state.feed = async (pcm) => {
    const n = state.plan.live ? Math.max(1, Math.round((rate * 0.011) / 128)) * 128 : 2048
    for (let i = 0; i < pcm.length; i += n) {
      const worker = Array.from(running)[0]
      const frame = worker && new Promise((resolve) => (worker.resolve = resolve))
      const input = pcm.subarray(i, i + n)
      let peak = 0
      const samples = Int16Array.from({ length: input.length * 2 }, (_, j) => {
        const value = input[j >> 1]
        peak = Math.max(peak, Math.abs(value))
        return Math.round(value * 32767)
      })
      state.node.port.onmessage({ data: { buffer: samples.buffer, used: samples.length, peak } })
      if (frame) await frame
    }
  }
  return { ctx, state, track }
}

test('a guide must be a local, bounded, decodable mono or stereo recording', async () => {
  const file = new Blob(['guide'])
  let chosen = sample()
  const ctx = {
    async decodeAudioData() {
      return chosen
    },
  }
  assert.equal(await readGuide(file, ctx), chosen)
  await assert.rejects(readGuide('https://invalid.test/', ctx), /local/)
  await assert.rejects(readGuide(new Blob([]), ctx), /local/)
  await assert.rejects(readGuide(file, ctx, AbortSignal.abort()), { name: 'AbortError' })
  for (const invalid of [
    { length: 0 },
    { length: 30 * 16000 + 1 },
    { numberOfChannels: 3 },
    { sampleRate: 192000 },
  ]) {
    chosen = { ...sample(), ...invalid }
    await assert.rejects(readGuide(file, ctx), /guide/)
  }
  ctx.decodeAudioData = () => {
    throw Error('broken')
  }
  await assert.rejects(readGuide(file, ctx), /decode/)
})

test('singing over simultaneous mouth percussion recovers note and hit timing with or without cleanup', async () => {
  for (const rate of [8000, 44100, 96000]) {
    const original = sample(rate)
    const pcm = original.getChannelData().slice(),
      progress = []
    const { melody, drums } = await analyzeGuide(original, {
      bpm: 90,
      clean: rate !== 44100,
      onProgress: (f) => progress.push(f),
    })
    assert.deepEqual(
      melody.map((n) => n.pitch),
      [53, 56, 60, 63],
    )
    assert.deepEqual(
      drums.map((n) => n.pitch),
      [36, 42, 38, 42, 36, 42, 38, 42],
    )
    for (const list of [melody, drums]) {
      for (const [i, n] of list.entries()) {
        assert.ok(Math.abs(n.start - (3 * i) / list.length) < 0.03)
        assert.equal(!!n.unpitched, list === drums)
        assert.ok(n.velocity > 0 && n.velocity <= 1 && n.duration > 0 && n.start + n.duration <= 3)
      }
    }
    assert.deepEqual(original.getChannelData(), pcm)
    assert.equal(progress[0], 0)
    assert.equal(progress.at(-1), 1)
    assert.ok(progress.every((x, i) => i === 0 || x >= progress[i - 1]))
  }
})

test('drum resonance does not add notes, and sung syllables do not add drums', async () => {
  const beats = await analyzeGuide(sample(16000, 'beats'), { bpm: 120 })
  const voice = await analyzeGuide(sample(16000, 'voice'), { bpm: 120 })
  assert.deepEqual(beats.melody, [])
  assert.equal(beats.drums.length, 8)
  assert.deepEqual(voice.drums, [])
  assert.deepEqual(
    voice.melody.map((n) => n.pitch),
    [53, 56, 60, 63],
  )
})

test('silence, invalid tempo and mid-analysis cancellation leave no worker', async () => {
  const silent = sample()
  silent.getChannelData().fill(0)
  await assert.rejects(analyzeGuide(silent, { bpm: 120 }), /No clear/)
  await assert.rejects(analyzeGuide(silent, { bpm: 0 }), /tempo/)
  const controller = new AbortController()
  await assert.rejects(
    analyzeGuide(sample(), {
      bpm: 120,
      signal: controller.signal,
      onProgress: (f) => {
        if (f > 0.2) controller.abort()
      },
    }),
    { name: 'AbortError' },
  )
})

test('live previews fire once per onset and retain the original PCM independently', async () => {
  for (const kind of ['voice', 'beats']) {
    const { ctx, state } = microphone()
    const observed = [],
      meter = []
    const capture = await listenGuide(ctx, {
      bpm: 120,
      deviceId: 'test',
      onNote: (n) => observed.push(n),
      onTime: (t, level) => meter.push([t, level]),
    })
    assert.deepEqual(state.options.deviceId, { exact: 'test' })
    assert.equal(state.plan.live, true)
    const pcm = sample(16000, kind).getChannelData()
    await state.feed(pcm)
    assert.deepEqual(
      observed.map((n) => n.pitch),
      kind === 'voice' ? [53, 56, 60, 63] : [36, 42, 38, 42, 36, 42, 38, 42],
    )
    assert.ok(meter.length > 1 && meter.every(([t, level]) => t > 0 && t <= 2 && level >= 0 && level <= 1))
    capture.stop()
    capture.stop()
    const raw = await capture.done
    assert.equal(raw.length, pcm.length)
    assert.ok(raw.getChannelData(0).every((v, i) => Math.abs(v - pcm[i]) < 0.0001))
    assert.equal(state.released, 1)
    assert.equal(state.closed, 1)
  }
})

test('closing while permission is pending returns immediately and releases a late grant', async () => {
  const grant = Promise.withResolvers()
  const { ctx, state } = microphone(16000, grant)
  const control = new AbortController()
  const opening = listenGuide(ctx, { bpm: 120, signal: control.signal })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(state.opens, 1)
  control.abort()
  await assert.rejects(opening, { name: 'AbortError' })
  grant.resolve()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(state.released, 1)
  assert.equal(state.node, undefined)
})

test('active cancellation releases the mic without keeping the take', async () => {
  const { ctx, state } = microphone()
  const controller = new AbortController()
  const take = await listenGuide(ctx, { bpm: 120, signal: controller.signal, onNote: () => {} })
  controller.abort()
  assert.equal(state.released, 1)
  await assert.rejects(take.done, { name: 'AbortError' })
})

test('a block straddling 30 seconds stops capture even when the meter fails', async () => {
  const { ctx, state } = microphone(8000)
  const take = await listenGuide(ctx, {
    bpm: 120,
    onTime: () => {
      throw Error('Meter hidden')
    },
  })
  assert.equal(state.plan.live, false)
  await state.feed(new Float32Array(30 * 8000 + 200).fill(0.15))
  const raw = await take.done
  assert.equal(raw.duration, 30)
  assert.equal(state.released, 1)
})

test('hardware disconnect uses the complete blocks and reports the interruption', async () => {
  const { ctx, state, track } = microphone()
  const warnings = []
  const take = await listenGuide(ctx, { bpm: 120, onWarning: (message) => warnings.push(message) })
  await state.feed(new Float32Array(16000).fill(0.1))
  track.dispatchEvent(new Event('ended'))
  assert.equal((await take.done).duration, 1)
  assert.match(warnings.join(' '), /stopped early/)
  assert.equal(state.released, 1)
})
