import test from 'node:test'
import assert from 'node:assert/strict'
import { note, normalize, project } from '../src/music.js'
import { takeGroup } from '../src/take-model.js'
import { sketchSeconds } from '../src/voice-limits.js'
import { splitVoice } from '../src/voice-masks.js'
import {
  interpretVoice,
  separateVoices,
  rejectBeatSpill,
  sketchParts,
  sketchTrack,
} from '../src/voice-studio.js'

test('Only detected overlapping notes form harmony, without splitting a sustained line', () => {
  const pedal = note(55, 0, 3),
    lead = [note(65, 0, 1), note(69, 1, 2), note(52, 2.98, 1)]
  const harmony = note(61, 1, 2)
  const original = [pedal, ...lead, harmony]
  const before = structuredClone(original)
  const result = separateVoices(original, 120)
  assert.deepEqual(result.lead, lead)
  assert.deepEqual(result.harmony, [pedal, harmony])
  assert.deepEqual(original, before)
  assert.deepEqual(separateVoices(lead, 120).harmony, [])
})
test('Short weak bleed near a hit is rejected while strong runs and isolated short notes survive', () => {
  const low = note(52, 1, 0.12, 0.32)
  const musical = [note(66, 0, 1), note(68, 1.1, 1), note(60, 2.25, 0.16, 0.37), note(63, 2.44, 0.16)]
  const attacks = [1, 2.25].map((start) => ({ start }))
  assert.deepEqual(rejectBeatSpill([musical[0], low, ...musical.slice(1)], attacks, 120), musical)
  assert.deepEqual(rejectBeatSpill([low], attacks, 120), [low])
  assert.equal(rejectBeatSpill([low, ...musical.slice(1)], [], 120).length, 4)
})
test('An imported take stays aligned through normalization, routing and empty-part handling', () => {
  const raw = {
    t: { volume: -3 },
    c: { takeId: '26712d7a-003f-4749-9efe-d7620983dbea', start: 5.75, duration: 4 },
  }
  const parts = sketchParts({ lead: [note(60, 0, 1)], hits: [note(36, 0, 1), note(42, 3.875, 0.5)] }, 4)
  assert.deepEqual(
    parts.map((p) => p.role),
    ['vocalLead', 'mouthKick', 'mouthHat'],
  )
  const tracks = [{ role: 'humWav', id: 'voice' }, { role: 'beatWav', id: 'beat' }, ...parts].map((p, i) =>
    sketchTrack(raw, p, i),
  )
  const p = normalize({ ...project(), tracks })
  const set = takeGroup(p, p.tracks[0].clips[0])
  assert.equal(set.mouthHat.c.notes[0].duration, 0.125)
  assert.equal(set.humWav.c.audioId, 'voice')
  assert.equal(set.mouthKick.t.instrument, 'drums')
  assert.equal(set.vocalLead.c.takePart, 'voice')
  assert(p.tracks.every((t) => t.mute && t.clips[0].start === 5.75))
})
test('Full-scale recordings yield bounded complementary masks before WAV conversion', () => {
  const pcm = Float32Array.from({ length: 16000 }, (_, i) => Math.sign(Math.sin(i * 0.15)))
  const { tonal, percussion } = splitVoice([pcm], 16000)
  assert(
    pcm.every(
      (v, i) =>
        Math.abs(tonal[0][i]) <= 1 &&
        Math.abs(percussion[0][i]) <= 1 &&
        Math.abs(v - tonal[0][i] - percussion[0][i]) < 1e-6,
    ),
  )
})
test('Song-length limits and cancellation apply before a worker or track is created', async () => {
  assert.deepEqual([44100, 48000, 96000].map(sketchSeconds), [300, 300, 150])
  const controller = new AbortController()
  const run = (duration) =>
    interpretVoice({ duration, sampleRate: 48000 }, 120, 2 * duration, { kind: 'mix' }, null, {
      signal: controller.signal,
    })
  await assert.rejects(run(301), /300 seconds/)
  controller.abort()
  await assert.rejects(run(300), { name: 'AbortError' })
})
