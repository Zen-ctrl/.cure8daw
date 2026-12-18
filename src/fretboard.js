import { pitchName } from './music.js'

// Sounding MIDI pitches, listed low to high as on a tuner. Tab row 1 is the highest string.
export const tunings = {
  standard: { name: 'Standard E', open: [40, 45, 50, 55, 59, 64] },
  dropD: { name: 'Drop D', open: [38, 45, 50, 55, 59, 64] },
  bass: { name: 'Bass · 4 strings', open: [28, 33, 38, 43] },
}
const epsilon = 1e-8
const beat = (t) => 'Beat ' + +(t + 1).toFixed(4)
const strength = (n) => (Number.isFinite(n.velocity) ? Math.min(1, Math.max(0, n.velocity)) : 0.75)

// Maximum chord coverage for each subset of available strings. Even when
// several notes can share a pitch, a string can only sound one note at a time.
function coverage(chord, full) {
  const rows = Array.from({ length: chord.length + 1 }, () => new Uint8Array(full + 1))
  for (let i = chord.length - 1; i >= 0; i--) {
    const next = rows[i + 1]
    for (let mask = 1; mask <= full; mask++) {
      let best = next[mask]
      for (let bits = mask & chord[i].options; bits; bits &= bits - 1) {
        best = Math.max(best, 1 + next[mask ^ (bits & -bits)])
      }
      rows[i][mask] = best
    }
  }
  return rows
}

// Estimate the number of fingers, allowing a barre across higher frets and
// unused strings. Open strings break the barre and never widen a hand stretch.
function hand(held) {
  let high = 0,
    low = Infinity,
    fingers = 0
  for (let i = 0; i < held.length; i++) {
    const fret = held[i]?.fret
    if (!fret) continue
    low = Math.min(low, fret)
    high = Math.max(high, fret)
    fingers++
    for (let j = i - 1; j >= 0; j--) {
      if (!held[j]) continue
      if (held[j].fret < fret) break
      if (held[j].fret === fret) {
        fingers--
        break
      }
    }
  }
  return { low, high, fingers, span: high ? high - low : 0 }
}

function place(path, note, string, fret) {
  const held = path.held.slice()
  const step = {
    index: note.index,
    string,
    fret,
    start: note.start,
    end: note.start + note.duration,
    pitch: note.pitch,
  }
  held[string - 1] = step
  const shape = hand(held)
  const position = shape.high ? Math.min(shape.low, Math.max(path.position, shape.high - 3)) : path.position
  let cost = path.cost + 0.04 * fret + (fret ? 0 : -0.12)
  cost += Math.abs(position - path.position) * 0.85
  cost += 1.5 * Math.max(0, shape.span - 3) ** 2 + 4 * Math.max(0, shape.fingers - 4)
  // Prefer lower pitches on thicker strings and avoid unnecessary string skips.
  for (const ring of path.held) {
    if (ring && (ring.pitch - note.pitch) * (ring.string - string) > 0) cost += 1.6
  }
  if (path.last && note.start > path.last.start + epsilon) {
    const distance = Math.abs(path.last.string - string)
    cost += 0.12 * distance + 0.22 * Math.max(0, distance - 1)
    if (path.last.pitch === note.pitch && distance) cost += 1.1
  }
  return {
    held,
    free: path.free & ~(1 << (string - 1)),
    position,
    cost,
    missed: path.missed,
    last: step,
    history: { step, previous: path.history },
  }
}

function compare(a, b) {
  return a.missed - b.missed || a.cost - b.cost
}

// Keep different ways of holding the same chord for upcoming attacks. The best
// way to sound an E now might need to leave the high E string free later.
function stateKey(path) {
  const { held, position, last, free } = path
  // Even after a release, the next attack's movement cost depends on which
  // string was just played. Preserve that distinction when merging paths.
  const full = (1 << held.length) - 1
  // A MIDI fret is below 128, and there are at most six strings.
  // Pack empty and single-string cases into disjoint integer keys.
  if (free === full) return last ? last.index * 2048 + position * 8 + last.string : -1
  if (last && free === (full ^ (1 << (last.string - 1))) && held[last.string - 1] === last)
    return last.index * 2048 + 1024 + position * 8 + last.string
  let result = position + '/' + last?.index + '/' + last?.string
  for (const ring of held) result += ring ? ',' + ring.index : ','
  return result
}
function prune(paths, limit, ordered = false) {
  if (paths.length <= 1) return paths
  if (!ordered) paths.sort(compare)
  const seen = new Set(),
    kept = []
  for (const path of paths) {
    const key = stateKey(path)
    if (seen.has(key)) continue
    seen.add(key)
    kept.push(path)
    if (kept.length >= limit) break
  }
  return kept
}

/** Assign sounding pitches to tab without changing the clip. Fret zero is the
 * capo. maxFret is the physical last fret. Missing notes have a null row and fret.
 */
export function assignTab(input, { tuning = 'standard', capo = 0, maxFret = 24 } = {}) {
  if (!Object.hasOwn(tunings, tuning)) throw new RangeError('Choose a supported string tuning.')
  if (!Number.isInteger(maxFret) || maxFret < 0 || !Number.isInteger(capo) || capo < 0 || capo > maxFret)
    throw new RangeError('Use whole frets and put the capo between zero and the last fret.')
  const strings = tunings[tuning].open.map((n) => n + capo).reverse()
  const limit = maxFret - capo
  const full = (1 << strings.length) - 1
  const notes = input.map((n, index) => ({ ...n, index, string: null, fret: null, warning: null }))
  const events = []
  for (const n of notes) {
    if (
      !Number.isInteger(n.pitch) ||
      n.pitch < 0 ||
      n.pitch > 127 ||
      !Number.isFinite(n.start) ||
      n.start < 0 ||
      !Number.isFinite(n.duration) ||
      n.duration <= 0
    ) {
      n.warning = 'Note ' + (n.index + 1) + ' needs a valid MIDI pitch, start and duration.'
      continue
    }
    let options = 0,
      count = 0
    for (let i = 0; i < strings.length; i++) {
      const fret = n.pitch - strings[i]
      if (fret >= 0 && fret <= limit) {
        options |= 1 << i
        count++
      }
    }
    if (!options) {
      n.warning = beat(n.start) + ' · ' + pitchName(n.pitch) + ' is out of range for this tuning and capo.'
    } else events.push({ ...n, options, count })
  }
  events.sort((a, b) => a.start - b.start || a.pitch - b.pitch || a.index - b.index)
  let paths = [
    {
      held: Array(strings.length).fill(null),
      free: full,
      position: 1,
      cost: 0,
      missed: 0,
      last: null,
      history: null,
    },
  ]
  const beam = events.length > 4096 ? 12 : 32
  for (let start = 0; start < events.length;) {
    const time = events[start].start
    let end = start + 1
    while (end < events.length && events[end].start <= time + epsilon) end++
    const attacks = events
      .slice(start, end)
      .sort(
        (a, b) =>
          a.count - b.count ||
          a.pitch - b.pitch ||
          strength(b) - strength(a) ||
          a.duration - b.duration ||
          a.index - b.index,
      )
    // Layered MIDI can contain thousands of unisons. There is no point putting
    // more copies of a pitch in the search than strings able to play it.
    let copies = 0
    const chord =
      attacks.length <= strings.length
        ? attacks
        : attacks.filter((n, i) => {
            copies = attacks[i - 1]?.pitch === n.pitch ? copies + 1 : 1
            if (copies <= n.count) return true
            notes[n.index].warning =
              beat(n.start) + ' · ' + pitchName(n.pitch) + ' has no free string in this chord.'
            return false
          })
    start = end
    let released = false
    for (const path of paths) {
      // place() copies the string slots on branching. Only one continuation
      // can miss an attack, so each surviving path owns its held array.
      for (let i = 0; i < path.held.length; i++) {
        const ring = path.held[i]
        if (ring && ring.end <= time + epsilon) {
          path.held[i] = null
          path.free |= 1 << i
          released = true
        }
      }
      if (path.free === full && path.last && time - path.last.end >= 1) {
        path.position = 1
        path.last = null
      }
    }
    if (released) paths = prune(paths, beam, true)
    const best = chord.length > 1 ? coverage(chord, full) : null
    for (let i = 0; i < chord.length; i++) {
      const n = chord[i],
        next = []
      for (const path of paths) {
        const choices = n.options & path.free
        const target = best ? best[i][path.free] : Number(Boolean(choices))
        for (let j = 0; j < strings.length; j++) {
          const bit = 1 << j
          if (!(choices & bit) || (best && 1 + best[i + 1][path.free ^ bit] !== target)) continue
          next.push(place(path, n, j + 1, n.pitch - strings[j]))
        }
        if (!choices || (best && best[i + 1][path.free] === target)) {
          const held = path.held.some(
            (v) => v && notes[v.index].start < time - epsilon && n.options & (1 << (v.string - 1)),
          )
          const step = {
            index: n.index,
            warning:
              beat(n.start) +
              ' · ' +
              pitchName(n.pitch) +
              (held ? ' needs a string already sustaining a note.' : ' has no free string in this chord.'),
          }
          next.push({
            ...path,
            missed: path.missed + 1,
            cost: path.cost + strength(n) * 3,
            history: { step, previous: path.history },
          })
        }
      }
      paths = prune(next, beam)
    }
    for (const path of paths) {
      const { span, low, high, fingers } = hand(path.held)
      if (span > 4 || fingers > 4) {
        const message =
          span > 4
            ? 'needs a wide stretch from frets ' + low + ' to ' + high + '.'
            : 'may require ' + fingers + ' fretting fingers.'
        path.history = { advisory: beat(time) + ' ' + message, previous: path.history }
      }
    }
  }
  const warnings = notes.filter((n) => n.warning).map((n) => n.warning)
  const playing = []
  for (let h = paths[0].history; h; h = h.previous) {
    if (h.advisory) {
      playing.push(h.advisory)
      continue
    }
    const n = notes[h.step.index]
    if (h.step.warning) {
      n.warning = h.step.warning
      playing.push(n.warning)
    } else {
      n.string = h.step.string
      n.fret = h.step.fret
    }
  }
  return { notes, strings, warnings: warnings.concat(playing.reverse()) }
}
