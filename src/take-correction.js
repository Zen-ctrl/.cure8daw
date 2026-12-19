import { keys, scales } from './music.js'

// A short review pass, even on a long take. The model only fills in one
// missing pitch per phrase and never receives the take, audio or project.
const maxQuestions = 8

function candidates(line, bpm, root, scale) {
  const result = []
  const inKey = (pitch) => scales[scale].includes((pitch - root + 12) % 12)
  const ms = 60000 / bpm
  function connected(a, b) {
    if (!a || !b) return false
    const gap = (b.start - a.start - a.duration) * ms
    return gap >= -0.001 && gap <= 250
  }
  for (let i = 1; i + 1 < line.length; i++) {
    const prev = line[i - 1],
      note = line[i],
      next = line[i + 1]
    const { pitch } = note
    const duration = note.duration * ms
    if (duration > 550 || inKey(pitch) || !inKey(prev.pitch) || !inKey(next.pitch)) continue
    if (!connected(prev, note) || !connected(note, next)) continue
    // Protect chromatic passing tones and avoid guessing across large leaps.
    const before = pitch - prev.pitch,
      after = next.pitch - pitch
    if ((before === after && Math.abs(before) === 1) || Math.max(Math.abs(before), Math.abs(after)) > 7)
      continue
    const pitches = [pitch - 1, pitch + 1].filter((p) => p > 0 && p <= 127 && inKey(p))
    // Keep ascending and descending lines moving. A tiny blip in a held
    // note can only resolve back to the surrounding pitch.
    const choices = pitches.filter((p) => {
      if (before * after > 0) return (p - prev.pitch) * (next.pitch - p) > 0
      if (prev.pitch === next.pitch && Math.abs(before) === 1 && duration <= 160) return p === prev.pitch
      return true
    })
    if (!choices.length) continue

    // Prefer brief, isolated discrepancies between two longer notes.
    const rank = note.duration / Math.min(prev.duration, next.duration)
    if (result.length === maxQuestions && rank >= result.at(-1).rank) continue
    const start = connected(line[i - 2], prev) ? i - 2 : i - 1
    const end = connected(next, line[i + 2]) ? i + 3 : i + 2
    const phrase = line
      .slice(start, end)
      .map((n) => (n === note ? '?' : n.pitch))
      .join(',')
    result.push({ note, choices, phrase, rank, duration: Math.max(1, Math.round(duration)) })
    result.sort((a, b) => a.rank - b.rank)
    if (result.length > maxQuestions) result.pop()
  }
  return result
}

async function query(ask, prompt, signal) {
  const request = { edit: false, tools: {}, context: {}, prompt }
  if (!signal) return ask(request)
  signal.throwIfAborted()
  const canceled = Promise.withResolvers()
  const stop = () => canceled.reject(signal.reason)
  signal.addEventListener('abort', stop, { once: true })
  try {
    return await Promise.race([canceled.promise, ask(request)])
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

export async function correctMelody(notes, { ask, bpm, root, scale, signal } = {}) {
  signal?.throwIfAborted()
  if (
    !Number.isFinite(bpm) ||
    bpm < 20 ||
    bpm > 400 ||
    !Number.isInteger(root) ||
    !keys[root] ||
    typeof scale !== 'string' ||
    !Object.hasOwn(scales, scale)
  )
    throw Error('Set a valid tempo, key and scale before reviewing the melody.')
  if (!Array.isArray(notes)) throw Error('Choose a MIDI melody.')
  const copy = Array.from(notes, (note) => {
    const { pitch, start, duration, velocity } = note ?? {}
    if (
      !Number.isInteger(pitch) ||
      pitch < 0 ||
      pitch > 127 ||
      ![start, duration, velocity].every(Number.isFinite) ||
      start < 0 ||
      duration <= 0 ||
      velocity < 0 ||
      velocity > 1
    )
      throw Error('The melody contains an invalid MIDI note.')
    return { ...note }
  })
  // Sort a separate array so the caller's original note order stays intact.
  const line = [...copy].sort((a, b) => a.start - b.start)
  let changes = 0
  for (const { note, choices, phrase, duration } of candidates(line, bpm, root, scale)) {
    if (typeof ask !== 'function') throw Error('Connect a model in Settings to review these notes.')
    const prompt =
      'Choose the best pitch for the question mark in this ' +
      keys[root] +
      ' ' +
      scale +
      ' melody: ' +
      phrase +
      '. The note lasts ' +
      duration +
      ' ms. Allowed MIDI pitches: ' +
      choices.join(',') +
      '. Reply with only the MIDI pitch number, or 0 to leave the note alone.'
    const reply = await query(ask, prompt, signal)
    signal?.throwIfAborted()
    const value =
      typeof reply === 'string' && /^(?:0|[1-9]\d{0,2})$/.test(reply.trim()) ? Number(reply.trim()) : reply
    if (value === 0) continue
    if (!choices.includes(value))
      throw Error('The model did not return an allowed MIDI pitch. Retry the review.')
    note.pitch = value
    changes++
  }
  return { notes: copy, changes }
}
