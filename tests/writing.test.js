import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demo } from '../src/music.js'
import { stage, tools } from '../src/control.js'
import { makeRequest } from '../src/assistant.js'
import { lessonTrack } from '../src/lessons.js'
import { askForNotes, pitchChoices, timedNotes, lessonTopics } from '../src/writing-model.js'

const ctx = { mode: 'harmony', scale: 'Major', root: 0, start: 4, end: 6, gap: 0.5, notes: [{ pitch: 60 }] }
const session = () => ({
  p: demo(),
  t: 0,
  c: 0,
  n: -1,
  arm: 1,
  tab: 'Clip',
  progression: [],
  score: { page: 0 },
})

test('Model pitches become playable in-key chord groups inside the preview range', async () => {
  const notes = await askForNotes(
    {
      ai: async (req) => {
        const schema = makeRequest({ mode: 'bundled' }, req).body.response_format.json_schema.schema
        for(const k of ['first', 'second', 'third', 'fourth'])
          assert.ok(schema.properties[k].enum.every(n=>pitchChoices(ctx).includes(n)))
        assert.ok(schema.properties.second.enum.every(n=>!schema.properties.first.enum.includes(n)))
        assert.deepEqual(Object.keys(req.tools), ['suggestNotes'])
        return { action: 'suggestNotes', pitches: [60, 62, 64, 65] }
      },
    },
    { mode: 'bundled' },
    ctx,
  )
  assert.deepEqual(
    notes.slice(0, 3).map((n) => n.pitch),
    [60, 64, 67],
  )
  assert.equal(notes.length, 12)
  assert.ok(notes.every((n) => n.start >= 4 && n.start + n.duration <= 6))
  assert.throws(() => timedNotes(ctx, [61, 63, 60, 64]))
  assert.throws(() => timedNotes({ ...ctx, mode: 'drums' }, [36, 38, 42, 60]))
  assert.equal(timedNotes({ ...ctx, mode: 'drums' }, [36, 38, 42, 46]).length, 4)
})
test('Connected model proposals cannot combine preview and project edits', async () => {
  const n = { pitch: 60, start: 4, duration: 0.25 }
  const cmd = { action: 'suggestNotes', notes: [n] }
  const harness = { mode: 'harness' }
  const notes = await askForNotes(
    {
      ai: async (req) => {
        const { body } = makeRequest(harness, req)
        assert.deepEqual(body.context, { completion: ctx, writingRequest: true })
        assert.deepEqual(body.tools, { suggestNotes: tools.suggestNotes })
        return { commands: [cmd] }
      },
    },
    harness,
    ctx,
  )
  assert.deepEqual(notes, [n])
  await assert.rejects(
    askForNotes({ ai: async () => ({ commands: [cmd, { action: 'addTrack' }] }) }, harness, ctx),
  )
  await assert.rejects(askForNotes({}, { mode: 'off' }, ctx))
  const s = session(),
    saved = structuredClone(s)
  assert.equal(stage(s, cmd, 0).control.action, 'suggestNotes')
  for (const bad of [
    { pitch: 128 },
    { pitch: 2.5 },
    { start: NaN },
    { velocity: 2 },
    { duration: -1 },
    { file: 'any' },
  ])
    assert.throws(() => stage(s, { ...cmd, notes: [{ ...n, ...bad }] }, 0))
  assert.throws(() => stage(s, { commands: [cmd, { action: 'melody' }] }, 0))
  assert.deepEqual(s, saved)
})
test('Practice examples leave source projects untouched and assistant must request review', () => {
  const s = session(),
    saved = structuredClone(s)
  for (const topic of lessonTopics) {
    const lane = lessonTrack(s.p, topic)
    assert.equal(lane.clips[0].notes.length, topic === 'drums' ? 16 : topic === 'harmony' ? 12 : 8)
    assert.equal(stage(s, { action: 'lesson', topic }, 0).requiresReview, true)
  }
  assert.equal(stage(s, { action: 'renderOptions' }, 0).requiresReview, true)
  assert.throws(() => stage(s, { action: 'lesson', topic: 'os' }, 0))
  assert.throws(() => stage(s, { action: 'renderOptions', path: 'unsafe' }, 0))
  assert.deepEqual(s, saved)
})
