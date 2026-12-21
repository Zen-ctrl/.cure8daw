// This is the entire permission surface shared by the assistant and the local bridge.
// Browser actions use a fixed vocabulary and the same navigation policy as the guest view.
import { instruments, keys, scales, bars, fxRanges } from './music.js'
import {listenContext, lastMeasurement} from './critique.js'
import { visualHelp, readLook, validateVisualCommand } from './visual-settings.js'
import { aidData } from './aid-data.js'
import { gridSteps } from './snapping.js'
import { syncFades } from './fades.js'
import { parts } from './notation.js'
import { branchProject } from './revisions.js'
import { plan, harmonies } from './plans.js'
import { editTools, projectEdit } from './edits.js'
import { analyzeClip, progression } from './harmony.js'
import { webSearch, safeAgentUrl } from './web/policy.js'

const patterns = ['melody', 'chords', 'bass', 'drums', 'arpeggio', 'pad']
const legacy = {
  ...Object.fromEntries(
    patterns.map((name) => [name, 'Generate ' + name + ' at the playhead. Optional bars 1..16.']),
  ),
  volume: 'Relative track dB change. value, track?',
  setVolume: 'Absolute track dB. value -60..12, track?',
  reverb: 'Track reverb. value 0..100 percent, track?',
  tempo: 'Set BPM. value 20..400',
  transpose: 'Shift clip by value -36..36 semitones. track?, clip?',
  move: 'Shift clip by value -128..128 bars. track?, clip?',
  duplicate: 'Copy clip just after itself. track?, clip?',
  mute: 'Toggle mute. track?',
  solo: 'Toggle solo. track?',
  quantize: 'Snap to sixteenths. track?, clip?',
  reverse: 'Reverse MIDI timing. track?, clip?',
  humanize: 'Vary note timings and velocities. track?, clip?',
  sort: 'Group tracks by instrument and name.',
}
const controls = {
  suggestNotes: 'Preview only. Provide notes (1..24 objects with integer pitch 0..127, start, duration and optional velocity 0..1) in state.completion.start to end, in clip beats. User accepts at the piano roll.',
  lesson: 'Open a lesson for review on a separate practice tab. topic melody, harmony, drums, mix or score.',
  renderOptions: 'Open the WAV export options for the user to choose a format and destination.',
  workspace:
    'op focus, split, copyClipTo, copyTrackTo with project (1-based tab), or single with no project. Review required.',
  transcribe:
    'mode melody, harmony or drums. Convert selected audio clip to a muted MIDI track. Review required.',
  freezeMidi: 'op freeze or unfreeze on selected instrument track. Review required.',
  separate: 'Open Stems & MIDI for local setup, file selection and export. Review required.',
  browser:
    'op show/hide/back/forward/reload/stop, search (query, 1..512 characters, Google by default, provider? freesound for samples), navigate (url, public HTTPS), scroll (pages, ±1..5), follow/download (index from shared links) or import (index from shared downloads). Submit alone for review.',
  select: 'Choose track?, clip?, note? by 1-based index.',
  transport: 'op play, backward, pause, stop, home, seek (beat), loop or metronome (enabled boolean).',
  arm: 'track (0 to disarm). Recording is separate.',
  visuals: visualHelp,
  view: 'tab? Clip/Score/Theory/Mix/Device/Stacked/Visuals, zoom? .25..16, rollZoom? .5..12, grid? beat fraction, snapMode? grid/smart/off, overlapMode? power/linear/layer/avoid, snap? (scale), pencil?, fold?, side?, performance? booleans.',
  score:
    'Open score. part? ' +
    Object.keys(parts).join('/') +
    ', scope? clip/track, grid? 8/16/32, size? 1/2/4/8 bars, page? 1-based, zoom? .58..2.4, split?, follow?, tuning? standard/dropD, capo? 0..12.',
  theory:
    'Open theory. degrees? 1-based array up to 16 chords, beats? 1/2/4/8, seventh?, song?, op? scale/preview/melody/insert/aids/nextOutside/chordIdeas. Read theoryAids in state for notes, intervals and possible next chords.',
  preview: 'Audition pitches (1..16 MIDI numbers).',
  history: 'op undo/redo, count? 1..40.',
  file: 'op new/demo/recover/open/folder/save/as/audio/relink/mid/wav/stem. User handles file dialogs.',
  record:
    'op setup opens mic options, review opens the selected take, start on armed track, or stop. Requires review.',
  device: 'kind input/output/midi, index from state, 0 for default. Requires review.',
  plugin:
    'op proteus opens the local Proteus VX panel for manual routing. Otherwise use op scan/inspect/render, index? from state, preset? (-1 for default), parameters? map of numeric IDs to values 0..1. Requires review.',
  settings: 'Open studio settings.',
}
export const tools = Object.freeze({ ...legacy, ...editTools, ...controls })
export const catalog = {
  version: 1,
  tools,
  scales: Object.keys(scales),
  keys,
  instruments: Object.keys(instruments),
  effects: fxRanges,
  units:
    'Track, clip, note, page and degree numbers start at 1. Time is in beats from 0. Clip note times are relative. MIDI pitch 0..127. Current selection is the default.',
  batching:
    'Send {commands:[{action,...}], revision?}. Up to 64. Music edits are staged together for one undo. Selections and edits come first. Follow them with transport and view controls. History, record, settings, device, plugin, workspace, separate, transcribe, freezeMidi, browser and file each run separately. Privileged actions require review in the app.',
}
export const isObject = (x) =>
  x !== null && typeof x === 'object' && !Array.isArray(x) && Object.getPrototypeOf(x) === Object.prototype
function check(ok, why) {
  if (!ok) throw Error(why)
}
const numeric = (value, low, high, integer = false) =>
  Number.isFinite(value) && (!integer || Number.isInteger(value)) && value >= low && value <= high
const indexIn = (v, max) => numeric(v, 1, max, true)
const boolean = (x) => typeof x === 'boolean'
function allowed(c, fields) {
  for (const key of Object.keys(c))
    check(key === 'action' || fields.includes(key), 'Unknown field ' + key + ' for ' + c.action)
}
function only(c, required = [], optional = {}) {
  allowed(c, [...required, ...Object.keys(optional)])
  for (const k of required) check(Object.hasOwn(c, k), 'Missing ' + k)
  for (const [k, validate] of Object.entries(optional))
    if (Object.hasOwn(c, k)) check(validate(c[k]), 'Invalid ' + k + ' for ' + c.action)
}
const oneOf =
  (...values) =>
  (x) =>
    values.includes(x)
const range =
  (low, high, integer = false) =>
  (x) =>
    numeric(x, low, high, integer)
const reviewOnly = [
  'record',
  'settings',
  'device',
  'plugin',
  'file',
  'workspace',
  'separate',
  'browser',
  'freezeMidi',
  'transcribe',
]
const independent = ['history','suggestNotes','lesson','renderOptions', ...reviewOnly]
function browserControl(c) {
  const { op } = c
  const result = { action: 'browser', op }
  if (op === 'search') {
    only(c, ['op', 'query'], { provider: oneOf('freesound') })
    check(
      typeof c.query === 'string' &&
        c.query.length <= 512 &&
        c.query.trim() &&
        !/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u.test(c.query),
      'Use a single line of 1 to 512 characters for a search.',
    )
    result.query = c.query.trim()
    if (c.provider) result.provider = c.provider
    webSearch(result.query, result.provider) // Verify that the encoded query fits the browser's URL limit.
  } else if (op === 'navigate') {
    only(c, ['op', 'url'])
    result.url = safeAgentUrl(c.url)
  } else if (op === 'scroll') {
    only(c, ['op', 'pages'])
    check(numeric(c.pages, -5, 5, true) && c.pages !== 0, 'Scroll up or down by one to five pages.')
    result.pages = c.pages
  } else if (['follow', 'download', 'import'].includes(op)) {
    only(c, ['op', 'index'])
    check(indexIn(c.index, op === 'import' ? 100 : 20), 'Choose an index from the shared browser state.')
    result.index = c.index
  } else {
    only(c, ['op'])
    check(['show', 'hide', 'back', 'forward', 'reload', 'stop'].includes(op), 'Unknown browser operation.')
  }
  return Object.freeze(result)
}
function validateControl(c, p) {
  const op = c.op
  switch (c.action) {
    case 'browser':
      return browserControl(c)
    case 'transport':
      check(
        ['play', 'backward', 'pause', 'stop', 'home', 'seek', 'loop', 'metronome'].includes(op),
        'Invalid transport operation.',
      )
      if (op === 'seek') {
        only(c, ['op', 'beat'])
        check(numeric(c.beat, 0, 4 * bars(p)), 'Seek within this arrangement.')
      } else if (op === 'loop' || op === 'metronome') {
        only(c, ['op', 'enabled'])
        check(boolean(c.enabled), 'Specify enabled as true or false.')
      } else only(c, ['op'])
      break
    case 'visuals':
      return validateVisualCommand(c)
    case 'view':
      only(c, [], {
        tab: oneOf('Clip', 'Stacked', 'Device', 'Score', 'Theory', 'Mix', 'Visuals'),
        zoom: range(0.25, 16),
        rollZoom: range(0.5, 12),
        snap: boolean,
        pencil: boolean,
        grid: oneOf(...gridSteps.map(([q]) => q)),
        snapMode: oneOf('grid', 'smart', 'off'),
        overlapMode: oneOf('power', 'linear', 'layer', 'avoid'),
        side: boolean,
        performance: boolean,
        fold: boolean,
      })
      break
    case 'score':
      only(c, [], {
        part: oneOf(...Object.keys(parts)),
        scope: oneOf('track', 'clip'),
        size: oneOf(1, 2, 4, 8),
        page: range(1, 1e6, true),
        grid: oneOf(8, 16, 32),
        split: boolean,
        follow: boolean,
        zoom: range(0.58, 2.4),
        tuning: oneOf('standard', 'dropD'),
        capo: range(0, 12, true),
      })
      break
    case 'theory':
      only(c, [], {
        op: oneOf('preview', 'scale', 'melody', 'insert', 'aids', 'nextOutside', 'chordIdeas'),
        beats: oneOf(1, 2, 4, 8),
        seventh: boolean,
        song: boolean,
        degrees: (d) =>
          Array.isArray(d) && d.length <= 16 && d.every((v) => indexIn(v, scales[p.scale].length)),
      })
      break
    case 'preview':
      only(c, ['pitches'])
      check(
        Array.isArray(c.pitches) && indexIn(c.pitches.length, 16) && c.pitches.every(range(0, 127, true)),
        'Expected 1 to 16 MIDI pitches.',
      )
      break
    case 'arm':
      only(c, ['track'])
      check(numeric(c.track, 0, p.tracks.length, true), 'No such track.')
      break
    case 'history':
      only(c, ['op'], { count: range(1, 40, true) })
      check(['undo', 'redo'].includes(op), 'Choose undo or redo.')
      break
    case 'lesson':
      only(c,['topic'])
      check(['melody','harmony','drums','mix','score'].includes(c.topic),'Choose a lesson topic.')
      break
    case 'suggestNotes':
      only(c,['notes'])
      check(Array.isArray(c.notes) && indexIn(c.notes.length,24),'Suggest between 1 and 24 notes.')
      for(const n of c.notes) {
        check(isObject(n) && Object.keys(n).every(k=>['pitch','start','duration','velocity'].includes(k)) &&
          numeric(n.pitch,0,127,true) && numeric(n.start,0,1e6) && numeric(n.duration,0.005,4.00001) &&
          (n.velocity===undefined || numeric(n.velocity,0.001,1)), 'Invalid suggested note.')
      }
      break
    case 'renderOptions':
      only(c)
      break
    case 'freezeMidi':
      only(c, ['op'])
      check(['freeze', 'unfreeze'].includes(op), 'Choose freeze or unfreeze.')
      break
    case 'transcribe':
      only(c, ['mode'])
      check(['melody', 'harmony', 'drums'].includes(c.mode), 'Choose melody, harmony or drums.')
      break
    case 'record':
      only(c, ['op'])
      check(['start', 'stop', 'setup', 'review'].includes(op), 'Choose start, stop, setup or review.')
      break
    case 'file':
      only(c, ['op'])
      check(
        [
          'new',
          'demo',
          'recover',
          'open',
          'folder',
          'save',
          'as',
          'audio',
          'relink',
          'mid',
          'wav',
          'stem',
        ].includes(op),
        'Unknown file action.',
      )
      break
    case 'plugin':
      check(['proteus', 'scan', 'inspect', 'render'].includes(op), 'Choose proteus, scan, inspect or render.')
      if (op === 'scan' || op === 'proteus') only(c, ['op'])
      else {
        only(
          c,
          ['op', 'index'],
          op === 'render'
            ? {
                preset: range(-1, 65535, true),
                parameters: (o) =>
                  isObject(o) &&
                  Object.keys(o).length <= 256 &&
                  Object.entries(o).every(([k, v]) => /^(0|[1-9][0-9]{0,9})$/.test(k) && numeric(v, 0, 1)),
              }
            : {},
        )
        check(indexIn(c.index, 65535), 'Specify a scanned plug-in index.')
      }
      break
    case 'device':
      only(c, ['kind', 'index'])
      check(
        ['input', 'output', 'midi'].includes(c.kind) && numeric(c.index, 0, 1024, true),
        'Invalid device.',
      )
      break
    case 'workspace':
      if (op === 'single') only(c, ['op'])
      else {
        only(c, ['op', 'project'])
        check(
          ['focus', 'split', 'copyClipTo', 'copyTrackTo'].includes(op) && indexIn(c.project, 1e4),
          'Choose a valid project tab and operation.',
        )
      }
      break
    case 'separate':
    case 'settings':
      only(c)
      break
    default:
      throw Error('Unknown control.')
  }
}
function legacyPlan(p, t, c, at, cmd) {
  const { action, value, bars: count, track, clip } = cmd
  const fields = ['track', 'clip', 'bars', 'value']
  if (action === 'melody') fields.push('rhythm', 'degrees')
  allowed(cmd, fields)
  if (track !== undefined) check(numeric(track, 0, p.tracks.length, true), 'No such track.')
  if (count !== undefined) check(indexIn(count, 16), 'Use 1..16 bars.')
  if (value !== undefined) check(Number.isFinite(value), 'Use a numeric value.')
  if (cmd.degrees !== undefined)
    check(
      Array.isArray(cmd.degrees) && cmd.degrees.length === 8 && cmd.degrees.every(range(0, 13, true)),
      'Use eight motif steps from 0 to 13.',
    )
  if (cmd.rhythm !== undefined)
    check(['straight', 'syncopated', 'sparse', 'flowing'].includes(cmd.rhythm), 'Unknown rhythm.')
  const bounds = {
    tempo: [20, 400],
    reverb: [0, 100],
    setVolume: [-60, 12],
    volume: [-72, 72],
    move: [-128, 128, true],
    transpose: [-36, 36, true],
  }
  if (Object.hasOwn(bounds, action)) check(numeric(value, ...bounds[action]), 'Invalid value for ' + action)
  const ti = track ? track - 1 : t,
    ci = clip !== undefined ? clip - 1 : ti === t ? c : 0
  if (clip !== undefined) check(indexIn(clip, p.tracks[ti]?.clips.length ?? 0), 'No such clip.')
  return plan(p, ti, ci, at, cmd)
}
function bounds(p) {
  check(p.tracks.length <= 1024, 'Track limit reached.')
  let units = 0
  for (const t of p.tracks)
    for (const c of t.clips) {
      units += 1 + c.notes.length
      check(units <= 1500000, 'Project note limit reached.')
    }
}
export function stage(s, raw, at, copyParts = () => {}) {
  const commands = Array.isArray(raw?.commands) ? raw.commands : [raw]
  check(indexIn(commands.length, 64), 'Send 1 to 64 commands.')
  let p = s.p,
    t = s.t,
    c = s.c,
    n = s.n,
    control,
    edited = false,
    selected = false
  const labels = [],
    tail = []
  let armTrack = p.tracks[s.arm]
  for (const [j, cmd] of commands.entries()) {
    try {
      check(
        isObject(cmd) && typeof cmd.action === 'string' && Object.hasOwn(tools, cmd.action),
        'Unknown DAW command.',
      )
      const a = cmd.action
      if (tail.length && (!Object.hasOwn(controls, a) || a === 'select'))
        throw Error('Put editing and selection before view or transport controls.')
      if (a === 'select') {
        only(cmd, [], {
          track: (v) => indexIn(v, p.tracks.length),
          clip: range(1, 1e7, true),
          note: range(1, 1e7, true),
        })
        const ti = cmd.track !== undefined ? cmd.track - 1 : t
        c = cmd.clip !== undefined ? cmd.clip - 1 : ti === t ? c : 0
        t = ti
        n = cmd.note !== undefined ? cmd.note - 1 : -1
        const tr = p.tracks[t],
          cl = tr?.clips[c]
        check(tr && (!cmd.clip || cl) && (!cmd.note || cl?.notes[n]), 'Missing track, clip or note.')
        selected = true
        labels.push('Select ' + tr.name + (cl ? ' / ' + cl.name : '') + (n >= 0 ? ' · note ' + (n + 1) : ''))
        continue
      }
      if (Object.hasOwn(controls, a)) {
        if (independent.includes(a) || (a === 'theory' && ['insert', 'melody'].includes(cmd.op)))
          check(commands.length === 1, 'Run this command separately.')
        control = validateControl(cmd, p) ?? cmd
        tail.push(control)
        const detail = Object.entries(control)
          .filter(([k]) => k !== 'action')
          .map(([k, v]) => k + ' ' + JSON.stringify(v))
          .join(' · ')
        labels.push(a + (detail ? ' · ' + detail : ''))
        continue
      }
      if (!edited) {
        p = branchProject(s.p)
        copyParts(s.p, p)
        armTrack = p.tracks[s.arm]
        edited = true
      }
      const step = Object.hasOwn(editTools, a) ? projectEdit(p, t, c, at, cmd) : legacyPlan(p, t, c, at, cmd)
      const result = step.apply()
      if (result) {
        ;[t, c] = result
        n = -1
        selected = true
      }
      labels.push(step.label)
      bounds(p)
    } catch (e) {
      throw Error('Step ' + (j + 1) + ' · ' + e.message)
    }
  }
  if (edited) for (const track of p.tracks) syncFades(track)
  return {
    p,
    t,
    c,
    n,
    arm: p.tracks.indexOf(armTrack),
    edited,
    selected,
    labels,
    control,
    tail,
    requiresReview: reviewOnly.includes(control?.action) || ['lesson','renderOptions'].includes(control?.action),
  }
}

export function stateOf(s, revision, transport, params = {}, compact = false) {
  const p = s.p,
    limit = params.limit ?? (compact ? 16 : 128),
    offset = params.offset ?? 0
  const ti = params.track !== undefined ? params.track - 1 : s.t,
    t = p.tracks[ti]
  const ci = params.clip !== undefined ? params.clip - 1 : ti === s.t ? s.c : 0,
    c = t?.clips[ci]
  if (params.track !== undefined) check(t, 'No such track.')
  if (params.clip !== undefined) check(c, 'No such clip.')
  check(indexIn(limit, 512) && numeric(offset, 0, 1e7, true), 'Invalid page range.')
  const summary = {
    revision,
    project: {
      name: p.name,
      bpm: p.bpm,
      root: p.root,
      key: keys[p.root] + ' ' + p.scale,
      scale: p.scale,
      master: p.master,
      ...(p.limiter == null && p.ceiling == null && p.limiterRelease == null ? {} : {
        limiter: !!p.limiter, ceiling: p.ceiling ?? -1, limiterRelease: p.limiterRelease ?? 95,
      }),
      bars: bars(p),
      trackCount: p.tracks.length,
    },
    selection: {
      track: p.tracks[s.t] ? s.t + 1 : null,
      clip: p.tracks[s.t]?.clips[s.c] ? s.c + 1 : null,
      note: s.n >= 0 ? s.n + 1 : null,
    },
    transport,
    view: s.tab,
    visuals: {
      ...readLook(s.visuals ?? s.p.visuals),
      expanded: !!s.visExpanded,
      settings: s.visSettings !== false,
      hold: !!s.visHold,
    },
    tracks: p.tracks.slice(0, compact ? 32 : 1024).map((v, i) => ({
      track: i + 1,
      name: v.name,
      instrument: v.instrument,
      ...(v.frozen ? { frozen: v.frozen.instrument } : {}),
      volume: v.volume,
      pan: v.pan,
      mute: v.mute,
      solo: v.solo,
      clipCount: v.clips.length,
    })),
    focus: {
      track: t ? ti + 1 : null,
      clip: c ? ci + 1 : null,
      clipCount: t?.clips.length ?? 0,
      noteCount: c?.notes.length ?? 0,
      offset,
      limit,
      fx: t?.fx,
    },
    clips:
      t?.clips.slice(offset, offset + limit).map((v, i) => ({
        clip: i + 1 + offset,
        name: v.name,
        start: v.start,
        duration: v.duration,
        noteCount: v.notes.length,
        audio: !!v.audioId,
        offline: !!v.offline,
        offset: v.offset ?? 0,
        reversed: !!v.reversed,
        ...(v.takeId ? { takeRole: v.takeRole, takePart: v.takePart, takeMethod: v.takeMethod } : {}),
        ...(v.fadeIn ? { fadeIn: v.fadeIn, curveIn: v.curveIn, linkedIn: !!v.linkIn } : {}),
        ...(v.fadeOut ? { fadeOut: v.fadeOut, curveOut: v.curveOut, linkedOut: !!v.linkOut } : {}),
      })) || [],
    notes:
      c?.notes.slice(offset, offset + limit).map(({ pitch, start, duration, velocity }, i) => ({
        note: i + 1 + offset,
        pitch,
        start,
        duration,
        velocity,
      })) || [],
    diatonicChords: harmonies(p),
    theoryAids: aidData(s, ti, ci),
    critique: listenContext(p.critique,lastMeasurement(p,revision)),
    score: { ...s.score, page: s.score.page + 1 },
    theory: {
      degrees: s.progression.map((i) => i + 1),
      seventh: !!s.seventh,
      beats: s.chordBeats,
      song: s.songHarmony,
    },
    grid: s.grid,
    snapMode: s.snapMode || 'grid',
    overlapMode: s.overlapMode || 'power',
    snap: s.snap,
    zoom: s.zoom,
    rollZoom: s.rollZoom,
    performance: s.performance,
    arm: s.arm + 1,
  }
  if (c && !compact && c.notes.length <= 20000) {
    const changes = analyzeClip(p, ti, ci)
    const result = progression(p, changes)
    summary.harmony = {
      label: result.label,
      roman: result.roman.slice(0, 512),
      changes: changes
        .slice(0, 128)
        .map(({ start, duration, label, roman }) => ({ start, duration, label, roman })),
    }
  }
  return summary
}
