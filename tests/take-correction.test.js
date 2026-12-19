import { test } from 'node:test'
import assert from 'node:assert/strict'
import { correctMelody } from '../src/take-correction.js'

const settings = { bpm: 120, root: 0, scale: 'Major' }
const phrase = (pitches, duration = 0.5) =>
  pitches.map((pitch, i) => ({
    pitch,
    start: i * duration,
    duration,
    velocity: 0.42 + (i % 5) * 0.1,
  }))
const line = () => phrase([60, 62, 63, 65, 67])
const pitches = (notes) => notes.map((n) => n.pitch)

test('correction changes pitch only, preserving expression, relative timing and original order', async () => {
  const notes = line()
  notes[2].duration = 0.313
  notes[2].start += 0.009
  notes[2].velocity = 0.81423
  notes[2].label = 'Private song name'
  notes.reverse()
  const original = structuredClone(notes)
  let calls = 0
  const ask = async ({ prompt, ...rest }) => {
    calls++
    assert.deepEqual(rest, { edit: false, context: {}, tools: {} })
    assert.match(prompt, /C Major melody: 60,62,\?,65,67/)
    assert.match(prompt, /157 ms/)
    assert.match(prompt, /Allowed MIDI pitches: 64\./)
    assert.doesNotMatch(prompt, /Private|0\.81423|0\.009|120/)
    return ' 64\n'
  }
  const result = await correctMelody(notes, { ...settings, ask, project: 'Private' })
  assert.equal(calls, 1)
  assert.equal(result.changes, 1)
  assert.deepEqual(notes, original)
  original[2].pitch = 64
  assert.deepEqual(result.notes, original)
  assert.notEqual(result.notes[1], notes[1])
})

test('the model can choose either valid neighbor or decline an ambiguous correction', async () => {
  const notes = phrase([60, 60, 63, 65, 67])
  for (const choice of [62, '64', '0']) {
    const result = await correctMelody(notes, {
      ...settings,
      ask: ({ prompt }) => {
        assert.match(prompt, /Allowed MIDI pitches: 62,64\./)
        return choice
      },
    })
    assert.equal(result.changes, choice === '0' ? 0 : 1)
    assert.deepEqual(pitches(result.notes), [60, 60, Number(choice) || 63, 65, 67])
  }
})

test('the selected key and scale set the available pitches, with no project context', async () => {
  const notes = phrase([62, 64, 66, 67, 69])
  const result = await correctMelody(notes, {
    ...settings,
    root: 2,
    scale: 'Minor',
    ask: ({ prompt }) => {
      assert.match(prompt, /D Minor/)
      return 65
    },
  })
  assert.deepEqual(pitches(result.notes), [62, 64, 65, 67, 69])
  assert.equal((await correctMelody(notes, { ...settings, root: 2 })).changes, 0)
})

test('preserves stable, sustained, separated, overlapping and chromatic passages without any request', async () => {
  const gap = line(),
    overlap = line()
  gap[2].duration = 0.04
  gap[3].start += 0.21
  overlap[2].duration += 0.1
  for (const notes of [
    [],
    phrase([61]),
    phrase([63, 62]),
    phrase([60, 62, 64]),
    phrase([60, 61, 62]),
    phrase([62, 61, 60]),
    phrase([60, 63, 63, 65]),
    phrase([60, 63, 65], 1.5),
    phrase([60, 75, 65]),
    gap,
    overlap,
  ]) {
    const result = await correctMelody(notes, { ...settings, ask: () => assert.fail('No model needed') })
    assert.deepEqual(result, { notes, changes: 0 })
  }
})

test('rejects invalid model output and discards all prior corrections on failure', async () => {
  for (const reply of [
    undefined,
    null,
    true,
    {},
    [64],
    { action: 'setNote', pitch: 64 },
    '64 more words',
    '6.4e1',
    '064',
    '64\n65',
    '-1',
    128,
    NaN,
    Infinity,
    64.5,
    63,
    62,
    '72',
  ])
    await assert.rejects(correctMelody(line(), { ...settings, ask: () => reply }), /allowed MIDI pitch/)
  const notes = phrase([60, 62, 63, 65, 67, 65, 63, 62, 60])
  const original = structuredClone(notes)
  const replies = ['64', '90']
  await assert.rejects(
    correctMelody(notes, { ...settings, ask: () => replies.shift() }),
    /allowed MIDI pitch/,
  )
  assert.equal(replies.length, 0)
  assert.deepEqual(notes, original)
})

test('long takes bound the number of model calls and the size of each question', async () => {
  const notes = phrase(Array.from({ length: 30 }, () => [60, 62, 63, 65, 67]).flat())
  let calls = 0
  const result = await correctMelody(notes, {
    ...settings,
    ask: ({ prompt }) => {
      calls++
      assert.ok(prompt.length < 250)
      assert.match(prompt, /60,62,\?,65,67/)
      return '64'
    },
  })
  assert.equal(calls, 8)
  assert.equal(result.changes, calls)
  assert.equal(result.notes.length, notes.length)
  assert.ok(result.notes.every((n, i) => Math.abs(n.pitch - notes[i].pitch) <= 1))
})

test('aborting before or during inference rejects promptly and never schedules more work', async () => {
  const notes = phrase([60, 62, 63, 65, 67, 65, 63, 62, 60])
  const original = structuredClone(notes)
  const controller = new AbortController()
  const waiting = Promise.withResolvers()
  let calls = 0
  const options = {
    ...settings,
    signal: controller.signal,
    ask: () => {
      calls++
      return waiting.promise
    },
  }
  const pending = correctMelody(notes, options)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  waiting.resolve('64')
  await assert.rejects(correctMelody(notes, options), { name: 'AbortError' })
  assert.equal(calls, 1)
  assert.deepEqual(notes, original)
})

test('invalid input, disconnected models and inference errors cannot yield a corrected copy', async () => {
  for (const extra of [{ root: 12 }, { root: -1 }, { scale: 'constructor' }, { bpm: 0 }, { bpm: NaN }])
    await assert.rejects(correctMelody(line(), { ...settings, ...extra }), /tempo/)
  for (const extra of [
    { pitch: 64.5 },
    { pitch: 128 },
    { start: -1 },
    { duration: Infinity },
    { velocity: 'SECRET' },
  ]) {
    const notes = line()
    Object.assign(notes[1], extra)
    await assert.rejects(correctMelody(notes, settings), /invalid MIDI/)
  }
  await assert.rejects(correctMelody(line(), settings), /Connect a model/)
  await assert.rejects(
    correctMelody(line(), {
      ...settings,
      ask: async () => {
        throw Error('Offline')
      },
    }),
    /Offline/,
  )
})
