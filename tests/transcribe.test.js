import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { Worker as NodeWorker } from 'node:worker_threads'
import { transcribe } from '../src/transcribe.js'

// Run the production Web Worker in a real thread, translating only the browser
// message API. Buffer transfer and termination semantics remain asynchronous.
const workerDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'Worker')
const workers = new Set()
class TestWorker {
  constructor(url, { type }) {
    assert.equal(type, 'module')
    const startup = [
      "import {parentPort} from 'node:worker_threads'",
      'globalThis.WorkerGlobalScope = class {}',
      'globalThis.self = globalThis',
      'globalThis.postMessage = value => parentPort.postMessage(value)',
      'await import(' + JSON.stringify(url.href) + ')',
      "parentPort.on('message', data => self.onmessage({data}))",
    ].join('\n')
    this.worker = new NodeWorker(new URL('data:text/javascript,' + encodeURIComponent(startup)))
    workers.add(this)
    this.worker.on('message', (data) => this.onmessage({ data }))
    this.worker.on('error', (err) => this.onerror({ message: err.message, preventDefault() {} }))
  }
  postMessage(data, transfers) {
    this.worker.postMessage(data, transfers)
  }
  terminate() {
    workers.delete(this)
    return this.worker.terminate()
  }
}
before(() => {
  globalThis.Worker = TestWorker
})
after(() => {
  if (workerDescriptor) Object.defineProperty(globalThis, 'Worker', workerDescriptor)
  else delete globalThis.Worker
  assert.equal(workers.size, 0)
})

function buffer(seconds, sampleRate = 44100, stereo = false) {
  const length = Math.round(seconds * sampleRate)
  const pcm = new Float32Array(length)
  const reads = []
  function add(start, duration, fn) {
    const offset = Math.round(start * sampleRate)
    for (let i = 0; i < Math.round(duration * sampleRate) && i + offset < length; i++)
      pcm[i + offset] += fn(i / sampleRate)
  }
  function tone(start, duration, pitch, amp = 0.2) {
    const hz = 440 * 2 ** ((pitch - 69) / 12)
    add(start, duration, (t) => amp * Math.sin(2 * Math.PI * hz * t))
  }
  function copyFromChannel(chunk, ch, pos) {
    assert.ok(chunk.length <= 262144 && pos + chunk.length <= length)
    reads.push({ pos, length: chunk.length, ch })
    chunk.set(pcm.subarray(pos, pos + chunk.length))
    if (ch === 1) for (let i = 0; i < chunk.length; i++) chunk[i] *= -1
  }
  return { sampleRate, length, pcm, tone, add, reads, copyFromChannel, numberOfChannels: stereo ? 2 : 1 }
}

function close(actual, expected, tolerance = 0.035) {
  assert.ok(Math.abs(actual - expected) < tolerance, actual + ' vs ' + expected)
}
test('melody preserves rests, legato transitions, velocity and the clip-relative timeline', async () => {
  const src = buffer(2.5)
  src.tone(0.25, 0.5, 60)
  src.tone(0.75, 0.5, 64)
  src.tone(1.5, 0.375, 67, 0.08)
  src.tone(2, 0.375, 67)
  const original = src.pcm.slice()
  const { notes, duration, mode } = await transcribe(src, { bpm: 120 })
  assert.equal(mode, 'melody')
  assert.equal(duration, 5)
  assert.deepEqual(
    notes.map((n) => n.pitch),
    [60, 64, 67, 67],
  )
  ;[0.5, 1.5, 3, 4].forEach((at, i) => close(notes[i].start, at))
  ;[1, 1, 0.75, 0.75].forEach((d, i) => close(notes[i].duration, d))
  assert.ok(notes[2].velocity < notes[3].velocity)
  assert.deepEqual(src.pcm, original)
})
test('trimmed source offsets in seconds, clip boundaries in beats, optional snap and opposite-phase stereo', async () => {
  const src = buffer(4, 48000, true)
  src.tone(0, 1, 47)
  src.tone(1.04, 0.42, 57)
  src.tone(1.6, 1.5, 62)
  const { notes, duration } = await transcribe(src, {
    mode: 'melody',
    bpm: 100,
    offset: 1,
    duration: 2,
    grid: 0.25,
  })
  assert.equal(duration, 2)
  assert.deepEqual(
    notes.map((n) => [n.pitch, n.start, n.duration]),
    [
      [57, 0, 0.75],
      [62, 1, 1],
    ],
  )
  assert.deepEqual(src.reads, [
    { pos: 48000, length: 57600, ch: 0 },
    { pos: 48000, length: 57600, ch: 1 },
  ])
})
test('polyphonic analysis separates triads, preserves a tied tone and filters weaker harmonic overtones', async () => {
  const src = buffer(2, 22050)
  for (const pitch of [60, 64]) {
    src.tone(0, 0.8, pitch)
    src.tone(0, 0.8, pitch + 12, 0.055)
  }
  src.tone(0, 1.8, 67)
  for (const pitch of [59, 62]) src.tone(1, 0.8, pitch)
  const { notes } = await transcribe(src, { bpm: 120, mode: 'harmony', grid: 0.125 })
  assert.deepEqual(
    notes.map((n) => n.pitch),
    [60, 64, 67, 59, 62],
  )
  assert.equal(notes[2].duration, 3.625)
  assert.equal(notes[3].start, 2)
  assert.equal(notes[4].start, 2)
})
test('drum onsets map kick, snare and hi-hat to GM and preserve unsnapped timing', async () => {
  const src = buffer(2)
  let state = 42
  const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2147483648 - 1
  const kick = (t) => 0.9 * Math.sin(298 * t + 31 * (1 - Math.exp(-39 * t))) * Math.exp(-8.6 * t)
  const snare = (t) => (0.4 * Math.sin(1160 * t) + 0.4 * rand()) * Math.exp(-16 * t)
  let last = 0
  const hat = (t) => {
    const x = rand()
    const v = 0.25 * (x - last) * Math.exp(-58 * t)
    last = x
    return v
  }
  src.add(0, 0.45, kick)
  src.add(0.252, 0.15, hat)
  src.add(0.513, 0.35, snare)
  src.add(1, 0.45, kick)
  src.add(1.251, 0.15, hat)
  src.add(1.5, 0.35, snare)
  const { notes } = await transcribe(src, { mode: 'drums', bpm: 120 })
  assert.deepEqual(
    notes.map((n) => n.pitch),
    [36, 42, 38, 36, 42, 38],
  )
  ;[0, 0.504, 1.026, 2, 2.502, 3].forEach((at, i) => close(notes[i].start, at, 0.012))
})
test('sustained bass across chunk boundaries, progress and silence', async () => {
  const src = buffer(6, 96000)
  src.tone(0.5, 5, 33)
  src.tone(0.5, 5, 45, 0.07)
  const progress = []
  const { notes } = await transcribe(src, { bpm: 90, onProgress: (n) => progress.push(n) })
  assert.deepEqual(
    notes.map((n) => n.pitch),
    [33],
  )
  close(notes[0].duration, 7.5)
  assert.equal(src.reads.length, 3)
  assert.equal(progress[0], 0)
  assert.equal(progress.at(-1), 1)
  assert.deepEqual(
    progress,
    [...progress].sort((a, b) => a - b),
  )
  assert.deepEqual((await transcribe(buffer(1, 8000), { bpm: 120 })).notes, [])
})
test('invalid or oversized audio, bad PCM and cancellation fail cleanly', async () => {
  const src = buffer(1, 8000)
  for (const invalid of [
    { offset: 2 },
    { mode: 'none' },
    { bpm: Infinity },
    { duration: -1 },
    { grid: NaN },
  ]) {
    await assert.rejects(transcribe(src, { bpm: 120, ...invalid }))
  }
  await assert.rejects(transcribe({ ...src, length: 8000 * 601 }, { bpm: 120 }), /10 minutes/)
  assert.equal(src.reads.length, 0)
  src.pcm[0] = NaN
  await assert.rejects(transcribe(src, { bpm: 120 }), /invalid PCM/)
  const c = new AbortController()
  const signal = c.signal
  await assert.rejects(transcribe(src, { bpm: 120, signal, onProgress: () => c.abort() }), {
    name: 'AbortError',
  })
  await assert.rejects(transcribe(src, { bpm: 120, signal }), { name: 'AbortError' })
  assert.equal(src.reads.length, 1)
  assert.equal(workers.size, 0)
})
