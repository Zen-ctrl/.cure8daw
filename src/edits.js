import { crossfade, clearFades, setFade, syncFades } from './fades.js'
import { writableNote } from './revisions.js'
import { compressorRanges, limiterRanges, remapSidechains } from './dynamics.js'
import { trimAudioTail } from './reverse-clip.js'
import {
  chord,
  clip,
  fxRanges,
  instruments,
  note,
  scales,
  setTempo,
  splitClip,
  track,
  trackUnits,
} from './music.js'

// Timing is measured in quarter-note beats except for a sample's source offset.
const fxHelp = Object.entries({ ...fxRanges, ...compressorRanges })
  .map(([key, [lo, hi]]) => key + ' ' + lo + '..' + hi)
  .join(', ')
export const editTools = Object.freeze({
  setProject:
    'name?, bpm? 20..999, master? -60..6 dB, root? C=0..B=11 or note name, scale? ' +
    Object.keys(scales).join('|') + ', limiter? boolean, ceiling? -24..0 dB, limiterRelease? 10..1500 ms',
  setTrack:
    'track?, name?, volume? -60..12 dB, pan? -1..1, mute?, solo?, color? #rrggbb, instrument? ' +
    Object.keys(instruments).join('|') +
    ', fx? {' +
    fxHelp +
    ', compressor boolean, sidechain 1-based source track or 0 for self}',
  addTrack: 'Append and select a new track. Optional setTrack fields except track. Default piano.',
  removeTrack: 'track? Delete track and its clips.',
  moveTrack: 'track?, toTrack (new 1-based position)',
  duplicateTrack: 'track?, name? Copy next to the original.',
  addClip:
    'track?, name?, start? (song beat, default current bar), duration? (default 16 beats), notes? as in addNotes',
  setClip:
    'track?, clip?, name?, start? (song beat), duration?, toTrack?, offset? (audio source seconds), reversed? (boolean, audio only), fadeIn?/fadeOut? (beats), curveIn?/curveOut? power/linear or crossfade? power/linear/clear',
  splitClip: 'track?, clip?, beat? (song beat, default playhead). Select right half.',
  removeClip: 'track?, clip? Delete this clip.',
  addNotes:
    'track?, clip?, notes: [{pitch 0..127, start in beats from clip start, duration in beats, velocity? 0..1}]',
  replaceNotes: 'track?, clip?, notes as in addNotes. [] clears all MIDI notes.',
  setNote: 'track?, clip?, note (1-based), pitch?, start?, duration?, velocity?',
  removeNotes: 'track?, clip?, notes: [1-based note indices]',
  progression:
    'degrees: [1-based scale steps], beats? per chord (default 4), seventh? boolean, start?, track? (omit for a new piano track), name?, velocity?',
})

// Keep this boundary strict. normalize() intentionally clamps imported projects,
// whereas accepting a malformed command could edit the wrong track or note.
function record(v, field) {
  if (
    !v ||
    typeof v !== 'object' ||
    Array.isArray(v) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(v))
  )
    throw Error(field + ' must be an object.')
  return v
}
const number =
  (lo, hi, integer = false) =>
  (v, field) => {
    if (!Number.isFinite(v) || v < lo || v > hi || (integer && !Number.isInteger(v)))
      throw Error(`${field} must be ${integer ? 'an integer' : 'a number'} from ${lo} to ${hi}.`)
    return v
  }
function bool(v, field) {
  if (typeof v !== 'boolean') throw Error(field + ' must be true or false.')
  return v
}
function name(v) {
  if (typeof v !== 'string' || !v.trim() || v.length > 160 || /[\x00-\x1f\x7f]/.test(v))
    throw Error('Use a name of 1–160 visible characters.')
  return v.trim()
}
function color(v) {
  if (typeof v !== 'string' || !/^#[a-f0-9]{6}$/i.test(v)) throw Error('Use a color like #a5d796.')
  return v
}
function tonic(v, field) {
  if (typeof v !== 'string') return number(0, 11, true)(v, field)
  const match = /^([a-g])([#♯♭b]?)$/i.exec(v.trim())
  if (!match) throw Error('Choose a root note such as C, D♭ or F#.')
  const natural = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[match[1].toLowerCase()]
  return (natural + 12 + (match[2] ? (/[#♯]/.test(match[2]) ? 1 : -1) : 0)) % 12
}
const choice = (options) => (v, field) => {
  const key =
    typeof v === 'string' && Object.keys(options).find((k) => k.toLowerCase() === v.trim().toLowerCase())
  if (!key) throw Error('Choose a valid ' + field + '.')
  return key
}
function fields(value, rules, label) {
  const result = {}
  for (const [k, v] of Object.entries(record(value, label))) {
    if (!Object.hasOwn(rules, k)) throw Error('Unknown ' + label + ' field ' + k + '.')
    result[k] = rules[k](v, k)
  }
  return result
}
function nonempty(obj, label) {
  if (!Object.keys(obj).length) throw Error('Specify at least one ' + label + ' field to change.')
  return obj
}
const maxItems = 1500000
const list =
  (validate, min = 1, max = maxItems) =>
  (values, field) => {
    if (!Array.isArray(values) || values.length < min || values.length > max)
      throw Error(`${field} must have ${min}–${max} items.`)
    return Array.from(values, (x, i) => validate(x, field + '[' + (i + 1) + ']'))
  }
const position = number(0, 1e7),
  duration = number(0.01, 1e6),
  velocity = number(0, 1)
const noteFields = { pitch: number(0, 127, true), start: position, duration: number(0.005, 1e6), velocity }
function midiNote(value, key) {
  const n = fields(value, noteFields, key)
  if (n.pitch === undefined || n.start === undefined || n.duration === undefined)
    throw Error(key + ' needs pitch, start and duration.')
  return note(n.pitch, n.start, n.duration, n.velocity)
}
const numericFields = ranges => Object.fromEntries(Object.entries(ranges).map(([k, range]) => [k, number(...range)]))
const fxFields = {
  ...numericFields({ ...fxRanges, ...compressorRanges }),
  compressor: bool,
  sidechain: number(0, 1024, true),
}
const trackFields = {
  name,
  instrument: choice(instruments),
  color,
  volume: number(-60, 12),
  pan: number(-1, 1),
  mute: bool,
  solo: bool,
  fx: (v) => nonempty(fields(v, fxFields, 'fx'), 'fx'),
}
const trackId = number(1, 1024, true),
  itemId = number(1, maxItems, true)
const onTrack = { track: trackId },
  onClip = { ...onTrack, clip: itemId }
const schema = {
  setProject: { name, bpm: number(20, 999), root: tonic, scale: choice(scales), master: number(-60, 6),
    limiter: bool, ...numericFields(limiterRanges) },
  addTrack: trackFields,
  setTrack: { ...onTrack, ...trackFields },
  removeTrack: onTrack,
  moveTrack: { ...onTrack, toTrack: trackId },
  duplicateTrack: { ...onTrack, name },
  addClip: { ...onTrack, name, start: position, duration, notes: list(midiNote, 0) },
  setClip: {
    ...onClip,
    name,
    start: position,
    duration,
    toTrack: trackId,
    offset: number(0, 1e6),
    reversed: bool,
    fadeIn: number(0, 1e6),
    fadeOut: number(0, 1e6),
    curveIn: choice({ power: 1, linear: 1 }),
    curveOut: choice({ power: 1, linear: 1 }),
    crossfade: choice({ power: 1, linear: 1, clear: 1 }),
  },
  splitClip: { ...onClip, beat: position },
  removeClip: onClip,
  addNotes: { ...onClip, notes: list(midiNote) },
  replaceNotes: { ...onClip, notes: list(midiNote, 0) },
  setNote: { ...onClip, note: itemId, ...noteFields },
  removeNotes: { ...onClip, notes: list(itemId) },
  progression: {
    ...onTrack,
    name,
    start: position,
    degrees: list(number(1, 7, true), 1, 16),
    beats: number(0.125, 128),
    seventh: bool,
    velocity,
  },
}
function checkSize(p, extra, addTrack = false) {
  if (addTrack && p.tracks.length >= 1024) throw Error('The project already has 1,024 tracks.')
  if (extra <= 0) return
  for (const t of p.tracks) extra += trackUnits(t)
  if (extra > maxItems) throw Error('Project exceeds the note and clip limit.')
}
const isAudio = (c) => c.audioId || c.offline
function patchTrack(t, { fx, ...attrs }) {
  Object.assign(t, attrs)
  if (fx) Object.assign(t.fx, fx)
}
function describe(attrs) {
  return Object.entries(attrs)
    .map(([k, v]) => (k === 'fx' ? describe(v) : k + ' ' + v))
    .join(', ')
}
function requireNotes(notes) {
  if (!notes) throw Error('Supply a notes array.')
}
function validateStarts(c, notes) {
  if (notes.some((n) => n.start >= c.duration))
    throw Error('Each note must start inside the clip. Extend the clip first.')
}
function addPhrase(p, i, c, details) {
  const create = i === undefined
  const dest = create ? p.tracks.length : i
  if (!create && !p.tracks[i]) throw Error('Choose an existing track.')
  if (!create && p.tracks[i].frozen) throw Error('Unfreeze this track before adding clips.')
  checkSize(p, 1 + c.notes.length, create)
  return {
    label:
      'Add ' + details + ' at beat ' + c.start + ' to ' + (create ? 'a new piano track' : 'track ' + (i + 1)),
    apply() {
      if (create) p.tracks.push(track('Chords', 'piano', dest))
      const clips = p.tracks[dest].clips
      clips.push(c)
      return [dest, clips.length - 1]
    },
  }
}

// The caller stages consecutive commands on its own project snapshot. Validate
// and describe a single edit here without changing that snapshot until apply().
export function projectEdit(p, trackIndex, clipIndex, beat, command) {
  const { action, ...args } = record(command, 'Command')
  if (typeof action !== 'string' || !Object.hasOwn(schema, action)) throw Error('Unknown project edit.')
  const { track: target, clip: clipNumber, ...data } = fields(args, schema[action], action)
  const i = target === undefined ? trackIndex : target - 1
  const t = p.tracks[i]
  const j = clipNumber === undefined ? (i === trackIndex ? clipIndex : 0) : clipNumber - 1
  const c = t?.clips[j]
  const key = data.fx?.sidechain
  if (key && (!p.tracks[key - 1] || (action === 'setTrack' && key === i + 1)))
    throw Error('Choose a different existing track for the sidechain, or 0 for self.')
  const defaultStart = () => position(Math.floor(beat / 4) * 4, 'Start beat')
  if (action === 'setProject') {
    nonempty(data, 'project')
    const { bpm, ...rest } = data
    if (bpm !== undefined) {
      for (const tr of p.tracks)
        for (const part of tr.clips)
          if (!tr.frozen && isAudio(part)) duration((part.duration * bpm) / p.bpm, 'Resulting audio duration')
    }
    return {
      label: 'Set project ' + describe(data),
      apply() {
        if (bpm !== undefined) setTempo(p, bpm)
        Object.assign(p, rest)
      },
    }
  }
  if (action === 'addTrack') {
    checkSize(p, 0, true)
    const kind = data.instrument ?? 'piano'
    const next = track(data.name ?? instruments[kind], kind, p.tracks.length)
    patchTrack(next, data)
    return {
      label: 'Add ' + kind + ' track ' + next.name,
      apply() {
        p.tracks.push(next)
        return [p.tracks.length - 1, 0]
      },
    }
  }
  if (action === 'progression') {
    const { degrees, beats = 4, seventh = false, start = defaultStart(), velocity = 0.65 } = data
    if (!degrees || degrees.some((n) => n > scales[p.scale].length))
      throw Error('Use 1–16 degrees within the chosen scale.')
    const chords = degrees.map((n) => chord(p, n - 1, seventh))
    const notes = chords.flatMap((ch, k) =>
      ch.pitches.map((pitch) => note(pitch, k * beats, beats, velocity)),
    )
    const names = chords.map((ch) => ch.label).join(' · ')
    const part = clip(data.name ?? names.slice(0, 160), start, beats * chords.length, notes)
    return addPhrase(p, target === undefined ? undefined : i, part, names + ' (' + beats + ' beats each)')
  }

  if (!t) throw Error('Select an existing track.')
  const title = 'Track ' + (i + 1) + ' · ' + t.name
  const currentClip = c ? j : 0
  if (action === 'setTrack') {
    nonempty(data, 'track')
    if (t.frozen && (data.instrument || data.fx?.attack !== undefined || data.fx?.release !== undefined))
      throw Error('Unfreeze this track before changing its instrument or envelope.')
    return {
      label: title + ' · ' + describe(data),
      apply() {
        patchTrack(t, data)
        return [i, currentClip]
      },
    }
  }
  if (action === 'removeTrack')
    return {
      label: 'Delete ' + title + ' and its ' + t.clips.length + ' clips',
      apply() {
        const before = p.tracks.slice()
        p.tracks.splice(i, 1)
        remapSidechains(p, before)
        return [Math.max(0, Math.min(i, p.tracks.length - 1)), 0]
      },
    }
  if (action === 'moveTrack') {
    const to = data.toTrack - 1
    if (!p.tracks[to]) throw Error('Choose an existing toTrack position.')
    return {
      label: 'Move ' + title + ' to position ' + data.toTrack,
      apply() {
        const before = p.tracks.slice()
        p.tracks.splice(i, 1)
        p.tracks.splice(to, 0, t)
        remapSidechains(p, before)
        return [to, currentClip]
      },
    }
  }
  if (action === 'duplicateTrack') {
    checkSize(p, trackUnits(t), true)
    const copyName = data.name ?? t.name.slice(0, 155) + ' copy'
    return {
      label: 'Duplicate ' + title + ' as ' + copyName,
      apply() {
        const copy = structuredClone(t)
        copy.name = copyName
        const before = p.tracks.slice()
        p.tracks.splice(i + 1, 0, copy)
        remapSidechains(p, before)
        return [i + 1, currentClip]
      },
    }
  }
  if (t.frozen) throw Error('Unfreeze this track before editing its clips.')
  if (action === 'addClip') {
    const part = clip(
      data.name ?? 'New phrase',
      data.start ?? defaultStart(),
      data.duration ?? 16,
      data.notes ?? [],
    )
    validateStarts(part, part.notes)
    return addPhrase(
      p,
      i,
      part,
      part.name + ' (' + part.duration + ' beats, ' + part.notes.length + ' notes)',
    )
  }

  if (!c) throw Error('Select an existing clip on track ' + (i + 1) + '.')
  const label = title + ' · Clip ' + (j + 1) + ' · ' + c.name
  if (action === 'setClip') {
    nonempty(data, 'clip')
    const { toTrack, fadeIn, fadeOut, curveIn, curveOut, crossfade: blend, ...patch } = data
    if (blend && [fadeIn, fadeOut, curveIn, curveOut].some((v) => v !== undefined))
      throw Error('Choose a linked crossfade or individual fades.')
    if ((fadeIn ?? 0) > (patch.duration ?? c.duration) || (fadeOut ?? 0) > (patch.duration ?? c.duration))
      throw Error('Fade exceeds clip length.')
    if ((curveIn && fadeIn === undefined && !c.fadeIn) || (curveOut && fadeOut === undefined && !c.fadeOut))
      throw Error('Set the fade length first.')
    const to = toTrack === undefined ? i : toTrack - 1
    if (!p.tracks[to]) throw Error('Choose an existing destination track.')
    if (p.tracks[to].frozen) throw Error('Unfreeze the destination track before adding clips.')
    if (patch.offset !== undefined && !isAudio(c)) throw Error('Only audio clips have a source offset.')
    if (patch.reversed !== undefined && (!c.audioId || c.offline))
      throw Error('Select a linked audio clip to change playback direction.')
    if (c.reversed && patch.duration !== undefined && patch.offset === undefined) {
      const resized = { ...c }
      trimAudioTail(resized, c.duration, patch.duration, p.bpm)
      patch.offset = resized.offset || 0
    }
    return {
      label: label + ' · ' + describe(data),
      apply() {
        Object.assign(c, patch)
        if (patch.reversed === false) delete c.reversed
        const lane = p.tracks[to]
        if (to !== i) {
          t.clips.splice(j, 1)
          lane.clips.push(c)
          syncFades(t)
        }
        syncFades(lane)
        if (blend === 'clear') clearFades(lane, c)
        else if (blend && !crossfade(lane, c, blend))
          throw Error('Crossfade requires two partially overlapping clips on the same track.')
        if (fadeIn !== undefined || curveIn) setFade(lane, c, 'in', fadeIn ?? c.fadeIn ?? 0, curveIn)
        if (fadeOut !== undefined || curveOut) setFade(lane, c, 'out', fadeOut ?? c.fadeOut ?? 0, curveOut)
        return [to, to === i ? j : lane.clips.length - 1]
      },
    }
  }
  if (action === 'removeClip')
    return {
      label: 'Delete ' + label,
      apply() {
        t.clips.splice(j, 1)
        return [i, Math.max(0, Math.min(j, t.clips.length - 1))]
      },
    }
  if (action === 'splitClip') {
    const at = position(data.beat ?? beat, 'Split beat')
    // Use the editor's split rules on a temporary clip. Do not mutate source
    // notes or audio offsets while the user is reviewing the proposal.
    const left = { ...c }
    const right = splitClip({ clips: [left] }, left, at, p.bpm)
    duration(left.duration, 'Left clip duration')
    duration(right.duration, 'Right clip duration')
    if (isAudio(right)) schema.setClip.offset(right.offset, 'Right audio offset')
    for (const part of [left, right])
      for (const n of part.notes) noteFields.duration(n.duration, 'Split note duration')
    checkSize(p, 1 + left.notes.length + right.notes.length - c.notes.length)
    return {
      label: 'Split ' + label + ' at beat ' + at,
      apply() {
        t.clips.splice(j, 1, left, right)
        return [i, j + 1]
      },
    }
  }

  if (isAudio(c)) throw Error('Choose a MIDI clip for note edits.')
  if (action === 'setNote') {
    const { note: index, ...patch } = data
    const n = c.notes[index - 1]
    if (!n) throw Error('Choose an existing 1-based note number.')
    nonempty(patch, 'note')
    if (patch.start !== undefined) validateStarts(c, [patch])
    return {
      label: label + ' · Note ' + index + ' · ' + describe(patch),
      apply() {
        Object.assign(writableNote(c, index - 1), patch)
        return [i, j]
      },
    }
  }
  const { notes } = data
  requireNotes(notes)
  if (action === 'removeNotes') {
    const ids = new Set(notes)
    if (ids.size !== notes.length || notes.some((n) => n > c.notes.length))
      throw Error('Choose unique existing note indices.')
    return {
      label: label + ' · Delete ' + ids.size + ' notes',
      apply() {
        c.notes = c.notes.filter((_, k) => !ids.has(k + 1))
        return [i, j]
      },
    }
  }
  const replace = action === 'replaceNotes'
  validateStarts(c, notes)
  checkSize(p, notes.length - (replace ? c.notes.length : 0))
  return {
    label:
      label +
      ' · ' +
      (replace ? 'Replace ' + c.notes.length + ' notes with ' : 'Add ') +
      notes.length +
      ' notes',
    apply() {
      c.notes = replace ? notes : c.notes.concat(notes)
      return [i, j]
    },
  }
}
