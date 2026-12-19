import test, { after, before, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { Worker as NodeWorker } from 'node:worker_threads'
import { liveAnalysis, analyzeTake, cleanTake } from '../src/take-analysis.js'

// Exercise both transfers across a real thread. Only the worker's browser
// messaging surface is replaced.
const saved = Object.getOwnPropertyDescriptor(globalThis, 'Worker')
const running = new Set()
class BrowserWorker {
  constructor(url, { type }) {
    assert.equal(type, 'module')
    const launch = [
      "import {parentPort} from 'node:worker_threads'",
      'globalThis.self = globalThis',
      'self.postMessage = (data, transfer) => parentPort.postMessage(data, transfer)',
      'await import(' + JSON.stringify(url.href) + ')',
      "parentPort.on('message', data => self.onmessage({ data }))",
    ].join('\n')
    this.child = new NodeWorker(new URL('data:text/javascript,' + encodeURIComponent(launch)))
    this.child.on('message', (data) => this.onmessage({ data }))
    this.child.on('error', (error) => this.onerror({ message: error.message }))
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
afterEach(() => {
  globalThis.Worker = BrowserWorker
  assert.equal(running.size, 0)
})
after(() => {
  if (saved) Object.defineProperty(globalThis, 'Worker', saved)
  else delete globalThis.Worker
})

function take(length, numberOfChannels = 2, sampleRate = 48000) {
  const pcm = new Int16Array(2 * length)
  for (let i = 0; i < length; i++) {
    const hz = i < length / 2 ? 440 : 523.251
    const x = Math.round(10000 * Math.sin((2 * Math.PI * hz * i) / sampleRate))
    pcm[2 * i] = x
    pcm[2 * i + 1] = numberOfChannels === 2 ? -x : x
  }
  let reads = 0
  return {
    length,
    numberOfChannels,
    sampleRate,
    pcm,
    get reads() {
      return reads
    },
    copyFromChannel(channel, index, start) {
      assert.ok(index < numberOfChannels && channel.length <= 131072 && start + channel.length <= length)
      reads++
      for (let j = 0; j < channel.length; j++) channel[j] = pcm[2 * (j + start) + index] / 32768
    },
  }
}

test('live and post-recording melody results agree through legato and a partial final block', async () => {
  const src = take(48023)
  const raw = src.pcm.slice()
  const frames = []
  const job = liveAnalysis(src.sampleRate, 120, (frame) => frames.push(frame))
  for (let i = 0; i < src.pcm.length; i += 4096) assert.ok(job.push(src.pcm.subarray(i, i + 4096)))
  const done = job.finish()
  assert.equal(job.finish(), done)
  assert.equal(job.push(src.pcm.subarray(0, 4096)), false)
  const result = await done
  assert.equal(frames.length, Math.ceil(src.length / 2048))
  assert.ok(frames.some((f) => f.pitch === 69) && frames.some((f) => f.pitch === 72))
  assert.deepEqual(
    result.notes.map((n) => n.pitch),
    [69, 72],
  )
  assert.deepEqual(result, await analyzeTake(src, 120))
  assert.deepEqual(src.pcm, raw)
})

test('voice and gate choices reach both workers and leave the original untouched', async () => {
  const src = take(24000)
  for (let i = 0; i < src.length; i++) {
    const hz = i < 12000 ? 60 : 440
    src.pcm[2 * i] = src.pcm[2 * i + 1] = Math.round(
      (i < 12000 ? 10000 : 500) * Math.sin((i * 2 * Math.PI * hz) / 48000),
    )
  }
  const original = src.pcm.slice()
  for (const [pitch, expected] of [
    [{ voice: true, gateDb: -55, response: 'fast' }, [69]],
    [{ voice: true, gateDb: -32, response: 'steady' }, []],
    [{ voice: false, gateDb: -32 }, [35]],
  ]) {
    const live = liveAnalysis(48000, 120, null, pitch)
    for (let i = 0; i < src.pcm.length; i += 1024) assert.ok(live.push(src.pcm.subarray(i, i + 1024)))
    const first = await live.finish()
    const after = await analyzeTake(src, 120, { pitch })
    assert.deepEqual(first, after)
    assert.deepEqual(
      first.notes.map((n) => n.pitch),
      expected,
    )
  }
  assert.deepEqual(src.pcm, original)
})

test('mono, stereo, bounded slices, progress and private cleanup without touching source audio', async () => {
  for (const count of [1, 2]) {
    const src = take(131072 + 11771, count, 44100)
    const raw = src.pcm.slice(),
      progress = []
    const hints = await analyzeTake(src, 80, { onProgress: (n) => progress.push(n) })
    assert.deepEqual(
      hints.notes.map((n) => n.pitch),
      [69, 72],
    )
    assert.equal(src.reads, 2 * count)
    assert.equal(progress[0], 0)
    assert.equal(progress.at(-1), 1)
    assert.ok(progress[1] > 0 && progress[1] < 1)
    const { channels, peak } = await cleanTake(src)
    assert.equal(src.reads, 4 * count)
    assert.equal(channels.length, count)
    assert.ok(peak > 0 && peak <= 1)
    for (const ch of channels) {
      assert.ok(ch instanceof Float32Array)
      assert.equal(ch.length, src.length)
      assert.ok(ch.every(Number.isFinite))
    }
    assert.deepEqual(src.pcm, raw)
  }
})

test('abort before startup, between slices or during live capture terminates the worker', async () => {
  const src = take(200000)
  const ctl = new AbortController()
  await assert.rejects(analyzeTake(src, 120, { signal: AbortSignal.abort() }), { name: 'AbortError' })
  assert.equal(src.reads, 0)
  await assert.rejects(
    cleanTake(src, {
      signal: ctl.signal,
      onProgress: (n) => {
        if (n > 0) ctl.abort()
      },
    }),
    { name: 'AbortError' },
  )
  assert.equal(src.reads, 2)
  const job = liveAnalysis(src.sampleRate, 120)
  job.push(src.pcm.subarray(0, 4096))
  job.cancel()
  job.cancel()
  await assert.rejects(job.finish(), { name: 'AbortError' })
})

test('startup failure or slow worker cannot throw into mic capture or lose raw blocks', async () => {
  const block = new Int16Array(4096).fill(4321)
  globalThis.Worker = class {
    constructor() {
      throw Error('Worker unavailable')
    }
  }
  const errors = []
  const unavailable = liveAnalysis(44100, 120, (msg) => errors.push(msg.error))
  assert.equal(unavailable.push(block), false)
  // No unhandled rejection even when finish is requested in a later turn.
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(errors, ['Worker unavailable'])
  await assert.rejects(unavailable.finish(), /unavailable/)
  let closed = 0
  globalThis.Worker = class {
    postMessage(message, transfers) {
      if (transfers) structuredClone(message, { transfer: transfers })
    }
    terminate() {
      closed++
    }
  }
  const slow = liveAnalysis(48000, 120)
  for (let i = 0; i < 64; i++) assert.ok(slow.push(block))
  assert.equal(slow.push(block), false)
  await assert.rejects(slow.finish(), /keep up/)
  assert.equal(closed, 1)
  assert.equal(block.length, 4096)
  assert.equal(block[0], 4321)
})

test('malformed PCM, callback errors and out-of-range input close their workers', async () => {
  const src = take(48000)
  const job = liveAnalysis(src.sampleRate, 120)
  assert.equal(job.push(new Int16Array(3)), false)
  await assert.rejects(job.finish(), /stereo/)
  await assert.rejects(
    cleanTake(src, {
      onProgress: async () => {
        throw Error('Closed progress panel')
      },
    }),
    /Closed progress/,
  )
  const failed = liveAnalysis(src.sampleRate, 120, () => {
    throw Error('Preview closed')
  })
  failed.push(src.pcm.subarray(0, 4096))
  await assert.rejects(failed.finish(), /closed/)
  await assert.rejects(analyzeTake(src, 0), /tempo/)
  await assert.rejects(cleanTake({ ...src, length: 64000001 }), /Split/)
  src.copyFromChannel = (chunk) => chunk.fill(NaN)
  await assert.rejects(analyzeTake(src, 120), /invalid PCM/)
})

test('a late pitch update cannot extend the deadline for a stalled finish', async (t) => {
  let worker,
    timeout,
    terminated = false
  globalThis.Worker = class {
    constructor() {
      worker = this
    }
    postMessage() {}
    terminate() {
      terminated = true
    }
  }
  t.mock.method(globalThis, 'setTimeout', (fire, ms) => (timeout = { fire, ms }))
  const job = liveAnalysis(44100, 120)
  assert.ok(job.push(new Int16Array(4096)))
  const done = job.finish()
  assert.equal(timeout.ms, 8000)
  worker.onmessage({ data: { frame: { pitch: 69 } } })
  assert.equal(timeout.ms, 8000)
  timeout.fire()
  await assert.rejects(done, /timed out/)
  assert.equal(terminated, true)
})
