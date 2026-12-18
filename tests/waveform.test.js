import assert from 'node:assert/strict'
import test from 'node:test'
import { clipWindow } from '../src/reverse-clip.js'
import { waveLayout, WavePeaks, waveColumns } from '../src/waveform.js'

test('audio zoom keeps the sample under the pointer, even when scrolled', () => {
  const first = waveLayout(800, 800, 0, 123, 2, 96000)
  assert.deepEqual(first, { width: 1600, left: 123, limit: 480000 })
  const second = waveLayout(800, 1600, 431, 618, 1.25, 96000)
  assert.equal((second.left + 618) / second.width, (431 + 618) / 1600)
  const back = waveLayout(800, second.width, second.left, 618, 0.8, 96000)
  assert.deepEqual(back, { width: 1600, left: 431, limit: 480000 })
  assert.equal(waveLayout(800, 1600, 431, 618, null, 96000).left, 0)
  assert.equal(waveLayout(800, 1600, 431, 618, null, 96000).width, 800)
})

test('sample zoom respects clip edges and avoids oversized DOM dimensions', () => {
  assert.equal(waveLayout(800, 800, 0, 0, 100, 15).width, 800)
  assert.equal(waveLayout(800, 800, 0, 0, 100, 441).width, 2205)
  assert.equal(waveLayout(800, 800, 0, 0, 1e5, 1e9).width, 15_000_000)
  assert.equal(waveLayout(800, 1600, 800, 0, 0.75, 44100).left, 400)
  assert.equal(waveLayout(800, 1600, 0, 800, 0.8, 44100).left, 0)
})

test('a trimmed waveform shows both polarities and the two original channels independently', () => {
  const left = Float32Array.of(-1, 0.1, 0.6, 0.3, -0.2, 0.9, 0.5, -1)
  const right = Float32Array.of(1, -0.1, -0.6, -0.3, 0.2, -0.9, -0.5, 1)
  const span = clipWindow({ sampleRate: 100 }, { offset: 0.01 }, 0.06)
  const l = waveColumns(left, span, 0, 2, 3)
  const r = waveColumns(right, span, 0, 2, 3)
  assert.deepEqual(l, Float32Array.of(0.1, 0.6, -0.2, 0.3, 0.5, 0.9))
  assert.deepEqual(r, Float32Array.of(-0.6, -0.1, -0.3, 0.2, -0.9, -0.5))
  span.reversed = true
  assert.deepEqual(waveColumns(left, span, 0, 2, 3), Float32Array.of(0.5, 0.9, -0.2, 0.3, 0.1, 0.6))
  assert.deepEqual(waveColumns(right, span, 2, 2, 2), Float32Array.of(-0.3, 0.2, -0.6, -0.1))
  assert.deepEqual(left, Float32Array.of(-1, 0.1, 0.6, 0.3, -0.2, 0.9, 0.5, -1))
})

test('extending past the source puts silence on the correct side in both directions', () => {
  const source = Float32Array.of(1, -1, 0.5)
  const span = clipWindow({ sampleRate: 100 }, { offset: 0.01 }, 0.04)
  assert.deepEqual(waveColumns(source, span, 0, 2, 2), Float32Array.of(-1, 0.5, 0, 0))
  span.reversed = true
  assert.deepEqual(waveColumns(source, span, 0, 2, 2), Float32Array.of(0, 0, -1, 0.5))
})

test('cached peak blocks preserve transients inside the trim only, at arbitrary zoom', () => {
  const source = Float32Array.from({ length: 81923 }, (_, i) => Math.sin(i) * 0.6)
  source[11] = 1
  source[81900] = -1
  source[14373] = 0.98
  source[67001] = -0.96
  const peaks = new WavePeaks(source.length)
  assert.equal(peaks.add(source, 12), false)
  assert.equal(peaks.add(source, 10), false)
  assert.equal(peaks.add(source, 500), true)
  const span = clipWindow({ sampleRate: 1000 }, { offset: 0.012 }, 81.888)
  for (const reversed of [true, false]) {
    span.reversed = reversed
    const display = source.slice(span.start, span.end)
    if (reversed) display.reverse()
    for (const [first, stride, count] of [
      [0, span.frames / 71, 71],
      [678.7, 315.65, 240],
      [13, 784.8, 103],
      [0.1, 1.9, 512],
    ]) {
      const expected = new Float32Array(count * 2)
      for (let i = 0; i < count; i++) {
        const bin = display.slice(Math.floor(first + i * stride), Math.floor(first + (i + 1) * stride))
        expected[2 * i] = Math.min(...bin)
        expected[2 * i + 1] = Math.max(...bin)
      }
      assert.deepEqual(waveColumns(source, span, first, stride, count, peaks), expected)
      assert.deepEqual(waveColumns(source, span, first, stride, count), expected)
    }
  }
})
