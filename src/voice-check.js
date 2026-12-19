import { wav, media } from './sound.js'
import { takeGroup } from './take-model.js'
import { normalize } from './music.js'

// Synthetic four-bar test. Never opens an input device.
export async function checkSketch({
  s,
  act,
  api,
  assert,
  audio,
  wait,
  capture,
  options,
  locked,
  importVoice,
  record,
}) {
  const $ = (q) => document.querySelector(q)
  const selected = () => s.p.tracks[s.t]?.clips[s.c]
  await act('stop')
  const ctx = audio.ensure()
  const rate = ctx.sampleRate
  const start = 4,
    length = Math.round((rate * 16 * 60) / s.p.bpm)
  const sample = ctx.createBuffer(1, length, rate)
  const data = sample.getChannelData(0)
  const pitches = [65, 68, 72, 70, 68, 67, 65, 60]
  let phase = 0,
    seed = 739,
    prev = 0
  for (let i = 0; i < length; i++) {
    const beat = (16 * i) / length
    const t = ((beat % 1) * 60) / s.p.bpm
    const gate = Math.max(0, Math.min(1, (beat % 2) * 10, (1.92 - (beat % 2)) * 10))
    phase += (Math.PI * 2 * 440 * 2 ** ((pitches[Math.floor(beat / 2)] - 69) / 12)) / rate
    const x = (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2147483648 - 1
    const k = Math.floor(beat) % 4
    const hit =
      k === 0
        ? 0.6 * Math.sin(370 * t + 21 * (1 - Math.exp(-38 * t))) * Math.exp(-18 * t) +
          x * 0.1 * Math.exp(-280 * t)
        : k === 2
          ? (Math.sin(1200 * t) * 0.28 + x * 0.52) * Math.exp(-20 * t)
          : (x - prev) * 0.26 * Math.exp(-55 * t)
    prev = x
    data[i] = 0.18 * gate * (Math.sin(phase) + 0.24 * Math.sin(phase * 2)) + hit
  }
  const original = wav(sample)
  audio.beat = start
  await act('mic')
  $('input[value=sketch]').click()
  $('#micBeatGrid').click()
  const cfg = options()
  assert(cfg.sketch?.kind === 'mix' && cfg.sketch.grid > 0, 'Voice sketch setup')
  await capture('takeSketch')
  $('#dialog').close()
  const count = s.p.tracks.length
  await locked(() => importVoice({ name: 'Beatbox and hum.wav', bytes: original }, cfg))
  const set = takeGroup(s.p, selected())
  const notes = (r) => set[r]?.c.notes.map((n) => n.pitch).join(',')
  const summary = ['vocalLead', 'mouthKick', 'mouthSnare', 'mouthHat'].map(notes)
  console.log('Voice sketch notes', JSON.stringify(summary), $('#takeTip')?.textContent)
  assert(set.humWav && set.beatWav, 'Missing audio parts')
  assert(
    summary[0] === pitches.join(',') &&
      summary[1] === '36,36,36,36' &&
      summary[2] === '38,38,38,38' &&
      summary[3] === Array(8).fill(42).join(','),
    'Unexpected sketch MIDI',
  )
  const tracks = s.p.tracks.slice(count)
  assert(
    tracks.length === 7 && tracks.every((t, i) => t.mute === !!i && t.clips[0].start === start),
    'Sketch alignment',
  )
  await wait(1200)
  await capture('takeSketchReview')
  const saved = await api.load(set.raw.c.audioId)
  assert(saved.length === original.length && saved.every((b, i) => b === original[i]), 'Raw file changed')
  const [a, b] = await Promise.all(
    [set.humWav, set.beatWav].map(async (row) => new DataView((await api.load(row.c.audioId)).buffer)),
  )
  const ref = new DataView(original.buffer)
  let residual = 0
  for (let i = 44; i < saved.length; i += 2) {
    residual = Math.max(residual, Math.abs(ref.getInt16(i, true) - a.getInt16(i, true) - b.getInt16(i, true)))
  }
  assert(residual <= 2, 'Stem timing or sample reconstruction failed')
  await act('take:mix:midi')
  assert(
    tracks.every((t, i) => t.mute === i < 3),
    'Switch MIDI',
  )
  await act('take:mix:audio')
  assert(!set.humWav.t.mute && !set.beatWav.t.mute && set.raw.t.mute && set.vocalLead.t.mute, 'Switch audio')
  await act('take:mix:raw')
  const copy = normalize({ ...s.p, tracks })
  assert(takeGroup(copy, copy.tracks[0].clips[0]).mouthHat, 'Voice sketch role lost')
  await act('take:layer:harmony')
  const layer = options()
  assert(layer.layerStart === start && layer.sketch.kind === 'harmony', 'Layer from original start')
  $('#dialog').close()
  const feed = ctx.createMediaStreamDestination(),
    tone = ctx.createOscillator()
  tone.frequency.value = 220
  tone.connect(feed)
  tone.start()
  try {
    await locked(() => record(feed.stream, true, layer))
    await wait(850)
    await act('stop')
    const harmony = takeGroup(s.p, selected())?.vocalHarmony
    assert(
      harmony && harmony.c.start === start && harmony.c.notes.some((n) => n.pitch === 57),
      'Aligned harmony recording',
    )
    await act('dismiss')
  } finally {
    tone.stop()
    tone.disconnect()
    for (const t of feed.stream.getTracks()) t.stop()
  }
  const project = { ...copy, name: 'Four bars · Beatbox and hum' }
  for (const t of project.tracks) t.clips[0].start = 0
  const checked = await api.report({ sketchProject: project })
  assert(checked.assets === 3 && checked.tracks === 7, 'Saved voice sketch')
  await act('undo')
  assert(s.p.tracks.length === count + 8, 'Undo should leave harmony WAV')
  console.log('Voice sketch passed, reconstruction max LSB', residual)
}
