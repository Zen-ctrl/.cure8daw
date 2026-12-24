import { clip, keys, project, scales, track } from './music.js'

export const limit = 30
export const minNote = 0.03
const epsilon = 1e-7
export function checkLine(notes, duration) {
  if (
    !Number.isFinite(duration) ||
    duration <= 0 ||
    duration > limit + epsilon ||
    !Array.isArray(notes) ||
    notes.length > 1024
  )
    throw Error('Choose a single melody up to 30 seconds.')
  let last = 0
  for (const n of notes) {
    if (
      !Number.isInteger(n.midi) ||
      n.midi < 0 ||
      n.midi > 127 ||
      ![n.start, n.end, n.velocity].every(Number.isFinite) ||
      n.velocity <= 0 ||
      n.velocity > 1 ||
      n.start < 0 ||
      n.start < last - epsilon ||
      n.end > duration + epsilon ||
      n.end - n.start < minNote - epsilon
    )
      throw Error('Keep notes inside the recording and at least 30 ms long, without overlap.')
    last = n.end
  }
  return notes
}

export function fromTake({ notes, contour, interval }, duration) {
  const line = []
  for (const n of notes) {
    const start = Math.max(n.start, line.at(-1)?.end ?? 0)
    const end = Math.min(duration, n.start + n.duration)
    if (end - start >= minNote - epsilon) line.push({ start, end, midi: n.pitch, velocity: n.velocity })
  }
  const trace = Array.from(contour, (pitch, i) => ({
    pitch: pitch || null,
    time: Math.min(duration, (i + 0.5) * interval),
  }))
  return { notes: checkLine(line, duration), trace }
}

export function peaksOf(buffer) {
  const peaks = new Float32Array(Math.min(buffer.length, 2048))
  const step = peaks.length / buffer.length
  let max = 0
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const input = buffer.getChannelData(ch)
    for (let i = 0; i < input.length; i++) {
      const j = Math.floor(i * step),
        a = Math.abs(input[i])
      if (a > peaks[j]) peaks[j] = a
      if (a > max) max = a
    }
  }
  if (max) for (let i = 0; i < peaks.length; i++) peaks[i] /= max
  return peaks
}

export function traceProject({ name, notes, bpm, duration, start = 0, base = 0, original = false }) {
  checkLine(notes, duration)
  if (!notes.length) throw Error('No notes to add. Try a clearer take or a lower noise gate.')
  const factor = bpm / 60
  const p = project(name + ' · Trace')
  p.bpm = bpm
  const converted = notes.map((n) => ({
    pitch: n.midi,
    start: n.start * factor,
    duration: (n.end - n.start) * factor,
    velocity: n.velocity,
  }))
  const midi = track(p.name, 'piano', base, [clip(p.name, start, duration * factor, converted)])
  p.tracks.push(midi)
  if (original) {
    const raw = track(name + ' · Source', 'audio', base + 1, [
      { ...clip(name, start, duration * factor), offset: 0, fileName: name + '.wav' },
    ])
    raw.mute = true
    p.tracks.push(raw)
  }
  return p
}

export function joinNotes(line, i) {
  if (!line[i] || !line[i + 1]) throw Error('Select a note with another note to its right.')
  return [...line.slice(0, i), { ...line[i], end: line[i + 1].end }, ...line.slice(i + 2)]
}
export function snapScale(line, { root, scale }) {
  const allowed = (m) => m >= 0 && m <= 127 && scales[scale].includes((m - root + 12) % 12)
  return line.map((n) => {
    for (let d = 0; d <= 6; d++)
      for (const m of [n.midi - d, n.midi + d]) if (allowed(m)) return { ...n, midi: m }
    return n
  })
}

// No text from files, prompts or track names. Share only pitch evidence and
// neighbouring pitches. Every accepted correction must refer to a visible note.
export function reviewRequest(line, trace, { root, scale }, index) {
  if (!line.length) throw Error('Choose a phrase with pitched notes first.')
  const first = Math.max(0, Math.min(index - 8, line.length - 24))
  const rows = []
  let point = 0
  for (let i = first; i < Math.min(line.length, first + 24); i++) {
    const n = line[i],
      cents = []
    while (point < trace.length && trace[point].time < n.end) {
      const { time, pitch } = trace[point++]
      if (time >= n.start && pitch !== null) cents.push(Math.round((pitch - n.midi) * 100))
    }
    cents.sort((a, b) => a - b)
    rows.push([
      i + 1,
      n.midi,
      Math.round((n.end - n.start) * 1000),
      cents.length ? cents[Math.floor(cents.length / 2)] : null,
    ])
  }
  const prompt =
    'Review an existing monophonic take in ' +
    keys[root] +
    ' ' +
    scale +
    '. Each row is [note number,MIDI pitch,duration ms,median deviation in cents]. ' +
    JSON.stringify(rows) +
    '. Correct only likely one-semitone tracking errors. Preserve expressive chromatic movement, rhythm and rests. Return only a JSON array of changed [note number,new MIDI pitch] pairs, or [] to keep the take. Never add notes.'
  return { prompt, first, count: rows.length }
}
export function proposedLine(line, { first, count }, reply) {
  if (typeof reply !== 'string' || reply.length > 4096)
    throw Error('Expected a short JSON list of note corrections.')
  let changes
  try {
    changes = JSON.parse(reply.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''))
  } catch {
    throw Error('Paste only a JSON list of [note number, pitch] pairs.')
  }
  if (!Array.isArray(changes) || changes.length > count) throw Error('Invalid number of corrections.')
  const seen = new Set(),
    next = line.slice()
  for (const pair of changes) {
    if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(Number.isInteger))
      throw Error('Each correction needs exactly two numbers.')
    const [number, midi] = pair,
      i = number - 1
    if (
      i < first ||
      i >= first + count ||
      !line[i] ||
      seen.has(i) ||
      midi < 0 ||
      midi > 127 ||
      Math.abs(line[i].midi - midi) > 1
    )
      throw Error('Suggest each note once and stay within one semitone of the original pitch.')
    seen.add(i)
    if (line[i].midi !== midi) next[i] = { ...line[i], midi }
  }
  return next
}
