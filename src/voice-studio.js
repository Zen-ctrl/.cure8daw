import { analyzeTake, sketchTake } from './take-analysis.js'
import { transcribe } from './transcribe.js'
import { takeNotes } from './take-model.js'
import { clip, track } from './music.js'
import { sketchSeconds } from './voice-limits.js'

export const sketchTypes = {
  mix: 'Beatbox + one voice',
  ensemble: 'Stacked vocals + beatbox',
  beats: 'Beatbox only',
  lead: 'Melody only',
  harmony: 'Harmony line only',
}
export const sketchLabels = {
  humWav: 'Pitched voice',
  beatWav: 'Mouth percussion',
  vocalLead: 'Melody',
  vocalHarmony: 'Harmony',
  mouthKick: 'Kick',
  mouthSnare: 'Snare',
  mouthHat: 'Hi-hat',
}
const instruments = {
  vocalLead: ['lead', 'voice', 'melody'],
  vocalHarmony: ['pad', 'voice', 'harmony'],
  mouthKick: ['drums', 'kit', 'drums'],
  mouthSnare: ['drums', 'kit', 'drums'],
  mouthHat: ['drums', 'kit', 'drums'],
}

// Assign existing notes only. Earlier or later voiced attacks can start a
// separate phrase. Require substantial overlap to treat a note as harmony.
export function separateVoices(notes, bpm) {
  const lead = [],
    lower = new Set()
  const sorted = [...notes].sort((a, b) => a.start - b.start || b.pitch - a.pitch)
  let active = []
  for (const n of sorted) {
    active = active.filter((a) => a.start + a.duration > n.start)
    active.push(n)
    for (const a of active) {
      if (a === n || a.pitch === n.pitch) continue
      const overlap = Math.min(a.start + a.duration, n.start + n.duration) - n.start
      const needed = Math.min((0.12 * bpm) / 60, Math.min(n.duration, a.duration) / 2)
      if (overlap >= needed) lower.add(a.pitch < n.pitch ? a : n)
    }
  }
  const backing = []
  for (const n of sorted) (lower.has(n) ? backing : lead).push(n)
  return { lead, harmony: backing }
}

// A voiced snare can briefly ring like a low sung note. Only suppress a
// short estimate at a detected attack if a stronger pitch is also present.
// Use the input onsets here, before optional drum quantization.
export function rejectBeatSpill(notes, hits, bpm) {
  let first = 0,
    nextHit = 0
  const beat = bpm / 60
  return notes.filter((n) => {
    if (n.duration > 0.16 * beat) return true
    while (nextHit < hits.length && hits[nextHit].start < n.start - 0.085 * beat) nextHit++
    if (nextHit === hits.length || hits[nextHit].start > n.start + 0.06 * beat) return true
    while (first < notes.length && notes[first].start + notes[first].duration < n.start) first++
    for (let i = first; i < notes.length && notes[i].start <= n.start + n.duration + 0.055 * beat; i++) {
      const other = notes[i]
      if (
        other !== n &&
        other.duration >= 0.18 * beat &&
        other.start + other.duration > n.start &&
        other.velocity > n.velocity * 1.12
      )
        return false
    }
    return true
  })
}

export function sketchParts({ lead = [], harmony = [], hits = [] }, duration) {
  return Object.entries({
    vocalLead: lead,
    vocalHarmony: harmony,
    mouthKick: hits.filter((n) => n.pitch === 36),
    mouthSnare: hits.filter((n) => n.pitch === 38),
    mouthHat: hits.filter((n) => n.pitch === 42),
  })
    .map(([role, notes]) => ({ role, notes: takeNotes(notes, duration) }))
    .filter((x) => x.notes.length)
}

export function sketchTrack(raw, part, index) {
  const { role, notes, id } = part
  const label = sketchLabels[role]
  const [instrument, takePart, takeMethod] = instruments[role] || [
    'audio',
    role === 'humWav' ? 'voice' : 'kit',
    role === 'humWav' ? 'melody' : 'drums',
  ]
  const c = {
    ...clip(label, raw.c.start, raw.c.duration, notes),
    takeId: raw.c.takeId,
    takePart,
    takeRole: role,
    takeMethod,
  }
  if (id) Object.assign(c, { audioId: id, fileName: label + '.wav', offset: 0 })
  const t = track(label, instrument, index, [c])
  if (id) t.volume = raw.t.volume
  t.mute = true
  return t
}

// Masked PCM and note extraction stay separate. No synth or AI output is
// accepted as an audio part. All positions are relative to the same input.
export async function interpretVoice(buffer, bpm, duration, sketch, create, { signal, onProgress }) {
  const { kind, sensitivity = 1, grid = 0 } = sketch
  const rate = buffer.sampleRate
  const mixed = kind === 'mix' || kind === 'ensemble'
  if (!Object.hasOwn(sketchTypes, kind)) throw Error('Choose a voice sketch type.')
  if (rate < 8000 || rate > 96000 || buffer.duration < 0.15 || buffer.duration > sketchSeconds(rate))
    throw Error(
      'Voice sketch needs 0.15–' +
        sketchSeconds(rate) +
        ' seconds at 8–96 kHz. Your WAV is still on the timeline.',
    )
  const step = (from, to) => ({ signal, onProgress: (v) => onProgress(from + (to - from) * v) })
  let pitched = buffer,
    hits = [],
    attacks = [],
    lead = [],
    harmony = []
  const audio = []
  if (mixed || kind === 'beats') {
    const result = await sketchTake(buffer, bpm, {
      ...step(0, mixed ? 0.58 : 0.94),
      sketch: { beatsOnly: !mixed, duration, sensitivity, grid },
    })
    hits = result.hits
    attacks = result.attacks
    if (mixed) {
      pitched = create(result.tonal)
      audio.push({ role: 'humWav', buffer: pitched }, { role: 'beatWav', buffer: create(result.percussion) })
    }
  }
  if (mixed) {
    const mode = kind === 'ensemble' ? 'harmony' : 'melody'
    const result = await transcribe(pitched, { ...step(0.58, 0.85), mode, duration, bpm })
    const notes = rejectBeatSpill(result.notes, attacks, bpm)
    const voices = separateVoices(notes, bpm)
    lead = voices.lead
    harmony = voices.harmony
  } else if (kind !== 'beats') {
    const { notes } = await analyzeTake(pitched, bpm, {
      ...step(0, 0.96),
      pitch: { voice: true },
    })
    if (kind === 'harmony') harmony = notes
    else lead = notes
  }
  signal.throwIfAborted()
  const midi = sketchParts({ lead, harmony, hits }, duration)
  if (!midi.length && !audio.length)
    throw Error('No clear notes or hits found. The original recording is safe.')
  return { audio, midi }
}
