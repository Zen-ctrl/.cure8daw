import { chord, chordTypes, describeChord, scales, spell } from './music.js'
import { staffPitch } from './notation.js'
import { analyzeChord } from './harmony.js'
import { visible } from './viewport.js'

const keys = new Map()
const clips = new WeakMap()
const EPS = 1e-8

// Most edits detach the notes array. A drag that changes the same array in
// place can explicitly discard this index when it invalidates the roll range.
export function invalidateNoteAid(notes) {
  clips.delete(notes)
}

// A degree indexes the selected collection. A pentatonic collection has five
// positions, even though its fourth pitch may be a perfect fifth from the root.
function keyFor(p) {
  const id = p.root + ':' + p.scale
  if (!keys.has(id)) {
    const steps = scales[p.scale]
    const degrees = new Uint8Array(12)
    const scaleNotes = steps.map((offset, i) => {
      const pitch = 60 + p.root + offset
      degrees[pitch % 12] = i + 1
      return { name: spell(p, pitch), degree: i + 1, pitch }
    })
    const key = spell(p, p.root) + ' ' + p.scale.toLowerCase()
    keys.set(id, { key, steps, degrees, scaleNotes, names: [] })
  }
  return keys.get(id)
}

// Use the score's printed octave. MIDI 60 is C4 in C major but B♯3 in
// C♯ harmonic minor. The same positions give the diatonic distance of a leap.
function written(p, pitch) {
  const { names } = keyFor(p)
  if (!names[pitch]) {
    const letter = spell(p, pitch)
    const octave = Number(staffPitch({ root: p.root, scale: p.scale, shift: 0 }, pitch).split('/')[1])
    names[pitch] = { name: letter + octave, position: 7 * octave + 'CDEFGAB'.indexOf(letter[0]) }
  }
  return names[pitch]
}

export function spelledPitch(p, pitch) {
  return written(p, pitch).name
}

const natural = [0, 2, 4, 5, 7, 9, 11]
// At zero offset the natural interval above C is perfect or major.
const perfectQualities = ['Diminished', 'Perfect', 'Augmented']
const majorQualities = ['Diminished', 'Minor', 'Major', 'Augmented']
const intervals = [
  'unison',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'octave',
  'ninth',
  'tenth',
  'eleventh',
  'twelfth',
  'thirteenth',
  'fourteenth',
  'fifteenth',
]

function interval(p, a, b) {
  const steps = Math.abs(written(p, b).position - written(p, a).position)
  const degree = steps % 7
  const perfect = degree === 0 || degree === 3 || degree === 4
  const deviation = Math.abs(a - b) - Math.floor(steps / 7) * 12 - natural[degree]
  const quality = perfect ? perfectQualities[deviation + 1] : majorQualities[deviation + 2]
  const name = quality && intervals[steps] ? quality + ' ' + intervals[steps] : Math.abs(a - b) + ' semitones'
  return { steps, name }
}

function unavailable(t, c) {
  if (t?.frozen) return 'Unfreeze this track to inspect its MIDI notes.'
  if (!c) return 'Select a MIDI clip to inspect its notes.'
  if (c.audioId || c.offline || c.audioPath || t.instrument === 'audio')
    return 'Convert audio to MIDI to inspect its notes.'
  if (t.instrument === 'drums') return 'Choose a pitched MIDI clip. Drum notes map to kit sounds.'
  return ''
}

function included(n, duration) {
  return (
    n &&
    Number.isInteger(n.pitch) &&
    n.pitch >= 0 &&
    n.pitch <= 127 &&
    (n.velocity ?? 1) > 0 &&
    Number.isFinite(n.start) &&
    Number.isFinite(n.duration) &&
    duration > 0 &&
    n.duration > 0 &&
    n.start < duration &&
    n.start + n.duration > 0
  )
}

const attack = (n) => Math.max(0, n.start)

// Note arrays are copy-on-write across undo revisions. Keep original IDs and
// sort only the index, once per distinct collection, trim or note array.
function indexOfClip(c, key) {
  const { notes, duration } = c
  const old = clips.get(notes)
  if (old && old.duration === duration && old.key === key && old.size === notes.length) return old
  const indices = new Uint32Array(notes.length)
  let total = 0,
    count = 0,
    sorted = true,
    last = -Infinity
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i]
    if (!included(n, duration)) continue
    if (!key.degrees[n.pitch % 12]) count++
    if (attack(n) < last) sorted = false
    last = attack(n)
    indices[total++] = i
  }
  const order = indices.subarray(0, total)
  if (!sorted) order.sort((i, j) => attack(notes[i]) - attack(notes[j]) || i - j)
  const outside = new Uint32Array(count)
  if (count) {
    let pos = 0
    for (const i of order) if (!key.degrees[notes[i].pitch % 12]) outside[pos++] = i
  }
  const result = { duration, key, size: notes.length, order, outside }
  clips.set(notes, result)
  return result
}

function lowerBound(notes, order, beat, index = 0) {
  let lo = 0,
    hi = order.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    const id = order[mid],
      at = attack(notes[id])
    if (at < beat || (at === beat && id < index)) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function nextOutside(p, ti, ci, ni = -1) {
  const t = p.tracks[ti],
    c = t?.clips[ci]
  if (unavailable(t, c)) return -1
  const { outside } = indexOfClip(c, keyFor(p))
  if (!outside.length) return -1
  const note = Number.isInteger(ni) && c.notes[ni]
  const next = included(note, c.duration) ? lowerBound(c.notes, outside, attack(note), ni + 1) : 0
  return outside[next] ?? outside[0]
}

function previous(p, notes, order, at, pitch) {
  // Simultaneous voices form a chord. Report melodic distance from the
  // closest pitch at the previous distinct onset, never an arbitrary sibling.
  let j = lowerBound(notes, order, at - EPS) - 1
  if (j < 0) return null
  const start = attack(notes[order[j]])
  let prior = notes[order[j]].pitch
  while (--j >= 0 && attack(notes[order[j]]) >= start - EPS) {
    const other = notes[order[j]].pitch
    const difference = Math.abs(other - pitch) - Math.abs(prior - pitch)
    if (difference < 0 || (difference === 0 && other < prior)) prior = other
  }
  const semitones = pitch - prior
  const direction = semitones === 0 ? '' : semitones > 0 ? ' up' : ' down'
  return { name: spelledPitch(p, prior), interval: interval(p, prior, pitch).name + direction, semitones }
}

function triads(p, key) {
  const shapes = []
  for (let i = 0; i < key.steps.length; i++) {
    if (key.steps.length === 7) shapes.push({ ...chord(p, i), degree: i + 1 })
    else {
      // Alternate pentatonic or blues steps need not stack thirds. Find
      // actual tertian triads contained in the collection instead.
      const root = 48 + p.root + key.steps[i]
      for (const type of chordTypes) {
        const { intervals } = type
        if (intervals.length !== 3 || ![3, 4].includes(intervals[1])) continue
        const pitches = intervals.map((n) => root + n)
        if (pitches.every((n) => key.degrees[n % 12]))
          shapes.push({ ...describeChord(p, root, type), pitches, degree: i + 1 })
      }
    }
  }
  return shapes
}

function compatibleChords(p, key, pitch) {
  key.triads ??= triads(p, key)
  return key.triads
    .filter(({ pitches }) => pitches.some((n) => n % 12 === pitch % 12))
    .map(({ label, roman, pitches, degree }) => ({ label, roman, pitches: [...pitches], degree }))
}

function harmonies(p, key, pitch, degree, occupied) {
  const { steps } = key
  const base = degree - 1
  const out = []
  for (const offset of [2, -2, steps.length === 5 ? 3 : 4]) {
    const index = (base + offset + steps.length) % steps.length
    const shift = Math.floor((base + offset) / steps.length)
    const target = pitch + steps[index] - steps[base] + shift * 12
    if (target < 0 || target > 127 || occupied.has(target)) continue
    const size = interval(p, pitch, target)
    const number = size.steps + 1
    const label = number + (['', 'st', 'nd', 'rd'][number] || 'th') + (offset > 0 ? ' above' : ' below')
    out.push({ label, pitch: target, name: spelledPitch(p, target), interval: size.name })
  }
  return out
}

function neighbors(p, key, pitch, occupied) {
  const out = []
  for (const direction of [-1, 1]) {
    for (let target = pitch + direction; target >= 0 && target <= 127; target += direction) {
      const degree = key.degrees[target % 12]
      if (!degree) continue
      if (!occupied.has(target)) out.push({ pitch: target, name: spelledPitch(p, target), degree })
      break
    }
  }
  return out
}

function selection(p, c, key, order, index) {
  const n = c.notes[index]
  const start = attack(n),
    end = Math.min(c.duration, n.start + n.duration)
  const { pitch } = n
  const degree = key.degrees[pitch % 12] || null
  const sounding = new Set([pitch]),
    occupied = new Set()
  // Analyze only notes already sounding at this onset. To prevent doubled
  // pitches, check the entire proposed note span, including later attacks.
  const tolerance = Math.min(EPS, (end - start) / 4)
  for (const i of visible(c.notes, start + tolerance, end - tolerance)) {
    const other = c.notes[i]
    if (!included(other, c.duration)) continue
    occupied.add(other.pitch)
    if (attack(other) <= start + tolerance) sounding.add(other.pitch)
  }
  const detected = analyzeChord(p, [...sounding])
  return {
    index,
    pitch,
    name: spelledPitch(p, pitch),
    degree,
    inScale: !!degree,
    neighbors: degree ? [] : neighbors(p, key, pitch, occupied),
    prior: previous(p, c.notes, order, start, pitch),
    chord: detected ? { label: detected.label, roman: detected.roman } : null,
    chords: degree ? compatibleChords(p, key, pitch) : [],
    harmonies: degree ? harmonies(p, key, pitch, degree, occupied) : [],
  }
}

export function inspectNotes(p, ti, ci, ni = -1) {
  const key = keyFor(p)
  const t = p.tracks[ti],
    c = t?.clips[ci]
  const reason = unavailable(t, c)
  const result = {
    available: !reason,
    reason,
    key: key.key,
    scaleNotes: key.scaleNotes.map((n) => ({ ...n })),
    total: 0,
    outside: 0,
    firstOutside: -1,
    selected: null,
  }
  if (reason) return result
  const { order, outside } = indexOfClip(c, key)
  result.total = order.length
  result.outside = outside.length
  result.firstOutside = outside[0] ?? -1
  if (Number.isInteger(ni) && included(c.notes[ni], c.duration))
    result.selected = selection(p, c, key, order, ni)
  return result
}
