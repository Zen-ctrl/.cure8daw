// Common time. Use integral display ticks internally so every voice fills its bar
// exactly, even when the source is a freely played or imported MIDI performance.
const symbols = ['w', 'h', 'q', '8', '16', '32']

function durations(grid) {
  const choices = []
  for (let i = 0, base = grid; base >= 1; i++, base /= 2) {
    if (base < grid && base % 2 === 0) choices.push({ ticks: base * 1.5, value: symbols[i], dots: 1 })
    choices.push({ ticks: base, value: symbols[i], dots: 0 })
  }
  return choices
}

function fits({ ticks, dots }, pos, length, beat, rest, group) {
  if (ticks > length) return false
  // Keep silence grouped on the metrical grid. An empty bar is a whole rest.
  if (rest) {
    if (group && dots && ticks < beat) return pos % beat === 0 || (pos + ticks) % beat === 0
    return !dots && pos % ticks === 0
  }
  // Keep an isolated syncopated eighth intact unless it straddles mid-bar.
  if (group && ticks === beat / 2 && length === ticks && (pos % (beat * 2)) + ticks <= beat * 2) return true
  if (ticks <= beat) return (pos % beat) + ticks <= beat
  if (pos % beat) return false
  // Show the middle of a bar when a syncopated phrase crosses it. Preserve
  // ordinary whole, half and dotted-half notes that already show clear beats.
  return ticks >= 2 * beat || (pos % (2 * beat)) + ticks <= 2 * beat
}

function emit(events, from, to, heads, next, choices, beat, group) {
  const rest = heads.length === 0
  const continuing = new Set(next.filter((n) => n.from < to).map((n) => n.pitch))
  while (from < to) {
    const { ticks, value, dots } = choices.find((choice) => fits(choice, from, to - from, beat, rest, group))
    events.push({
      start: from / beat,
      duration: ticks / beat,
      value,
      dots,
      rest,
      ...(heads.some((n) => n.short && n.from === from) ? { short: true } : {}),
      notes: heads.map(({ pitch, index, velocity, from: onset }) => ({
        pitch,
        index,
        velocity,
        tieIn: onset < from,
        tieOut: from + ticks < to || continuing.has(pitch),
      })),
    })
    from += ticks
  }
}

// A sequencer often gates an eighth note to half its length. For reading, close
// at most a sixteenth before the next attack and mark short gates as
// staccato. Never move attacks, bridge a bar line or change the source.
function groupGates(starts, beat) {
  if (beat < 4) return
  const half = beat / 2
  const onsets = [...starts.keys()].sort((a, b) => a - b)
  for (let i = 0; i + 1 < onsets.length; i++) {
    const next = onsets[i + 1]
    for (const n of starts.get(onsets[i])) {
      const gap = next - n.to
      const span = next - n.from
      if (gap <= 0 || gap > beat / 4 || ![half, half * 1.5, beat].includes(span)) continue
      if ((n.from % (beat * 4)) + span > beat * 4) continue
      n.short = gap * 2 >= span
      n.to = next
    }
  }
}

function collect(notes, first, last, beat, endBeat) {
  const starts = new Map()
  const limit = endBeat > 0 ? Math.max(1, Math.round(endBeat * beat)) : 0
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i]
    if (!n || !Number.isInteger(n.pitch) || n.pitch < 0 || n.pitch > 127) continue
    if (!Number.isFinite(n.start) || !Number.isFinite(n.duration) || n.duration <= 0 || n.start >= endBeat)
      continue
    // Snap both endpoints independently. Retain at least one tick for a short
    // attack, including one that would otherwise round beyond the clip edge.
    const from = Math.min(limit - 1, Math.round(n.start * beat))
    if (from > last) continue
    const to = Math.min(limit, Math.max(from + 1, Math.round((n.start + n.duration) * beat)))
    if (to <= first) continue
    const tick = Math.max(first, from)
    if (!starts.has(tick)) starts.set(tick, [])
    starts.get(tick).push({
      pitch: n.pitch,
      index: Number.isSafeInteger(n.index) && n.index >= 0 ? n.index : i,
      velocity: Number.isFinite(n.velocity) ? n.velocity : 0.75,
      from,
      to,
    })
  }
  return starts
}

/**
 * Lay out a slice of one staff without changing its MIDI. Bars are zero-based.
 * Starts and durations are in absolute quarter-note beats relative to the clip.
 * Each note keeps its input index, or its explicit index after staff filtering.
 * Values are undotted VexFlow duration strings. Add rest and dot notation when
 * engraving. Pair tied heads by pitch, since a chord can gain or lose members.
 */
export function rhythmMeasures(
  notes,
  { grid = 16, startBar = 0, barCount = 4, endBeat = Infinity, group = false } = {},
) {
  if (![8, 16, 32].includes(grid)) throw new RangeError('Choose a rhythm grid of 8, 16 or 32.')
  if (
    !Number.isSafeInteger(startBar) ||
    startBar < 0 ||
    !Number.isSafeInteger(barCount) ||
    barCount < 0 ||
    !Number.isSafeInteger((startBar + barCount) * grid) ||
    !(endBeat === Infinity || (Number.isFinite(endBeat) && endBeat >= 0))
  )
    throw new RangeError('Invalid rhythm viewport.')
  if (!barCount) return []
  const first = startBar * grid
  const last = (startBar + barCount) * grid
  const beat = grid / 4
  const starts = collect(notes, first, last, beat, endBeat)
  if (group) groupGates(starts, beat)
  const choices = durations(grid)
  const measures = []
  const active = new Map()
  let heads = []
  let from = first

  // Sweep only the viewport plus its right edge. One stack per pitch keeps a
  // same-pitch retrigger distinct without creating coincident unison heads.
  for (let tick = first; tick <= last; tick++) {
    let changed = tick % grid === 0
    for (const [pitch, stack] of active) {
      while (stack.length && stack.at(-1).to <= tick) {
        stack.pop()
        changed = true
      }
      if (!stack.length) active.delete(pitch)
    }
    const incoming = starts.get(tick)
    if (incoming) {
      changed = true
      // Recent attacks take priority. For simultaneous unisons keep the
      // longest source, then the stronger velocity and lowest original index.
      incoming.sort((a, b) => a.from - b.from || a.to - b.to || a.velocity - b.velocity || b.index - a.index)
      for (const n of incoming) {
        if (!active.has(n.pitch)) active.set(n.pitch, [])
        active.get(n.pitch).push(n)
      }
    }
    if (!changed) continue
    const next = Array.from(active.values(), (stack) => stack.at(-1)).sort((a, b) => a.pitch - b.pitch)
    if (tick > first) emit(measures.at(-1).events, from, tick, heads, next, choices, beat, group)
    if (tick < last && tick % grid === 0) measures.push({ bar: tick / grid, start: tick / beat, events: [] })
    heads = next
    from = tick
  }
  return measures
}

// Rhythm needs adjacent attacks when deciding page-edge ties. Tab fingering,
// range warnings and layout only need the note heads that reached the page.
export function displayedNotes(notes, upper, lower = []) {
  const heads = new Set()
  for (const staff of [upper, lower])
    for (const bar of staff)
      for (const event of bar.events) for (const head of event.notes) heads.add(head.index)
  return notes.filter((n, i) => heads.has(n.index ?? i))
}
