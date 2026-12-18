import { staffOf } from './take-model.js'
import { spell, clamp } from './music.js'
import { visible } from './viewport.js'

export const parts = {
  auto: 'Auto · follow track',
  piano: 'Piano · grand staff',
  guitar: 'Guitar · staff + TAB',
  bassTab: 'Bass · staff + TAB',
  kit: 'Drums · GM kit',
  altoSax: 'Alto sax · E♭',
  tenorSax: 'Tenor sax · B♭',
  sopranoSax: 'Soprano sax · B♭',
  bariSax: 'Baritone sax · E♭',
  treble: 'Treble · concert',
  bass: 'Bass · concert',
  viola: 'Viola · alto clef',
}
export const transposition = { guitar: 12, bassTab: 12, altoSax: 9, tenorSax: 14, sopranoSax: 2, bariSax: 21 }
const relativeMajor = {
  Minor: 3,
  'Harmonic minor': 3,
  'Melodic minor': 3,
  'Minor pentatonic': 3,
  Dorian: 10,
  Phrygian: 8,
  Lydian: 7,
  Mixolydian: 5,
  Locrian: 1,
  Blues: 3,
}
const majorNames = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
export function autoPart(t) {
  if (!t) return 'treble'
  const take = t.clips?.[0]
  if (
    take?.takeId &&
    !take.audioId &&
    take.takePart &&
    take.takePart !== 'auto' &&
    Object.hasOwn(parts, staffOf(take.takePart))
  )
    return staffOf(take.takePart)
  if (t.instrument === 'drums') return 'kit'
  if (/sax/i.test(t.name))
    return /tenor/i.test(t.name)
      ? 'tenorSax'
      : /bari/i.test(t.name)
        ? 'bariSax'
        : /soprano/i.test(t.name)
          ? 'sopranoSax'
          : 'altoSax'
  if (/guitar/i.test(t.name)) return /bass/i.test(t.name) ? 'bassTab' : 'guitar'
  if (/viola\b/i.test(t.name)) return 'viola'
  if (t.instrument === 'bass') return 'bass'
  if (['pad', 'piano'].includes(t.instrument)) return 'piano'
  return 'treble'
}
export function writtenKey(p, part) {
  const shift = transposition[part] || 0,
    root = (p.root + shift) % 12
  const major = (root + (relativeMajor[p.scale] || 0)) % 12
  const signature = major === 6 && spell({ root, scale: p.scale }, major) === 'F♯' ? 'F#' : majorNames[major]
  return { root, scale: p.scale, signature, shift }
}
export function staffPitch(key, pitch) {
  const midi = pitch + key.shift
  let spelling = spell(key, midi)
    .replaceAll('♭', 'b')
    .replaceAll('♯', '#')
    .replaceAll('𝄪', '##')
    .replaceAll('𝄫', 'bb')
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
  let natural = base[spelling[0]],
    delta = (spelling.match(/#/g) || []).length - (spelling.match(/b/g) || []).length
  if (!Number.isInteger((midi - natural - delta) / 12)) {
    spelling = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'][midi % 12]
    natural = base[spelling[0]]
    delta = spelling.endsWith('b') ? -1 : 0
  }
  // C-flat and B-sharp belong to the octave of their printed letter.
  return spelling.toLowerCase() + '/' + ((midi - natural - delta) / 12 - 1)
}
const percussion = {
  35: ['f/4', 'Kick'],
  36: ['f/4', 'Kick'],
  37: ['c/5/x2', 'Side stick'],
  38: ['c/5', 'Snare'],
  39: ['d/5/x2', 'Clap'],
  40: ['c/5', 'Electric snare'],
  41: ['g/4', 'Low floor tom'],
  42: ['g/5/x2', 'Closed hat'],
  43: ['a/4', 'High floor tom'],
  44: ['d/4/x2', 'Foot hat'],
  45: ['b/4', 'Low tom'],
  46: ['g/5/x3', 'Open hat'],
  47: ['d/5', 'Mid tom'],
  48: ['e/5', 'High mid tom'],
  49: ['a/5/x2', 'Crash'],
  50: ['f/5', 'High tom'],
  51: ['f/5/x2', 'Ride'],
  52: ['b/5/x2', 'China'],
  53: ['f/5/x3', 'Ride bell'],
  54: ['e/5/x2', 'Tambourine'],
  55: ['b/5/x2', 'Splash'],
  56: ['d/5/x3', 'Cowbell'],
  57: ['a/5/x2', 'Crash 2'],
  58: ['a/4/x2', 'Vibraslap'],
  59: ['f/5/x2', 'Ride 2'],
}
export const drumKey = (pitch) => percussion[pitch]?.[0] || 'b/4/x2'
export const drumName = (pitch) => percussion[pitch]?.[1] || 'Other · MIDI ' + pitch
// Only the score needs the source index in a flattened track. Preserve it
// without making a copy of the entire song on every page turn. Note arrays are
// shared with the piano roll and replaced on edits. Clip placement is mutable.
const indexes = new WeakMap()
const bySource = new WeakMap()
function trackIndex(s, t) {
  const old = indexes.get(s.p)
  if (old && old.revision === s.revision && old.track === t) return old
  const pieces = []
  let duration = 0,
    first = 0
  for (const c of t.clips) {
    if (c.audioId || c.offline) continue
    const { start, duration: length, notes } = c
    duration = Math.max(duration, start + length)
    // Trimming a clip does not erase the MIDI beyond its right edge.
    const omitted = []
    for (let i = 0; i < notes.length; i++) if (notes[i].start >= length) omitted.push(i)
    pieces.push({ start, duration: length, notes, first, omitted })
    first += notes.length - omitted.length
  }
  const index = { track: t, revision: s.revision, pieces, duration }
  if (Number.isSafeInteger(s.revision)) indexes.set(s.p, index)
  return index
}
function trackNotes(pieces) {
  const notes = []
  for (const c of pieces)
    for (const n of c.notes) {
      if (n.start < c.duration)
        notes.push({ ...n, start: c.start + n.start, duration: Math.min(n.duration, c.duration - n.start) })
    }
  return notes
}

export function scoreSource(s) {
  const t = s.p.tracks[s.t],
    c = t?.clips[s.c]
  if (s.liveTake) return s.liveTake
  if (!t) return
  const versioned = Number.isSafeInteger(s.revision)
  if (s.score.scope !== 'track') {
    if (!c || c.audioId || c.offline) return
    const source = { name: c.name, start: c.start, duration: c.duration, notes: c.notes }
    if (versioned) bySource.set(source, [{ start: 0, duration: c.duration, notes: c.notes, first: 0 }])
    return source
  }
  const { pieces, duration } = trackIndex(s, t)
  if (!duration) return null
  const source = { name: t.name, start: 0, duration }
  // Full-track callers still receive the usual flattened list on demand.
  if (!versioned) return { ...source, notes: trackNotes(pieces) }
  Object.defineProperty(source, 'notes', {
    configurable: true,
    enumerable: true,
    get() {
      const notes = trackNotes(pieces)
      Object.defineProperty(source, 'notes', {
        value: notes,
        enumerable: true,
        writable: true,
        configurable: true,
      })
      bySource.delete(source)
      return notes
    },
  })
  bySource.set(source, pieces)
  return source
}
export function pageNotes(source, offset, count, grid = 16) {
  // Keep a half-tick margin for ties and retriggers shared with adjacent pages.
  const lo = 4 * offset - 2 / grid,
    hi = 4 * (offset + count) + 2 / grid,
    notes = []
  if (source.duration < lo) return notes
  const pieces = bySource.get(source)
  if (!pieces) {
    // Live takes and unversioned sources may be mutated in place between reads.
    for (let i = 0; i < source.notes.length; i++) {
      const n = source.notes[i]
      if (n.start >= hi || n.start >= source.duration || n.start + n.duration < lo || n.velocity <= 0)
        continue
      notes.push({
        ...n,
        index: i,
        duration: clamp(Math.min(n.duration, source.duration - n.start), 0.001, 1e6),
      })
    }
    return notes
  }
  // visible() is half-open. Pad only the index lookup to include notes ending
  // exactly on the margin, then test the actual clipped interval below.
  for (const k of visible(pieces, lo - 1e-8, hi)) {
    const c = pieces[k]
    let skipped = 0
    for (const i of visible(c.notes, lo - c.start - 1e-8, Math.min(c.duration, hi - c.start + 1e-8))) {
      const n = c.notes[i],
        start = c.start + n.start
      if (start >= hi || n.velocity <= 0) continue
      const duration = Math.min(n.duration, c.duration - n.start)
      if (start + duration < lo) continue
      while (c.omitted?.[skipped] < i) skipped++
      notes.push({ ...n, index: c.first + i - skipped, start, duration: clamp(duration, 0.001, 1e6) })
    }
  }
  return notes
}
