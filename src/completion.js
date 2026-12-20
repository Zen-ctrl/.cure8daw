import { clamp, scales, note, step, trackUnits } from './music.js'
import { lockedPitch } from './scale-lock.js'

const order = (a, b) => a.start - b.start || a.pitch - b.pitch
const round = (n) => Math.round(n * 1e6) / 1e6
const byCount = (a, b) => b[1] - a[1]
const entries = (map, n) => Array.from(map).sort(byCount).slice(0, n)
const add = (map, k, n = 1) => map.set(k, (map.get(k) || 0) + n)
function groups(notes) {
  const result = []
  for (const n of notes) {
    const last = result.at(-1)
    if (last && n.start - last.start < 0.04) last.pitches.push(n.pitch)
    else
      result.push({
        start: n.start,
        pitch: n.pitch,
        pitches: [n.pitch],
        duration: n.duration,
        velocity: n.velocity,
      })
  }
  return result
}

// A compact transition table over intervals, plus statistics on timing,
// dynamics and kit placement. Never persist source projects or raw MIDI.
export function learnStyle(projects) {
  if (!projects.length || projects.length > 32) throw Error('Pick between one and 32 project tabs.')
  const tonal = new Map(),
    gaps = new Map(),
    kit = new Map(),
    pairs = new Map()
  let count = 0,
    energy = 0,
    chords = 0,
    events = 0,
    drums = 0,
    used = 0
  for (const p of projects) {
    const before = count
    let remaining = Math.min(8192, Math.floor(65536 / projects.length)),
      visit = 4096
    tracks: for (const t of p.tracks) {
      if (--visit < 0) break
      const source = t.frozen || t
      for (const c of source.clips) {
        if (!remaining || --visit < 0) break tracks
        if (c.audioId || c.offline || !c.notes.length) continue
        const batch = c.notes.slice(0, remaining)
        remaining -= batch.length
        const notes = batch.filter((n) => n.velocity > 0 && n.start < c.duration).sort(order)
        count += notes.length
        for (const n of notes) energy += n.velocity
        if (source.instrument === 'drums') {
          for (const n of notes) add(kit, (Math.round(n.start * 4) % 16) + ':' + n.pitch)
          drums += notes.length
          continue
        }
        let previous, delta
        for (const event of groups(notes)) {
          events++
          if (event.pitches.length > 1) chords++
          if (previous) {
            const jump = event.pitch - previous.pitch
            const gap = Math.round((event.start - previous.start) * 24)
            if (gap > 0 && gap <= 96) add(gaps, gap)
            if (Math.abs(jump) <= 12) {
              add(tonal, jump)
              if (delta != null) add(pairs, delta + ':' + jump)
              delta = jump
            } else delta = undefined
          }
          previous = event
        }
      }
    }
    if (count > before) used++
  }
  if (!count) throw Error('No playable MIDI notes found. Convert audio to MIDI first.')
  return {
    projects: used,
    notes: count,
    velocity: round(energy / count),
    chordRate: round(chords / Math.max(events, 1)),
    drums,
    intervals: entries(tonal, 12),
    changes: entries(pairs, 48),
    steps: entries(gaps, 8),
    kit: entries(kit, 48),
  }
}

// Treat local storage as untrusted. Copy only bounded, numeric statistics.
export function readStyle(value) {
  if (!value || typeof value !== 'object') return null
  const { projects, notes, velocity, chordRate, drums } = value
  const integer = (x, limit) => Number.isInteger(x) && x >= 0 && x <= limit
  if (
    !integer(projects, 32) ||
    !projects ||
    !integer(notes, 65536) ||
    !notes ||
    !integer(drums, notes) ||
    ![velocity, chordRate].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
  )
    return null
  const result = { projects, notes, velocity, chordRate, drums }
  for (const k of ['intervals', 'changes', 'steps', 'kit']) {
    const rows = value[k]
    if (!Array.isArray(rows) || rows.length > 48) return null
    result[k] = []
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== 2 || !integer(row[1], notes) || !row[1]) return null
      const key = row[0]
      if (k === 'kit' || k === 'changes') {
        if (typeof key !== 'string' || !/^-?\d{1,3}:-?\d{1,3}$/.test(key)) return null
        const [a, b] = key.split(':').map(Number)
        if (k === 'kit' ? !integer(a, 15) || !integer(b, 127) : Math.abs(a) > 12 || Math.abs(b) > 12)
          return null
      } else if (
        !Number.isInteger(key) ||
        (k === 'steps' ? !integer(key, 96) || !key : !integer(key + 12, 24))
      )
        return null
      result[k].push([key, row[1]])
    }
  }
  return result
}

export function completionContext(s, style, mode = 'auto') {
  const { p } = s,
    t = p.tracks[s.t],
    c = t?.clips[s.c]
  if (!c || c.offline || c.audioId || t.frozen || t.instrument === 'audio' || s.record)
    throw Error('Select an editable MIDI clip first.')
  // Bound sort cost, including imported concert-length files.
  const tail = []
  let last = -1,
    trimmed = false
  for (const n of c.notes) {
    if (n.start + n.duration > c.duration + 1e-7) trimmed = true
    if (n.start >= c.duration) continue
    if (n.velocity > 0) last = Math.max(last, n.start)
  }
  for (let i = c.notes.length - 1; i >= 0 && tail.length < 256; i--) {
    const n = c.notes[i]
    if (n.velocity > 0 && n.start >= last - 32 && n.start < c.duration)
      tail.push({ ...note(n.pitch, n.start, n.duration, n.velocity) })
  }
  if (last >= 0 && !tail.some((n) => n.start === last)) throw Error('Choose a shorter MIDI clip to continue.')
  const notes = tail.sort(order).slice(-32)
  const events = groups(notes)
  const drum = t.instrument === 'drums'
  const grid = clamp(s.grid, 1 / 64, 4, 0.25)
  const gaps = new Map()
  for (let i = 1; i < events.length; i++) {
    const d = events[i].start - events[i - 1].start
    if (d <= 4) add(gaps, Math.max(1, Math.round(d / grid)))
  }
  const gap = entries(gaps, 1)[0]?.[0] * grid || style?.steps[0]?.[0] / 24 || (drum ? 0.5 : 1)
  const gapBeats = round(Math.max(1, Math.round(gap / grid)) * grid)
  const hasChords = events.some((e) => e.pitches.length >= 2) || (!events.length && style?.chordRate > 0.55)
  const kind = drum ? 'drums' : mode === 'auto' ? (hasChords ? 'harmony' : 'melody') : mode
  const held = notes
    .filter((n) => n.start >= last - 0.04)
    .reduce((max, n) => Math.max(max, n.start + n.duration), 0)
  const next = drum ? last + gapBeats : Math.max(last + gapBeats, held)
  let start = last < 0 ? 0 : round(Math.ceil((next - Math.min(0.045, grid * 0.25)) / grid) * grid)
  let end = Math.min(start + 4, 1e6, c.duration + 4)
  for (const other of t.clips)
    if (other !== c && other.start >= c.start)
      end = Math.min(end, Math.max(c.duration, other.start - c.start))
  // Never uncover previously trimmed notes by lengthening a clip.
  if (trimmed || c.fadeOut || c.linkOut) end = Math.min(end, c.duration)
  // For an arranged sequence of adjacent clips, fill an existing rest.
  // Only try a bounded set of recent events and verify the whole clip.
  if (end - start < 0.01) {
    let heldUntil = 0,
      space = 0
    for (const n of notes) {
      const from = round(Math.ceil((heldUntil - 1e-7) / grid) * grid)
      const width = n.start - from
      if (heldUntil > 0 && width >= Math.max(0.01, Math.min(0.25, grid)) - 1e-7 && width >= space) {
        start = from
        end = Math.min(from + 4, n.start)
        space = width
      }
      heldUntil = Math.max(heldUntil, n.start + n.duration)
    }
    if (!space || c.notes.some((n) => n.start < end - 1e-7 && n.start + n.duration > start + 1e-7))
      throw Error('No space after this phrase. Move the next clip or choose another clip.')
  }
  return {
    bpm: p.bpm,
    root: p.root,
    scale: p.scale,
    mode: kind,
    instrument: t.instrument,
    grid,
    notes,
    style: style || null,
    start,
    end,
    gap: gapBeats,
    scaleLock: !!s.snap,
  }
}

export function propose(context, variant = 0) {
  const { notes, mode, start, end, gap, style, instrument, root } = context
  const events = groups(notes)
  const out = []
  const snap = (pitch) => lockedPitch({ snap: true, p: context }, pitch, { instrument })
  const velocity = clamp(style?.velocity ?? events.at(-1)?.velocity ?? 0.7, 0.01, 1)
  if (mode === 'drums') {
    // Repeat recent onset groups, blending in preferred hits at the
    // corresponding sixteenth of the bar from earlier sessions.
    const span = events.slice(-Math.max(1, Math.round(4 / gap)))
    for (let i = 0; i < 8 && out.length < 21; i++) {
      const at = round(start + i * gap)
      if (at > end - 0.005) break
      const event = span[(i + variant) % span.length]
      const beat = Math.round(at * 4) % 16
      const learned =
        style?.kit.filter(([key]) => +key.split(':')[0] === beat).map(([key]) => +key.split(':')[1]) || []
      const hits =
        event?.pitches || (learned.length ? learned : [beat % 8 === 0 ? 36 : beat % 4 === 0 ? 38 : 42])
      const fill = variant && (i % 4 === 3 || (!i && at + gap >= end)) ? [variant % 2 ? 46 : 39] : []
      for (const pitch of [...new Set([...fill, ...hits, ...learned.slice(0, 1)])].slice(0, 3))
        out.push(note(pitch, at, Math.min(0.22, gap * 0.8, end - at), pitch === 42 ? 0.48 : velocity))
    }
    return out
  }
  const history = events.map((e) => e.pitch),
    bass = instrument === 'bass'
  if (!history.length) history.push((bass ? 36 : 60) + root)
  const anchor = history.at(-1)
  const learned = style?.intervals || []
  const stride = mode === 'harmony' && events.length < 2 ? Math.max(2, gap) : gap
  for (let i = 0; i < (mode === 'harmony' ? 3 : 5); i++) {
    const at = round(start + i * stride)
    if (at > end - 0.005) break
    const scores = new Map()
    const prev = history.at(-1) - history.at(-2)
    for (const [delta, freq] of learned) add(scores, delta, Math.log2(1 + freq))
    for (const [key, freq] of style?.changes || []) {
      const [from, to] = key.split(':').map(Number)
      if (from === prev) add(scores, to, 3 * Math.log2(1 + freq))
    }
    for (let j = 1; j < history.length; j++) {
      const jump = history[j] - history[j - 1]
      if (Math.abs(jump) <= 12) add(scores, jump, 1 + (history[j - 1] - history[j - 2] === prev ? 5 : 0))
    }
    const next = entries(scores, 3)
    const fallback = [2, -3, 5, -2, 4]
    let delta = next[(i === 0 ? variant : 0) % next.length]?.[0] ?? fallback[(i + variant) % 5]
    if (variant % 2 && !i && next.length === 1) delta = delta === 0 ? 2 : -delta
    const before = history.at(-1)
    if (Math.abs(before + delta - anchor) > 8 || before + delta > 119 || before + delta < 10) delta = -delta
    let pitch = snap(before + delta)
    if (pitch === before && delta !== 0) pitch = snap(before + Math.sign(delta) * 2)
    history.push(pitch)
    const duration = Math.min(
      end - at,
      Math.max(0.01, Math.min(stride, events.at(-1)?.duration ?? stride * 0.88)),
    )
    const chord = [pitch]
    if (mode === 'harmony') {
      const scale = scales[context.scale],
        index = scale.indexOf((pitch - root + 12) % 12)
      for (const offset of [2, 4]) {
        const n = pitch + step(context, index + offset) - step(context, index)
        if (n <= 127) chord.push(n)
      }
    }
    for (const n of chord) out.push(note(n, at, duration, velocity))
  }
  return out
}

export function checkedSuggestion(s, context, values) {
  if (!Array.isArray(values) || !values.length || values.length > 24)
    throw Error('A suggestion needs 1 to 24 notes.')
  const t = s.p.tracks[s.t],
    c = t.clips[s.c]
  const result = []
  for (const row of values) {
    if (
      !row ||
      !Number.isInteger(row.pitch) ||
      row.pitch < 0 ||
      row.pitch > 127 ||
      !Number.isFinite(row.start) ||
      row.start < context.start - 1e-7 ||
      !Number.isFinite(row.duration) ||
      row.duration < 0.005 ||
      row.start + row.duration > context.end + 1e-7 ||
      (row.velocity !== undefined &&
        (!Number.isFinite(row.velocity) || row.velocity <= 0 || row.velocity > 1))
    )
      throw Error('A proposed note is outside the available phrase or MIDI range.')
    const n = note(lockedPitch(s, row.pitch), row.start, row.duration, row.velocity)
    const overlaps = (o) =>
      o.pitch === n.pitch && o.start < n.start + n.duration - 1e-7 && o.start + o.duration > n.start + 1e-7
    if (result.some(overlaps) || c.notes.some(overlaps))
      throw Error('The suggested notes would overlap. Try another phrase.')
    result.push(n)
  }
  return result.sort(order)
}

export function commitSuggestion(s, notes) {
  const c = s.p.tracks[s.t].clips[s.c]
  if (s.p.tracks.reduce((n, t) => n + trackUnits(t), 0) + notes.length > 1500000)
    throw Error('The project has reached its note limit.')
  s.n = c.notes.length
  c.notes = c.notes.concat(notes)
  const end = Math.max(...notes.map((n) => n.start + n.duration))
  if (end > c.duration) c.duration = Math.min(1e6, end)
}
