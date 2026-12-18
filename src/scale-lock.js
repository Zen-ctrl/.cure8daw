import { scales, clamp } from './music.js'

const pitches = (p, n) => scales[p.scale].includes((n + 12 - p.root) % 12)

// Prefer the nearest scale tone. Equidistant notes resolve upward, with
// the other direction still available if a harmony already occupies it.
function candidates(p, n) {
  const result = []
  for (const direction of [1, -1]) {
    for (let i = n + direction; i >= 0 && i <= 127; i += direction) {
      if (pitches(p, i)) {
        result.push(i)
        break
      }
    }
  }
  return result.sort((a, b) => Math.abs(a - n) - Math.abs(b - n))
}
export function lockedPitch(s, n, t = s.p.tracks[s.t]) {
  n = Math.round(clamp(n, 0, 127))
  if (!s.snap || !t || t.instrument === 'drums' || t.instrument === 'audio' || pitches(s.p, n)) return n
  return candidates(s.p, n)[0] ?? n
}

// Chronological sweep. Protect unchanged notes, including attacks that start
// later inside a longer note. Skip rather than combine overlapping voices.
export function fitNotes(p, t, c) {
  if (!t || t.frozen || t.instrument === 'drums' || t.instrument === 'audio' || !c || c.audioId || c.offline)
    throw Error('Select an editable pitched MIDI clip first.')
  const order = [],
    inside = Array.from({ length: 128 }, () => []),
    options = new Map()
  c.notes.forEach((n, i) => {
    if (n.velocity <= 0 || n.start >= c.duration || n.duration <= 0 || n.start + n.duration <= 0) return
    if (pitches(p, n.pitch)) inside[n.pitch].push(n)
    else order.push(i)
  })
  const EPS = 1e-8
  const reserved = new Float64Array(128).fill(-Infinity)
  order.sort((a, b) => c.notes[a].start - c.notes[b].start || a - b)
  for (const list of inside) list.sort((a, b) => a.start - b.start)
  const cursor = new Uint32Array(128)
  let changed = 0
  const notes = c.notes.slice()
  for (const i of order) {
    const n = c.notes[i],
      end = Math.min(c.duration, n.start + n.duration)
    if (!options.has(n.pitch)) options.set(n.pitch, candidates(p, n.pitch))
    for (const pitch of options.get(n.pitch)) {
      if (reserved[pitch] > n.start + EPS) continue
      const list = inside[pitch]
      while (cursor[pitch] < list.length) {
        const upcoming = list[cursor[pitch]]
        if (upcoming.start + upcoming.duration > n.start + EPS) break
        cursor[pitch]++
      }
      if (list[cursor[pitch]]?.start < end - EPS) continue
      notes[i] = { ...n, pitch }
      reserved[pitch] = end
      changed++
      break
    }
  }
  return { notes, changed, skipped: order.length - changed }
}
