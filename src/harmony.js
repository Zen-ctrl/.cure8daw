import { chord, chordTypes, describeChord, scales } from './music.js'

// A pitch-class mask counts a doubled or rearticulated pitch once. Generate
// transpositions up front so every frame is a lookup, including inversions.
const dictionary = new Map()
for (let root = 0; root < 12; root++)
  for (const type of chordTypes) {
    const mask = type.intervals.reduce((m, n) => m | (1 << ((root + n) % 12)), 0)
    if (!dictionary.has(mask)) dictionary.set(mask, [])
    dictionary.get(mask).push({ type, root })
  }

const diatonic = new Map()
function keyShapes(p) {
  const key = p.root + ':' + p.scale
  if (!diatonic.has(key)) {
    const set = new Set()
    if (scales[p.scale]?.length === 7)
      for (let degree = 0; degree < 7; degree++) {
        for (const seventh of [false, true]) {
          const c = chord(p, degree, seventh)
          set.add(c.root + ':' + c.quality)
        }
      }
    diatonic.set(key, set)
  }
  return diatonic.get(key)
}

function match(p, mask, bass) {
  const choices = dictionary.get(mask)
  if (!choices) return null
  if (choices.length === 1) return choices[0]
  // Augmented triads and diminished sevenths are rotationally symmetric.
  // Prefer the spelling that exists in the key, then the root in the bass.
  // Sus2 and sus4 also share a pitch set, so abstain if neither fits.
  const shapes = keyShapes(p)
  let bestScore = 0,
    best = null
  for (const choice of choices) {
    const score =
      2 * Number(shapes.has(choice.root + ':' + choice.type.quality)) + Number(choice.root === bass)
    if (score > bestScore) {
      bestScore = score
      best = choice
    } else if (score === bestScore) best = null
  }
  return best
}

export function analyzeChord(p, pitches) {
  const notes = [...new Set(pitches.filter((n) => Number.isInteger(n) && n >= 0 && n <= 127))].sort(
    (a, b) => a - b,
  )
  if (notes.length < 3) return null
  const mask = notes.reduce((m, n) => m | (1 << (n % 12)), 0)
  const bass = notes[0] % 12,
    result = match(p, mask, bass)
  return result ? { ...describeChord(p, result.root, result.type, bass), pitches: notes } : null
}

function boundaries(out, clip, origin) {
  // Ignore audio-only references and limit notes to the trimmed clip.
  if (!clip || !clip.notes?.length || !(clip.duration > 0)) return
  for (const note of clip.notes) {
    const n = note.pitch,
      v = note.velocity ?? 1
    if (!(v > 0) || !Number.isInteger(n) || n < 0 || n > 127) continue
    const left = Math.max(0, note.start),
      right = Math.min(clip.duration, note.start + note.duration)
    const length = right - left
    if (!(length > 0) || !Number.isFinite(left + right)) continue
    // The sustained layers let a stable harmony remain audible beneath
    // short passing notes. Never pool pitches across a sequence of time.
    const layer = v < 0.07 ? 0 : length >= 1.5 ? 3 : length >= 0.75 ? 2 : length >= 0.25 ? 1 : 0
    out.push({ time: origin + left, n, layer, delta: 1 }, { time: origin + right, n, layer, delta: -1 })
  }
}

function layer() {
  return {
    pitches: new Int32Array(128),
    classes: new Int32Array(12),
    onsets: new Float64Array(12),
    mask: 0,
    bass: 128,
  }
}
function change(row, n, delta, time) {
  const pc = n % 12
  row.pitches[n] += delta
  if (delta > 0 && !row.classes[pc]) row.onsets[pc] = time
  row.classes[pc] += delta
  if (row.classes[pc]) row.mask |= 1 << pc
  else row.mask &= ~(1 << pc)
  if (delta > 0) row.bass = Math.min(n, row.bass)
  else if (n === row.bass) while (row.bass < 128 && !row.pitches[row.bass]) row.bass++
}

// The lowest actually sounding chord tone determines the slash bass even
// when that tone is played on a separate, shorter bass or keyboard part.
function activeChord(p, rows) {
  const full = rows[0]
  if (!full.mask) return null
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]
    if (!row.mask || (i < rows.length - 1 && row.mask === rows[i + 1].mask)) continue
    const bass = (row.mask & (1 << (full.bass % 12)) ? full.bass : row.bass) % 12
    const found = match(p, row.mask, bass)
    if (!found) continue
    // Retain real seventh and ninth tones, but ignore ornamental additions
    // that are much shorter or much softer than a complete held chord.
    if (i > 0 && full.mask !== row.mask && dictionary.has(full.mask)) {
      let first = Infinity,
        last = 0
      for (let pc = 0; pc < 12; pc++)
        if (full.classes[pc]) {
          first = Math.min(first, full.onsets[pc])
          last = Math.max(last, full.onsets[pc])
        }
      const complete = match(p, full.mask, full.bass % 12)
      // A fleeting, higher melody tone can accidentally reinterpret a
      // sustained seventh as a different root's ninth on the same attack.
      const shiftsRoot = complete && complete.root !== found.root && row.mask & (1 << (full.bass % 12))
      if (last - first < 0.075 && rows[1].mask === full.mask && complete && !shiftsRoot) continue
    }
    return { ...found, bass, mask: row.mask }
  }
  return null
}

function analyze(p, changes) {
  const out = []
  if (changes.length < 6) return out
  changes.sort((a, b) => a.time - b.time)
  const rows = [layer(), layer(), layer(), layer()]
  let i = 0
  while (i < changes.length) {
    const start = changes[i].time
    do {
      const { n, layer, delta } = changes[i++]
      for (let k = 0; k <= layer; k++) change(rows[k], n, delta, start)
    } while (i < changes.length && changes[i].time - start < 1e-8)
    if (i === changes.length) break
    const end = changes[i].time
    const hit = activeChord(p, rows)
    if (!hit) continue
    const last = out.at(-1)
    if (
      last &&
      last.root === hit.root &&
      last.bass === hit.bass &&
      last.quality === hit.type.quality &&
      start - (last.start + last.duration) <= 0.08
    ) {
      last.duration = end - last.start
      continue
    }
    const pitches = []
    for (let n = rows[0].bass; n < 128; n++)
      if (rows[0].pitches[n] && hit.mask & (1 << (n % 12))) pitches.push(n)
    out.push({ ...describeChord(p, hit.root, hit.type, hit.bass), pitches, start, duration: end - start })
  }
  const stable = []
  for (const segment of out) {
    // Do not label transient subsets of a strummed chord or tiny overlaps
    // caused by differing MIDI note-off times.
    if (segment.duration < 0.045) continue
    const prev = stable.at(-1)
    if (prev && prev.label === segment.label && segment.start - (prev.start + prev.duration) <= 0.08) {
      prev.duration = segment.start + segment.duration - prev.start
    } else stable.push(segment)
  }
  return stable
}

function eligible(t, solo) {
  return t && !t.mute && (!solo || t.solo) && t.instrument !== 'drums' && (t.volume ?? 0) > -60
}

export function analyzeClip(p, trackIndex, clipIndex) {
  const t = p.tracks[trackIndex],
    changes = []
  if (
    eligible(
      t,
      p.tracks.some((x) => x.solo),
    )
  )
    boundaries(changes, t.clips[clipIndex], 0)
  return analyze(p, changes)
}

export function analyzeArrangement(p) {
  const solo = p.tracks.some((t) => t.solo),
    changes = []
  for (const t of p.tracks)
    if (eligible(t, solo)) for (const clip of t.clips) boundaries(changes, clip, clip.start ?? 0)
  return analyze(p, changes)
}

// Relative semitone roots and triad quality make these patterns invariant
// under transposition, inversion, and common seventh/ninth embellishments.
const patterns = [
  ['Pachelbel sequence', '0M 7M 9m 4m 5M 0M 5M 7M'],
  ['Circle of fifths', '0M 5M 11d 4m 9m 2m 7M 0M'],
  ['Andalusian cadence', '0m 10M 8M 7M'],
  ['Pop progression', '0M 7M 9m 5M'],
  ['Minor pop progression', '0m 8M 3M 10M'],
  ['Pop progression', '9m 5M 0M 7M'],
  ['Doo-wop progression', '0M 9m 5M 7M'],
  ['Major turnaround', '0M 9m 2m 7M'],
  ['Major turnaround', '0M 9M 2m 7M'],
  ['Major ii–V–I', '2m 7M 0M'],
  ['Minor ii–V–i', '2d 7M 0m'],
  ['Minor ii–V with major resolution', '2d 7M 0M'],
  ['Three-chord progression', '0M 5M 7M'],
  ['Authentic cadence', '7M 0M'],
  ['Authentic cadence', '7M 0m'],
  ['Plagal cadence', '5M 0M'],
  ['Minor plagal cadence', '5m 0M'],
  ['Deceptive cadence', '7M 9m'],
]
function family(quality) {
  if (quality.includes('diminished')) return 'd'
  if (quality.startsWith('minor')) return 'm'
  if (quality.startsWith('major') || quality.startsWith('dominant')) return 'M'
  return '?'
}
export function progression(p, events) {
  const names = [],
    forms = []
  for (const event of events) {
    if (!event?.roman) continue
    if (names.at(-1) !== event.roman) names.push(event.roman)
    const code = ((event.root - p.root + 12) % 12) + family(event.quality || '')
    if (forms.at(-1) !== code) forms.push(code)
  }
  const signature = forms.join(' ')
  let label = ''
  for (const [name, pattern] of patterns) {
    const phrase = pattern.split(' ')
    if (
      signature === pattern ||
      ((signature + ' ').startsWith(pattern + ' ') && forms.every((n, i) => n === phrase[i % phrase.length]))
    ) {
      label = name
      break
    }
  }
  if (!label && forms.length > 2) {
    const tail = patterns.find(([, pattern]) => signature.endsWith(' ' + pattern))
    if (tail) label = tail[0]
  }
  return { label, roman: names.join(' → ') }
}
