import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { capturePort } from '../src/take-port.js'

function source() {
  const ctx = { currentTime: 9.8 }
  const port = Object.assign(new EventTarget(), { state: 'connected' })
  const capture = capturePort(port, 120, ctx, 10)
  function send(time, pitch, velocity = 100) {
    ctx.currentTime = 10 + time
    const event = new Event('midimessage')
    Object.defineProperty(event, 'timeStamp', { value: 0 })
    port.dispatchEvent(Object.assign(event, { data: new Uint8Array([0x90, pitch, velocity]) }))
  }
  function detached() {
    assert.equal(getEventListeners(port, 'midimessage').length, 0)
    assert.equal(getEventListeners(port, 'statechange').length, 0)
  }
  return { ctx, port, capture, send, detached }
}

test('MIDI port uses the WAV timeline, skips count-in and releases listeners on stop', () => {
  const { capture, send, detached } = source()
  send(-0.1, 55)
  send(0.125, 60)
  send(0.25, 64)
  send(0.375, 60, 0)
  assert.equal(capture.snapshot().pitch, 64)
  capture.cancel()
  detached()
  send(0.39, 66)
  const take = capture.finish(0.5)
  assert.ok(take.external)
  assert.equal(take.warning, '')
  assert.deepEqual(
    take.notes.map((n) => [n.pitch, n.start, n.duration]),
    [
      [60, 0.25, 0.5],
      [64, 0.5, 0.5],
    ],
  )
})

test('disconnect closes held notes without losing earlier input or growing the live view', () => {
  const { capture, send, ctx, port, detached } = source()
  for (let i = 0; i < 84; i++) send(i / 8, 62)
  ctx.currentTime = 20.5
  port.state = 'disconnected'
  port.dispatchEvent(new Event('statechange'))
  detached()
  assert.match(capture.warning, /disconnected/)
  assert.equal(capture.snapshot().notes.length, 32)
  assert.equal(capture.snapshot().pitch, null)
  const take = capture.finish(11)
  assert.equal(take.count, 84)
  assert.equal(take.notes.at(-1).duration, 0.25)
  assert.throws(() => capturePort(port, 100, ctx, 0), /disconnected/)
})

test('empty external take stays distinguishable from internal analysis', () => {
  const { capture, detached } = source()
  const take = capture.finish(2)
  detached()
  assert.equal(take.external, true)
  assert.deepEqual(take.notes, [])
})
