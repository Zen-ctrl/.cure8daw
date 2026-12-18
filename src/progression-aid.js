import { chord, scales, spell } from './music.js'

// Palette indices, including for the five- and six-note collections, start at zero.
// Each mode has a useful contrast to its tonic and a note worth listening for.
const colors = {
  Dorian: [3, 5, 'natural sixth'],
  Phrygian: [1, 1, 'lowered second'],
  Lydian: [1, 3, 'raised fourth'],
  Mixolydian: [6, 6, 'lowered seventh'],
  Locrian: [4, 4, 'lowered fifth'],
  'Harmonic major': [3, 5, 'lowered sixth'],
  'Harmonic minor': [4, 6, 'raised seventh'],
  'Melodic minor': [3, 5, 'natural sixth'],
  Blues: [1, 3, 'blue note'],
}

function paths(scale, last) {
  const color = colors[scale]?.[0]
  if (scales[scale].length !== 7) return [0, color]
  if (last == null || last === 0) {
    if (scale === 'Minor') return [0, 2, 5, 6]
    if (scale === 'Dorian' || scale === 'Melodic minor') return [0, color, 4, 1]
    if (scale === 'Lydian') return [0, color, 5, 4]
    return [0, color, 3, 5, 4]
  }
  if (scale === 'Minor') return [[], [4], [5], [4], [0], [6], [0, 2]][last]
  if (last === color && scale === 'Lydian') return [0, 4]
  if (scales[scale][6] === 11) return [[], [4], [5], [4, 1], [0, 5], [1, 3], [0]][last]
  return [0, color]
}

// Try the close inversions and choose the smallest total voice movement.
// Keep the specified bass for the non-tertian palette voicings. In blues,
// rotating the bass can be the only difference between two palette entries.
function nearby(before, after, invert) {
  let best = after
  let cost = Infinity
  if (before) {
    for (let i = 0; i < (invert ? after.length : 1); i++) {
      const rotated = after.slice(i).concat(after.slice(0, i).map((n) => n + 12))
      for (const offset of [0, -12, 12, -24]) {
        const pitches = rotated.map((n) => n + offset)
        const distance = pitches.reduce((sum, n, j) => sum + Math.abs(n - before[j]), 0)
        if (distance < cost) {
          best = pitches
          cost = distance
        }
      }
    }
  }
  return best
}

function explain(p, steps, last, degree, reference, common, pitches) {
  const name = (n) => spell(p, n)
  const home = name(p.root)
  if (last == null && degree === 0) return `Start on ${home}, the home note.`
  const color = colors[p.scale]
  if (color && degree === color[0]) {
    const tone = name(p.root + steps[color[1]])
    return `Listen for ${tone}, the ${color[2]} in ${home} ${p.scale}.`
  }
  if (degree === 0 && steps[6] === 11 && (last === 4 || last === 6))
    return `${name(p.root + 11)} can rise a half step to ${home}.`
  if (common.length === new Set(reference.map((n) => n % 12)).size)
    return last == null
      ? `Try the tonic notes with ${name(pitches[0])} in the bass.`
      : `Keep the same notes with ${name(pitches[0])} in the bass.`
  if (degree === 0) return `Bring the progression back to ${home}.`
  if (common.length) {
    const shared = common.slice(0, 2).map(name).join(' and ')
    return last == null ? `Shares ${shared} with the tonic voicing.` : `Keep ${shared} from the last chord.`
  }
  if (last == null) return `Start away from home with ${name(pitches[0])} in the bass.`
  const i = pitches.findIndex((n, j) => Math.abs(n - reference[j]) === 1)
  if (i >= 0) return `Move ${name(reference[i])} a half step to ${name(pitches[i])}.`
  const motion = pitches[0] - reference[0]
  if (Math.abs(motion) === 2 && pitches.every((n, j) => n - reference[j] === motion))
    return `Move each voice ${motion > 0 ? 'up' : 'down'} a whole step.`
  return 'For contrast, change every chord tone.'
}

// Keep the palette in its original positions. Only a chord added from the
// suggestions follows the preceding voicing. Recompute when the key changes.
export function voicedChords({ p, progression, seventh, voiceLead }) {
  let previous
  return progression.map((d, i) => {
    const entry = chord(p, d, seventh)
    const pitches =
      voiceLead?.[i] && previous
        ? nearby(previous, entry.pitches, scales[p.scale].length === 7)
        : entry.pitches
    previous = pitches
    return { label: entry.label, roman: entry.roman, pitches }
  })
}

export function replaceSequence(s, degrees) {
  s.progression = degrees
  s.voiceLead = []
}

export function fitSequence(s) {
  const inScale = (d) => d < scales[s.p.scale].length
  s.voiceLead = s.progression.map((_, i) => !!s.voiceLead?.[i]).filter((_, i) => inScale(s.progression[i]))
  s.progression = s.progression.filter(inScale)
}

export function chordIdeas(p, degrees = [], seventh = false, voiceLead = []) {
  if (!Object.hasOwn(scales, p?.scale) || !Number.isInteger(p.root) || p.root < 0 || p.root > 11) return []
  const steps = scales[p.scale]
  const sequence = degrees.filter((i) => Number.isInteger(i) && i >= 0 && i < steps.length)
  const last = sequence.at(-1)
  const palette = steps.map((_, i) => chord(p, i, seventh))
  const reference = voiceLead[sequence.length - 1]
    ? voicedChords({ p, progression: sequence, seventh, voiceLead }).at(-1).pitches
    : palette[last ?? 0].pitches
  const classes = new Set(reference.map((n) => n % 12))
  const candidates = paths(p.scale, last)
  const options = []
  for (const [degree, entry] of palette.entries()) {
    if (degree === last) continue
    const { label, roman } = entry
    const pitches = nearby(last == null ? null : reference, entry.pitches, steps.length === 7)
    const common = [...new Set(pitches.map((n) => n % 12).filter((n) => classes.has(n)))]
    const reason = explain(p, steps, last, degree, reference, common, pitches)
    options.push({ degree, label, roman, pitches, reason, shared: common.length })
  }
  // Offer the first path, then prefer new destinations over immediately
  // retracing the last move. Break ties with actual common tones.
  const order = [...new Set(candidates)].filter((d) => d != null && d !== last)
  const rank = (i) => (order.includes(i) ? order.indexOf(i) : order.length)
  const used = (i) => Number(sequence.includes(i))
  options.sort((a, b) => {
    const x = a.degree,
      y = b.degree
    const priority = Number(y === order[0]) - Number(x === order[0])
    return priority || used(x) - used(y) || rank(x) - rank(y) || b.shared - a.shared || x - y
  })
  return options.slice(0, 3).map(({ shared, ...idea }) => idea)
}
