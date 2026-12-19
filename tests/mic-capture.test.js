import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { captureMicrophone } from '../src/microphone.js'

const worklet = readFileSync(new URL('../src/mic-worklet.js', import.meta.url), 'utf8')

// Exercise the real processor, transferred PCM buffers and WAV writer with
// an explicit sample clock. Never open an audio device during these tests.
function recording(t, rate = 48000) {
  let Processor, processor
  const state = { stops: 0, released: 0, closed: 0, disconnected: 0 }
  const clock = {
    currentFrame: 0,
    sampleRate: rate,
    registerProcessor(name, type) {
      assert.equal(name, 'cure8-mic-tap')
      Processor = type
    },
    AudioWorkletProcessor: class {
      constructor() {
        this.port = {
          postMessage(message, transfer) {
            const data = structuredClone(message, { transfer })
            const node = state.node
            queueMicrotask(() => {
              if (!node.closed) node.port.onmessage({ data })
            })
          },
        }
      }
    },
  }
  runInNewContext(worklet, clock)
  const prev = globalThis.AudioWorkletNode
  t.after(() => {
    if (prev) globalThis.AudioWorkletNode = prev
    else delete globalThis.AudioWorkletNode
  })
  globalThis.AudioWorkletNode = class {
    constructor() {
      state.node = this
      processor = new Processor()
      this.port = {
        postMessage: (data) => processor.port.onmessage({ data }),
        close: () => {
          this.closed = true
          state.closed++
        },
      }
    }
    connect() {}
    disconnect() {
      state.disconnected++
    }
  }
  const ctx = {
    sampleRate: rate,
    async resume() {},
    audioWorklet: { async addModule() {} },
    createMediaStreamSource: () => ({ connect() {}, disconnect: () => state.disconnected++ }),
  }
  const track = new EventTarget()
  track.stop = () => state.released++
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] }
  const open = (options) => captureMicrophone(ctx, '', () => state.stops++, stream, options)
  function render(at, channels, frames = 128) {
    clock.currentFrame = at
    const out = new Float32Array(frames)
    const active = processor.process([channels.map((v) => new Float32Array(frames).fill(v))], [[out]])
    assert.ok(
      out.every((v) => v === 0),
      'no input monitoring',
    )
    return active
  }
  return { state, render, ctx, track, open }
}

test('a voice audition feeds the detector but cannot be finalized as a WAV', async (t) => {
  const { open, render, state } = recording(t)
  const tap = await open({ audition: true })
  let samples = 0
  tap.onPcm = (block) => (samples += block.length)
  tap.start(0, true)
  for (let i = 0; i < 512; i += 128) render(i, [0.5])
  await Promise.resolve()
  assert.equal(samples, 1024)
  await assert.rejects(tap.finish(), /Preview audio/)
  assert.equal(state.released, 1)
  assert.equal(state.closed, 1)
})

test('cancel while loading a preview releases the stream before creating the worklet', async (t) => {
  const { open, state } = recording(t)
  const controller = new AbortController()
  const pending = open({ audition: true, signal: controller.signal })
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(state.released, 1)
  assert.equal(state.node, undefined)
})

test('live taps batch about 11 ms on a 128-frame boundary and keep the same raw stereo WAV', async (t) => {
  for (const [rate, size] of [
    [8000, 128],
    [44100, 512],
    [48000, 512],
    [96000, 1024],
    [192000, 2048],
  ]) {
    const { open, render } = recording(t, rate)
    const capture = async (live) => {
      const tap = await open()
      const chunks = []
      tap.onPcm = (block) => chunks.push(block.length / 2)
      tap.start(45 / rate, live)
      for (let i = 0; i < 2500; i += 128) render(i, [0.5, -0.25])
      const result = tap.finish()
      assert.equal(tap.finish(), result)
      const wav = await result
      const frames = 2560 - 45
      const header = new DataView(wav.buffer)
      assert.equal(header.getUint32(24, true), rate)
      assert.equal(header.getUint32(40, true), frames * 4)
      assert.equal(chunks[0], live ? size : 2048)
      assert.equal(
        chunks.reduce((n, c) => n + c, 0),
        frames,
      )
      assert.equal(tap.seconds, frames / rate)
      assert.equal(render(2560, [1]), false)
      return wav
    }
    assert.deepEqual(await capture(true), await capture())
  }
})

test('delayed input, empty blocks and missed quanta retain exact sample positions on both channels', async (t) => {
  const { open, render, state } = recording(t)
  const tap = await open()
  tap.start(144 / 48000, true)
  const samples = []
  tap.onPcm = (block) => samples.push(...block)
  render(0, [1])
  render(128, [])
  render(256, [0.5, -0.25])
  render(384, [], 256)
  render(1280, [-1])
  const wav = await tap.finish()
  const pcm = new Int16Array(wav.buffer, 44)
  assert.deepEqual(Array.from(pcm), samples)
  assert.equal(pcm.length, (1408 - 144) * 2)
  for (let i = 144; i < 1408; i++) {
    const at = (i - 144) * 2
    const tone = i >= 256 && i < 384
    assert.equal(pcm[at], tone ? 16384 : i >= 1280 ? -32767 : 0)
    assert.equal(pcm[at + 1], tone ? -8192 : i >= 1280 ? -32767 : 0)
  }
  tap.release()
  assert.equal(state.released, 1)
  assert.equal(state.disconnected, 2)
  assert.equal(state.closed, 1)
  assert.equal(state.stops, 0)
})

test('missing input stops autonomously without creating a phantom take or unbounded silence', async (t) => {
  const { open, render, state } = recording(t)
  const tap = await open()
  tap.start(0)
  assert.equal(render(0, []), true)
  assert.equal(render(12032, []), false)
  await Promise.resolve()
  assert.equal(state.stops, 1)
  assert.equal(state.released, 1)
  await assert.rejects(tap.finish(), /disconnected/)
  assert.equal(tap.seconds, 0)
  assert.equal(render(32000, [1]), false)
})

test('an interrupted input flushes its partial final block once even when the UI is busy', async (t) => {
  const { open, render, track, state } = recording(t)
  const tap = await open()
  tap.start(0, true)
  render(0, [0.5])
  track.dispatchEvent(new Event('ended'))
  track.dispatchEvent(new Event('ended'))
  await Promise.resolve()
  assert.equal(state.stops, 1)
  assert.equal(state.released, 1)
  const pcm = new Int16Array((await tap.finish()).buffer, 44)
  assert.equal(tap.interrupted, true)
  assert.equal(pcm.length, 256)
  assert.ok(pcm.every((sample) => sample === 16384))
})

test('a stalled capture clock saves the partial block before a huge gap', async (t) => {
  const { open, render, state } = recording(t)
  const tap = await open()
  tap.start(0, true)
  render(0, [0.5])
  assert.equal(render(1e12, [1]), false)
  await Promise.resolve()
  assert.equal(state.stops, 1)
  assert.equal((await tap.finish()).length, 44 + 128 * 4)
})

test('an unplug releases the device even if neither UI nor processor responds', async (t) => {
  const { open, render, state, track } = recording(t)
  const tap = await open()
  tap.start(0, true)
  for (let i = 0; i < 512; i += 128) render(i, [0.25])
  await Promise.resolve()
  let timeout
  t.mock.method(globalThis, 'setTimeout', (fire, ms) => (timeout = { fire, ms }))
  state.node.port.postMessage = () => {}
  track.dispatchEvent(new Event('ended'))
  assert.equal(timeout.ms, 2200)
  timeout.fire()
  assert.equal(state.released, 1)
  assert.equal(state.closed, 1)
  assert.equal((await tap.finish()).length, 44 + 512 * 4)
})

test('a processor failure releases the mic and preserves complete blocks after analysis fails', async (t) => {
  const { open, render, state } = recording(t)
  const tap = await open()
  tap.start(0, true)
  tap.onPcm = () => {
    throw Error('No live analysis')
  }
  for (let i = 0; i < 1024; i += 128) render(i, [0.25])
  await Promise.resolve()
  assert.equal(tap.onPcm, null)
  state.node.onprocessorerror()
  state.node.onprocessorerror()
  assert.equal(state.released, 1)
  assert.equal(state.stops, 1)
  assert.equal((await tap.finish()).length, 44 + 1024 * 4)
})

test('setup, startup and port failures close the supplied stream without waiting for user input', async (t) => {
  const { ctx, open, state } = recording(t)
  ctx.audioWorklet.addModule = async () => {
    throw Error('Load failed')
  }
  await assert.rejects(open(), /Load failed/)
  assert.equal(state.released, 1)
  ctx.audioWorklet.addModule = async () => {}
  const retry = await open()
  assert.throws(() => retry.start(NaN), /start time/)
  assert.equal(state.released, 2)
  const tap = await open()
  tap.start(0)
  state.node.port.onmessageerror()
  await assert.rejects(tap.finish(), /Could not read/)
  assert.equal(state.released, 3)
  assert.equal(state.stops, 1)
})
