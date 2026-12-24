import test from 'node:test'
import assert from 'node:assert/strict'
import {
  fromTake,
  peaksOf,
  checkLine,
  traceProject,
  joinNotes,
  snapScale,
  reviewRequest,
  proposedLine,
} from '../src/trace.js'
import { PitchTracker } from '../src/take-pitch.js'
import { makeRequest } from '../src/assistant.js'
import { editions, book } from '../src/manual/index.js'
import { setupSteps, launches } from '../src/setup-guide.js'

const tone = { start: 0.1, end: 0.8, midi: 69, velocity: 0.6 }
const key = { root: 0, scale: 'Major' }
test('Trace reuses offline tracking and preserves sub-semitone evidence at different rates', () => {
  for (const rate of [16000, 44100, 48000, 96000]) {
    const tracker = new PitchTracker(rate, 60, { voice: true })
    const contour = new Float32Array(110)
    tracker.onPitch = (i, p) => {
      contour[i] = p
    }
    const data = new Int16Array(rate * 2)
    for (let i = 0; i < rate; i++)
      data[i * 2 + 1] = Math.round(11000 * Math.sin((i * 2 * Math.PI * 445) / rate))
    for (let i = 0; i < data.length; i += 4096) tracker.push(data.subarray(i, i + 4096))
    const { notes, trace } = fromTake(
      { ...tracker.finish(), contour: contour.slice(0, 100), interval: 0.01 },
      1,
    )
    assert.equal(notes.length, 1)
    assert.equal(notes[0].midi, 69)
    assert.ok(Math.abs(trace[50].pitch - 69.1956) < 0.12)
    assert.ok(notes[0].end > 0.96 && notes[0].end <= 1)
  }
})
test('Trace preserves rests, rejects overlaps and bounds the peak display', () => {
  const { notes } = fromTake(
    { notes: [{ pitch: 69, start: 0.1, duration: 0.005, velocity: 0.5 }], contour: [], interval: 0.01 },
    1,
  )
  assert.deepEqual(notes, [])
  const peaks = peaksOf({
    length: 8192,
    numberOfChannels: 2,
    getChannelData: (c) => new Float32Array(8192).fill(c ? -0.8 : 0.1),
  })
  assert.equal(peaks.length, 2048)
  assert.ok(peaks.every((x) => x === 1))
  for (const bad of [
    { midi: 128 },
    { start: -1 },
    { end: 1.01 },
    { velocity: 0 },
    { midi: 60.5 },
    { end: NaN },
  ])
    assert.throws(() => checkLine([{ ...tone, ...bad }], 1))
  assert.throws(() => checkLine([tone, tone], 1))
  assert.equal(joinNotes([tone, { ...tone, start: 0.9, end: 1 }], 0)[0].end, 1)
  assert.equal(snapScale([{ ...tone, midi: 70 }], key)[0].midi, 69)
})
test('Trace keeps MIDI and original audio aligned at project tempo', () => {
  for (const bpm of [60, 120, 191]) {
    const result = traceProject({
      name: 'Fixture',
      bpm,
      notes: [tone],
      duration: 1,
      start: 7,
      original: true,
    })
    const [midi, source] = result.tracks
    assert.equal(source.mute, true)
    assert.equal(midi.mute, false)
    assert.equal(source.clips[0].start, 7)
    assert.equal(midi.clips[0].duration, source.clips[0].duration)
    assert.equal(midi.clips[0].notes[0].pitch, 69)
    assert.ok(Math.abs((midi.clips[0].notes[0].start * 60) / bpm - 0.1) < 1e-7)
  }
  assert.throws(() => traceProject({ duration: 1, notes: [], bpm: 120 }))
})
test('Review is note-only and cannot apply model commands or edits outside the selected window', () => {
  const line = Array.from({ length: 80 }, (_, i) => ({ ...tone, start: i * 0.25, end: i * 0.25 + 0.2 }))
  const q = reviewRequest(line, [], { ...key, name: 'not-for-model' }, 50)
  assert.equal(q.count, 24)
  assert.doesNotMatch(q.prompt, /not-for-model/)
  const next = proposedLine(line, q, '[[51,70]]')
  assert.equal(next[50].midi, 70)
  assert.equal(line[50].midi, 69)
  assert.deepEqual(proposedLine(line, q, '[]'), line)
  for (const bad of [
    '{}',
    '[[51,67]]',
    '[[51,70],[51,70]]',
    '[[0,69]]',
    '[[1,69]]',
    '[[51,69.5]]',
    '{"action":"play"}',
    'x'.repeat(4097),
  ])
    assert.throws(() => proposedLine(line, q, bad))
  const payload = { prompt: q.prompt, edit: false, context: { traceReview: true }, tools: {} }
  const { body } = makeRequest({ mode: 'bundled' }, payload)
  assert.equal(body.response_format.json_schema.schema.maxItems, 24)
  assert.ok(!body.tools)
  assert.equal(makeRequest({ mode: 'harness' }, payload).body.mode, 'ask')
  assert.equal(makeRequest({ mode: 'server', model: 'test' }, payload).body.model, 'test')
})
test('Setup offers install, upgrade and removal on all 14 desktop and browser profiles', () => {
  assert.equal(editions().length, 14)
  for (const profile of editions()) {
    const update = book(profile).guides.find((g) => g.id === 'update').steps
    for (const action of ['install', 'update', 'remove']) {
      const guide = setupSteps(profile, action, update)
      assert.ok(guide.length >= 3)
      assert.ok(guide.every((text) => text.trim()))
      if (action === 'remove')
        assert.match(
          guide.join(' '),
          profile.browser
            ? profile.firefox
              ? /about:debugging/
              : /extensions manager/
            : profile.windows
              ? /Installed apps/
              : profile.mac
                ? /Finder/
                : /AppImage/,
        )
    }
    assert.throws(() => setupSteps(profile, 'erase'))
  }
})
test('Only the two most recent distinct launches in the current profile are retained', () => {
  let saved = '[]'
  const storage = {
    getItem: () => saved,
    setItem: (_, v) => {
      saved = v
    },
  }
  const check = (version, lite) => launches({ version, lite }, false, storage)
  check('0.21.0', false)
  check('0.22.0', true)
  assert.deepEqual(check('0.23.0', false), ['0.23.0 Full', '0.22.0 Lite'])
  assert.deepEqual(check('0.23.0', false), ['0.23.0 Full', '0.22.0 Lite'])
  saved = '["bad","0.22.0 <script>"]'
  assert.deepEqual(check('0.23.0', true), ['0.23.0 Lite'])
  assert.deepEqual(
    launches({ version: '0.23.0' }, true, {
      getItem() {
        throw Error()
      },
    }),
    ['0.23.0 Browser'],
  )
})
