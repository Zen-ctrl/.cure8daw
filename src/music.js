import { readTake } from './take-model.js'
import { readPhraseMap } from './phrase-map.js'
import { mixBars, readMasterDynamics, readTrackDynamics } from './dynamics.js'
import { readLook } from './visual-settings.js'
import { readFades, scaleRecording, splitFades, syncFades } from './fades.js'
import { trimAudioTail } from './reverse-clip.js'

import { readBrief } from './critique.js'
export const colors = [
  '#a5d796',
  '#e88da6',
  '#db9f79',
  '#d6c18a',
  '#83c6bf',
  '#87a9eb',
  '#b9a1df',
  '#97c597',
  '#d3a6b8',
  '#a4b6cb',
]
export const instruments = {
  piano: 'Felt piano',
  pad: 'Velvet strings',
  bass: 'Round sub',
  pluck: 'Glass bells',
  lead: 'Silk lead',
  drums: 'Studio kit',
  audio: 'Audio',
}
export const scales = {
  Major: [0, 2, 4, 5, 7, 9, 11],
  Minor: [0, 2, 3, 5, 7, 8, 10],
  'Harmonic major': [0, 2, 4, 5, 7, 8, 11],
  'Harmonic minor': [0, 2, 3, 5, 7, 8, 11],
  'Melodic minor': [0, 2, 3, 5, 7, 9, 11],
  Dorian: [0, 2, 3, 5, 7, 9, 10],
  Phrygian: [0, 1, 3, 5, 7, 8, 10],
  Lydian: [0, 2, 4, 6, 7, 9, 11],
  Mixolydian: [0, 2, 4, 5, 7, 9, 10],
  Locrian: [0, 1, 3, 5, 6, 8, 10],
  'Major pentatonic': [0, 2, 4, 7, 9],
  'Minor pentatonic': [0, 3, 5, 7, 10],
  Blues: [0, 3, 5, 6, 7, 10],
}
export const keys = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
export const clamp = (v, min, max, d = min) => (Number.isFinite(+v) ? Math.max(min, Math.min(max, +v)) : d)
export const pitchName = (n) => keys[n % 12] + (Math.floor(n / 12) - 1)
export const quant = (v, q) => Math.round(v / q) * q
export const bars = mixBars
export const step = (p, i, octave = 4) => {
  const s = scales[p.scale]
  return p.root + 12 * (octave + 1 + Math.floor(i / s.length)) + s[((i % s.length) + s.length) % s.length]
}
const pc = (pitch) => ((pitch % 12) + 12) % 12
const natural = [0, 2, 4, 5, 7, 9, 11]
const letters = 'CDEFGAB'
const degrees = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII']
const chromaticSharp = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const chromaticFlat = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B']
const accidental = (n) => (n > 0 ? '♯' : '♭').repeat(Math.abs(n))
const delta = (n) => pc(n + 6) - 6
const spellingCache = new Map()

// Match a degree to its letter first. A sharp/flat lookup alone misses E♯ in
// F♯ major, C♭ in E♭ minor and the raised leading tone in harmonic minor.
function spelling(p) {
  const root = pc(p.root)
  const key = root + ':' + p.scale
  if (spellingCache.has(key)) return spellingCache.get(key)
  const minor = ['Minor', 'Harmonic minor', 'Melodic minor', 'Minor pentatonic', 'Blues'].includes(p.scale)
  const collection = scales[p.scale] || scales.Major
  const mode = collection.length === 7 ? collection : minor ? scales.Minor : scales.Major
  const signature = minor ? scales.Minor : p.scale === 'Harmonic major' ? scales.Major : mode
  // Among enharmonic tonics use the simpler key signature, then prefer the
  // spelling in the key picker when both signatures require six accidentals.
  let tonic = 0,
    best = Infinity
  for (let i = 0; i < 7; i++) {
    if (Math.abs(delta(root - natural[i])) > 1) continue
    const cost =
      signature.reduce((score, x, j) => score + delta(root + x - natural[(i + j) % 7]) ** 2, 0) +
      (keys[root][0] === letters[i] ? 0 : 0.1)
    if (cost < best) {
      tonic = i
      best = cost
    }
  }
  const signs = signature.map((x, j) => delta(root + x - natural[(tonic + j) % 7]))
  const flats = signs.reduce((a, b) => a + b, 0) < 0
  const names = [...(flats ? chromaticFlat : chromaticSharp)]
  // Spell common borrowed roots as ♭II, ♭III, ♯IV, ♭VI and ♭VII. Use
  // the simpler chromatic spelling if an out-of-key pitch needs two signs.
  const chromaticDegrees = [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6]
  for (let i = 0; i < 12; i++) {
    const letter = (tonic + chromaticDegrees[i]) % 7
    const change = delta(root + i - natural[letter])
    if (Math.abs(change) <= 1) names[pc(root + i)] = letters[letter] + accidental(change)
  }
  for (let i = 0; i < 7; i++) {
    const letter = (tonic + i) % 7,
      pitch = pc(root + mode[i])
    names[pitch] = letters[letter] + accidental(delta(pitch - natural[letter]))
  }
  if (p.scale === 'Blues') {
    const letter = (tonic + 4) % 7
    names[pc(root + 6)] = letters[letter] + accidental(delta(root + 6 - natural[letter]))
  }
  const result = { names, mode, tonic }
  spellingCache.set(key, result)
  return result
}
export function spell(p, n) {
  return spelling(p).names[pc(n)]
}

// Quality, suffix and Roman-numeral convention share one table for generation
// and recognition. A lower-case numeral already denotes a minor third.
export const chordTypes = [
  [[0, 4, 7], 'major', '', ''],
  [[0, 3, 7], 'minor', 'm', ''],
  [[0, 3, 6], 'diminished', 'dim', '°'],
  [[0, 4, 8], 'augmented', '+', '+'],
  [[0, 2, 7], 'suspended second', 'sus2', 'sus2'],
  [[0, 5, 7], 'suspended fourth', 'sus4', 'sus4'],
  [[0, 4, 7, 11], 'major seventh', 'maj7', 'maj7'],
  [[0, 4, 7, 10], 'dominant seventh', '7', '7'],
  [[0, 3, 7, 10], 'minor seventh', 'm7', '7'],
  [[0, 3, 6, 10], 'half-diminished seventh', 'm7♭5', 'ø7'],
  [[0, 3, 6, 9], 'diminished seventh', 'dim7', '°7'],
  [[0, 3, 7, 11], 'minor-major seventh', 'm(maj7)', '(maj7)'],
  [[0, 4, 8, 11], 'augmented major seventh', '+maj7', '+maj7'],
  [[0, 4, 8, 10], 'augmented seventh', '+7', '+7'],
  [[0, 4, 6, 10], 'dominant seventh flat fifth', '7♭5', '7♭5'],
  [[0, 5, 7, 10], 'suspended dominant seventh', '7sus4', '7sus4'],
  [[0, 4, 7, 2], 'major added ninth', 'add9', 'add9'],
  [[0, 3, 7, 2], 'minor added ninth', 'm(add9)', '(add9)'],
  [[0, 4, 7, 11, 2], 'major ninth', 'maj9', 'maj9'],
  [[0, 4, 7, 10, 2], 'dominant ninth', '9', '9'],
  [[0, 3, 7, 10, 2], 'minor ninth', 'm9', '9'],
  [[0, 4, 7, 10, 1], 'dominant flat ninth', '7♭9', '7♭9'],
].map(([intervals, quality, suffix, roman]) => ({
  intervals,
  quality,
  suffix,
  roman,
  minor: intervals.includes(3) && !intervals.includes(4),
}))

export function scaleDegree(p, pitch) {
  const { names, mode, tonic } = spelling(p)
  const degree = (letters.indexOf(names[pc(pitch)][0]) - tonic + 7) % 7
  const alteration = delta(pitch - p.root - mode[degree])
  return { degree: degree + 1, alteration, roman: accidental(alteration) + degrees[degree] }
}

export function describeChord(p, root, type, bass = root) {
  root = pc(root)
  bass = pc(bass)
  const { degree, alteration, roman } = scaleDegree(p, root)
  const label = spell(p, root) + type.suffix + (root === bass ? '' : '/' + spell(p, bass))
  return {
    label,
    root,
    bass,
    degree,
    alteration,
    quality: type.quality,
    roman: (type.minor ? roman.toLowerCase() : roman) + type.roman,
    inversion: type.intervals.indexOf(pc(bass - root)),
  }
}

const stackedQualities = new Map(chordTypes.map((type) => [type.intervals.join(','), type]))
export function chord(p, i, seventh = false) {
  const pitches = [0, 2, 4, ...(seventh ? [6] : [])].map((n) => step(p, n + i, 3))
  const root = pitches[0]
  const type = stackedQualities.get(pitches.map((n) => n - root).join(','))
  if (type) return { ...describeChord(p, root, type), pitches }
  // Stacking alternate notes of a pentatonic or blues scale need not produce
  // an ordinary tertian chord. Show the actual pitches instead of guessing.
  return {
    ...scaleDegree(p, root),
    root: pc(root),
    bass: pc(root),
    inversion: 0,
    quality: 'scale voicing',
    label: pitches.map((n) => spell(p, n)).join(' '),
    pitches,
  }
}
export function note(pitch, start, duration, velocity = 0.75) {
  return {
    pitch: Math.round(clamp(pitch, 0, 127)),
    start: clamp(start, 0, 1e7),
    duration: clamp(duration, 0.005, 1e6),
    velocity: clamp(velocity, 0, 1, 0.75),
  }
}
export function clip(name, start, duration, notes = []) {
  return { name, start, duration, notes }
}
export function track(name, instrument, i, clips = []) {
  return {
    name,
    instrument,
    color: colors[i % colors.length],
    volume: -6,
    pan: 0,
    mute: false,
    solo: false,
    clips,
    fx: {
      attack: instrument === 'pad' ? 120 : 6,
      release: instrument === 'pad' ? 700 : 235,
      cutoff: instrument === 'bass' ? 720 : instrument === 'audio' ? 20000 : 13500,
      resonance: 1,
      delay: ['lead', 'pluck'].includes(instrument) ? 0.18 : 0,
      feedback: 0.33,
      reverb: instrument === 'drums' ? 0.04 : ['bass', 'audio'].includes(instrument) ? 0 : 0.17,
      drive: 0,
    },
  }
}
export function project(name = 'Untitled') {
  return { version: 1, name, bpm: 108, root: 5, scale: 'Minor', master: -3, tracks: [], warnings: [] }
}
const label = (s, def = '') => (typeof s === 'string' ? s.slice(0, 160) || def : def)
export function normalize(raw) {
  if (!Array.isArray(raw?.tracks) || raw.tracks.length > 1024)
    throw Error('Expected a project with up to 1,024 tracks.')
  if (raw.version != null && Number(raw.version) > 1)
    throw Error('Please use a newer version of cure8daw to open this file.')
  const p = project(label(raw.name, 'Untitled'))
  if (raw.critique && typeof raw.critique === 'object') p.critique = readBrief(raw.critique)
  if (raw.visuals && typeof raw.visuals === 'object') p.visuals = readLook(raw.visuals)
  p.bpm = clamp(raw.bpm, 20, 999, 120)
  p.root = Math.floor(clamp(raw.root, 0, 11, 0))
  p.scale = Object.hasOwn(scales, raw.scale) ? raw.scale : 'Major'
  p.master = clamp(raw.master, -60, 6, -3)
  readMasterDynamics(p, raw)
  p.warnings = Array.isArray(raw.warnings) ? raw.warnings.slice(0, 100).map((w) => label(w)) : []
  let total = 0
  p.tracks = raw.tracks.map((t, i) => {
    const v = track(
      label(t.name, 'Track ' + (i + 1)),
      Object.hasOwn(instruments, t.instrument) ? t.instrument : 'piano',
      i,
    )
    if (/^#[0-9a-f]{6}$/i.test(t.color)) v.color = t.color
    v.volume = clamp(t.volume, -60, 12, -6)
    v.pan = clamp(t.pan, -1, 1, 0)
    v.mute = !!t.mute
    v.solo = !!t.solo
    for (const [k, [a, b]] of Object.entries(fxRanges)) v.fx[k] = clamp(t.fx?.[k], a, b, v.fx[k])
    readTrackDynamics(v.fx, t.fx, i, raw.tracks.length)
    const readClip = (c) => {
      if ((total += 1 + (c.notes?.length || 0)) > 1500000)
        throw Error('Project exceeds the note and clip limit.')
      const cc = clip(
        label(c.name, v.name),
        clamp(c.start, 0, 1e7),
        clamp(c.duration, 0.01, 1e6),
        (c.notes || []).map((n) => note(n.pitch, n.start, n.duration, n.velocity)),
      )
      if (c.audioId || c.audioPath || c.offline) {
        cc.audioId = label(c.audioId)
        cc.offset = clamp(c.offset, 0, 1e6)
        if (c.reversed === true) cc.reversed = true
        cc.offline = !!c.offline || !cc.audioId
        cc.fileName = label(c.fileName || c.audioPath?.split(/[\\/]/).pop(), cc.name)
      }
      readTake(c, cc)
      if (c.voiceMap && !cc.audioId) readPhraseMap(c, cc)
      return readFades(cc, c)
    }
    v.clips = (t.clips || []).map(readClip)
    syncFades(v)
    if (t.frozen != null) {
      // The proxy is an ordinary embedded recording. Its MIDI source is
      // precisely one layer deep, sharing this project's size budget.
      const { instrument, clips } = t.frozen
      const proxy = v.clips[0]
      if (
        v.instrument !== 'audio' ||
        v.clips.length !== 1 ||
        !proxy.audioId ||
        proxy.notes.length ||
        proxy.offset ||
        proxy.reversed ||
        !Object.hasOwn(instruments, instrument) ||
        instrument === 'audio' ||
        !Array.isArray(clips) ||
        !clips.length ||
        t.frozen.frozen
      )
        throw Error('Invalid frozen track.')
      const source = clips.map(readClip)
      if (source.some((c) => c.audioId || c.offline)) throw Error('Expected a MIDI freeze source.')
      v.frozen = { instrument, clips: source }
      syncFades(v.frozen)
    }
    return v
  })
  return p
}
export const fxRanges = {
  attack: [1, 500],
  release: [10, 2000],
  cutoff: [80, 20000],
  resonance: [0, 18],
  delay: [0, 0.8],
  feedback: [0, 0.85],
  reverb: [0, 1],
  drive: [0, 1],
}
export function pattern(p, kind, start = 0, count = 4, variant = 0, degrees = [0, 5, 2, 6]) {
  const notes = [],
    n = (...a) => notes.push(note(...a))
  for (let i = 0; i < count; i++) {
    const b = 4 * i,
      d = degrees[i % degrees.length],
      a = chord(p, d, true).pitches.map((x) => (x > 66 ? x - 12 : x))
    if (kind === 'drums') {
      for (let j = 0; j < 16; j++) {
        if ([0, 6, 10, ...(i % 2 ? [14] : [])].includes(j)) n(36, b + j / 4, 0.24, 0.87)
        if (j === 4 || j === 12) n(38, b + j / 4, 0.28, 0.83)
        if (j % 2 === 0 || j === 7 || j === 15)
          n(j === 14 ? 46 : 42, b + j / 4, 0.11, j % 4 === 2 ? 0.52 : j % 2 ? 0.2 : 0.34)
      }
    } else if (kind === 'bass') {
      const root = (step(p, d, 1) % 12) + 29
      const x = root - 5 + (root < 34 ? 12 : 0)
      ;[0, 1.5, 2.5, 3.25].forEach((at, j) =>
        n(x + (j === 2 ? 12 : j === 3 ? 7 : 0), b + at, [1.3, 0.78, 0.45, 0.59][j], 0.8 - j * 0.05),
      )
    } else if (kind === 'piano' || kind === 'pad') {
      for (const [j, x] of a.entries()) {
        const y = x + (kind === 'pad' ? 12 : 0)
        if (kind === 'pad') n(y, b, 3.94, 0.38 + j * 0.04)
        else {
          n(y, b + j * 0.012, 1.37, 0.66 - j * 0.04)
          n(y + (j === 0 ? 12 : 0), b + 1.75 + j * 0.009, 0.62, 0.45)
          n(y, b + 2.75, 1.06, 0.56)
        }
      }
    } else if (kind === 'pluck') {
      for (let j = 0; j < 8; j++)
        if ((j + i + variant) % 5 !== 0)
          n(a[[0, 2, 1, 3, 1, 2, 0, 3][j]] + 12, b + j * 0.5, 0.29, 0.44 + 0.17 * (j % 2))
    } else {
      const seq = [
        [4, 6, 7, 9, 7, 6],
        [5, 7, 9, 11, 9, 7],
        [7, 9, 11, 13, 11, 9],
        [6, 4, 3, 1, 2, 0],
      ][(i + variant) % 4]
      ;[0, 0.75, 1.25, 2, 2.75, 3.5].forEach((at, j) => {
        if (j !== 4 || i % 2 === 0)
          n(
            step(p, seq[j], 4),
            b + at,
            [0.64, 0.34, 0.57, 0.68, 0.47, 0.39][j],
            0.66 + 0.13 * Math.sin(i + j),
          )
      })
    }
  }
  return clip(
    {
      piano: 'Voicings',
      lead: 'Motif',
      bass: 'Foundation',
      pluck: 'Arpeggio',
      drums: 'Break',
      pad: 'Suspension',
    }[kind] || 'Phrase',
    start,
    count * 4,
    notes,
  )
}
export function demo() {
  const p = project('Afterimage')
  const rows = [
    ['Felt Piano', 'piano', ['Prelude', 'Broken chords', 'Refrain', 'Voicings', 'Reprise', 'Coda']],
    ['Chamber', 'pad', [null, 'Bloom', 'Soft strings', null, 'Bloom II', 'Release']],
    ['Glass Lead', 'lead', ['First light', 'Answer', 'Lift', null, 'Last light', null]],
    ['Sub Bass', 'bass', [null, 'Anchor', 'Anchor II', 'Deep cut', 'Anchor', null]],
    ['Celesta', 'pluck', [null, null, 'Raindrops', 'Falling', 'Glints', 'Distant']],
    ['Studio Drums', 'drums', [null, 'Pocket', 'Pocket II', 'Break', 'Final beat', null]],
    ['Echo Keys', 'piano', [null, null, null, 'Interlude', null, 'Tail']],
    ['Air Strings', 'pad', ['Suspended', null, null, null, 'Suspended II', 'Fade']],
  ]
  p.tracks = rows.map(([name, kind, parts], i) => {
    const t = track(name, kind, i)
    t.volume = [-6, -12, -10, -7, -11, -5, -11, -16][i]
    t.pan = [-0.12, 0.17, 0, 0, 0.32, 0, -0.3, 0.1][i]
    parts.forEach((name, j) => {
      if (name) {
        const c = pattern(p, kind, j * 16, 4, j % 3)
        c.name = name
        if (i === 6)
          c.notes = c.notes.filter((_, k) => k % 3 === 0).map((x) => ({ ...x, pitch: x.pitch + 12 }))
        if (i === 7) c.notes = c.notes.map((x) => ({ ...x, pitch: x.pitch - 12 }))
        t.clips.push(c)
      }
    })
    return t
  })
  return p
}
// A thaw restores the original instrument and clips but keeps any live mix edits.
// Detach clip shells so changing them never mutates a revision's frozen source.
export function thawTrack(t) {
  if (!t?.frozen) throw Error('Select a frozen track.')
  const { frozen, ...rest } = t
  return {
    ...rest,
    fx: { ...t.fx },
    instrument: frozen.instrument,
    clips: frozen.clips.map((c) => ({ ...c })),
  }
}
export function trackUnits(t) {
  let units = 0
  for (const c of t.clips) units += 1 + c.notes.length
  if (t.frozen) for (const c of t.frozen.clips) units += 1 + c.notes.length
  return units
}
export function setTempo(p, value) {
  const bpm = clamp(value, 20, 999, p.bpm)
  if (bpm === p.bpm) return
  for (const [i, t] of p.tracks.entries()) {
    // A fixed recording cannot follow a new beat grid. Restore the source.
    if (t.frozen) {
      p.tracks[i] = thawTrack(t)
      continue
    }
    for (const c of t.clips) if (c.audioId || c.offline) scaleRecording(c, bpm, p.bpm)
    syncFades(t)
  }
  p.bpm = bpm
}
export function splitClip(t, c, at, bpm) {
  if (t.frozen) throw Error('Unfreeze this track before splitting it.')
  const d = at - c.start
  if (d <= 0 || d >= c.duration) throw Error('Position the playhead inside the selected clip.')
  const next = { ...c, start: at, duration: c.duration - d, notes: [] }
  if (c.audioId || c.offline) {
    if (c.reversed) {
      next.offset = c.offset || 0
      trimAudioTail(c, c.duration, d, bpm)
    } else next.offset = (c.offset || 0) + (d * 60) / bpm
  }
  for (const n of c.notes)
    if (n.start + n.duration > d)
      next.notes.push({
        ...n,
        start: Math.max(0, n.start - d),
        duration: Math.min(n.duration, n.start + n.duration - d),
      })
  c.notes = c.notes
    .filter((n) => n.start < d)
    .map((n) => ({ ...n, duration: Math.min(n.duration, d - n.start) }))
  c.duration = d
  splitFades(c, next)
  t.clips.splice(t.clips.indexOf(c) + 1, 0, next)
  // Edit proposals can split a detached copy of a single clip. Preserve its
  // outer edges for reconciliation with its neighbors when committed.
  if (t.clips.length > 2 && (c.linkIn || next.linkOut)) syncFades(t)
  return next
}
