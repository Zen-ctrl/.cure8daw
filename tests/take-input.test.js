import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TakeInput } from '../src/take-input.js'

const msg = (...data) => Uint8Array.from(data)
const note = (pitch, start, duration, velocity = 127) => ({
  pitch,
  start,
  duration,
  velocity: velocity / 127,
})

test('external note timing uses the WAV origin and tempo without quantizing notes or velocities', () => {
  const input = new TakeInput(112.5)
  input.push(msg(0x90, 43, 127), -0.01)
  input.push(msg(0x80, 43, 0), 0.01)
  input.push(msg(0x91, 0, 1), 0.125)
  const first = input.snapshot(0.25)
  assert.deepEqual(first.notes, [note(0, 0.234375, 0.234375, 1)])
  assert.equal(first.pitch, 0)
  assert.equal(first.cents, 0)
  assert.equal(first.count, 1)
  assert.equal(first.guess, 'unknown')
  assert.equal(first.confidence, 0)
  assert.ok(first.reason.includes('MIDI'))
  first.notes[0].pitch = 99
  input.push(msg(0x91, 0, 0), 0.5)
  assert.equal(input.snapshot(0.6).pitch, null)
  assert.deepEqual(input.finish(1).notes, [note(0, 0.234375, 0.703125, 1)])
})

test('simultaneous channels, chords and repeated attacks keep their own start, end and velocity', () => {
  const input = new TakeInput(120)
  input.push(msg(0x90, 67, 127), 0)
  input.push(msg(0x9f, 67, 93), 0)
  input.push(msg(0x90, 60, 73), 0.125)
  input.push(msg(0x90, 60, 88), 0.25)
  input.push(msg(0x80, 60, 50), 0.375)
  input.push(msg(0x80, 60, 0), 0.4)
  input.push(msg(0x80, 67, 0), 0.5)
  const live = input.snapshot(0.625)
  assert.equal(live.count, 4)
  assert.equal(live.pitch, 67)
  assert.deepEqual(live.notes, [
    note(67, 0, 1),
    note(67, 0, 1.25, 93),
    note(60, 0.25, 0.25, 73),
    note(60, 0.5, 0.25, 88),
  ])
  input.push(msg(0x8f, 67, 0), 0.75)
  const result = input.finish(1)
  assert.equal(result.pitch, null)
  assert.deepEqual(result.notes[1], note(67, 0, 1.5, 93))
})

test('sustain, pedal release, controller reset and panic events stay on their MIDI channel', () => {
  for (const panic of [120, 123]) {
    const input = new TakeInput(60)
    input.push(msg(0x90, 60, 127), 0)
    input.push(msg(0x92, 65, 127), 0)
    input.push(msg(0xb2, 64, 127), 0.125)
    input.push(msg(0x92, 65, 0), 0.25)
    input.push(msg(0xb2, 64, 0), 0.375)
    input.push(msg(0x92, 66, 127), 0.5)
    input.push(msg(0xb2, 64, 64), 0.625)
    input.push(msg(0x82, 66, 0), 0.75)
    input.push(msg(0x92, 67, 127), 0.875)
    input.push(msg(0xb2, 121, 0), 1)
    input.push(msg(0xb2, panic, 0), 1.25)
    assert.equal(input.snapshot(1.5).pitch, 60)
    assert.deepEqual(input.finish(2).notes, [
      note(60, 0, 2),
      note(65, 0, 0.375),
      note(66, 0.5, 0.5),
      note(67, 0.875, 0.375),
    ])
  }
})

test('finish clips held and released notes at the last captured sample and drops late or empty notes', () => {
  const input = new TakeInput(60)
  input.push(msg(0x90, 70, 127), 0.5)
  input.push(msg(0x90, 60, 127), 0.25)
  input.push(msg(0x90, 64, 127), 0.625)
  input.push(msg(0x80, 64, 0), 0.625)
  input.push(msg(0x90, 72, 127), 1)
  input.push(msg(0x90, 74, 127), 1.5)
  input.push(msg(0x80, 60, 0), 2)
  const result = input.finish(1)
  assert.equal(result.count, 2)
  assert.deepEqual(result.notes, [note(60, 0.25, 0.75), note(70, 0.5, 0.5)])
  assert.deepEqual(input.snapshot(2), result)
  assert.deepEqual(input.finish(2), result)
  assert.throws(() => input.push(msg(0x90, 1, 1), 3), /finished/)
})

test('live preview retains held keys and the latest releases within 32 notes, finish keeps every note', () => {
  const input = new TakeInput(60)
  input.push(msg(0x90, 40, 127), 0)
  for (let i = 1; i <= 80; i++) {
    input.push(msg(0x91, i, 127), i)
    input.push(msg(0x81, i, 0), i + 0.5)
  }
  const recent = input.snapshot(81)
  assert.equal(recent.notes.length, 32)
  assert.equal(recent.count, 81)
  assert.equal(recent.pitch, 40)
  assert.deepEqual(recent.notes[0], note(40, 0, 81))
  assert.equal(recent.notes[1].pitch, 50)
  assert.equal(recent.notes.at(-1).pitch, 80)
  for (let i = 0; i < 40; i++) input.push(msg(0x92, i, 127), 82)
  const chord = input.snapshot(83)
  assert.equal(chord.notes.length, 32)
  assert.equal(chord.notes[0].pitch, 8)
  assert.equal(chord.pitch, 39)
  assert.equal(input.finish(84).notes.length, 121)
})

test('unrelated and malformed messages cannot create notes or release a held note', () => {
  const input = new TakeInput(60)
  input.push(msg(0x90, 127, 127), 0)
  for (const data of [
    msg(0x90, 128, 127),
    msg(0x90, 127, 128),
    msg(0x80, 127),
    msg(0xf8),
    msg(0xe0, 127, 0),
    msg(0xb0, 7, 0),
    msg(0x90, 127, 0, 0),
    msg(127, 127, 0),
    null,
  ])
    input.push(data, 0.25)
  input.push(msg(0x90, 127, 0), NaN)
  assert.deepEqual(input.finish(1).notes, [note(127, 0, 1)])
  assert.throws(() => new TakeInput(0), /tempo/)
  assert.throws(() => new TakeInput(NaN), /tempo/)
  assert.throws(() => new TakeInput(120).finish(-1), /duration/)
  assert.throws(() => new TakeInput(120).snapshot(Infinity), /time/)
})

test('an overflowing port fails explicitly and preserves the already captured performance', () => {
  const input = new TakeInput(60)
  const key = msg(0x90, 60, 127)
  for (let i = 0; i < 100000; i++) input.push(key, i / 1000)
  assert.throws(() => input.push(key, 100), /note limit/)
  input.push(msg(0x80, 60, 0), 100)
  const result = input.finish(101)
  assert.equal(result.notes.length, 100000)
  assert.equal(result.notes.at(-1).start + result.notes.at(-1).duration, 100)
})
