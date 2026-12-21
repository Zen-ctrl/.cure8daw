import { catalog, isObject, stage, stateOf } from '../control.js'
import { editTools } from '../edits.js'
import { mediaStage, mediaTools } from './operations.js'
import { bars } from '../music.js'

const historyLimit = 40
// Explicitly admit music commands. Adding a browser, device or other desktop
// action to the shared catalog must never grant it to a headless client.
// The shared legacy parser also accepts unused parameters (including track
// zero as a desktop fallback). Don't let an agent silently miss its target.
const legacy = {
  melody: ['bars', 'degrees', 'rhythm'],
  chords: ['bars'],
  bass: ['bars'],
  drums: ['bars'],
  arpeggio: ['bars'],
  pad: ['bars'],
  volume: ['track', 'value'],
  setVolume: ['track', 'value'],
  reverb: ['track', 'value'],
  tempo: ['value'],
  transpose: ['track', 'clip', 'value'],
  move: ['track', 'clip', 'value'],
  duplicate: ['track', 'clip'],
  mute: ['track'],
  solo: ['track'],
  quantize: ['track', 'clip'],
  reverse: ['track', 'clip'],
  humanize: ['track', 'clip'],
  sort: [],
}
const tools = {
  ...Object.fromEntries(Object.keys(legacy).map((name) => [name, catalog.tools[name]])),
  ...editTools,
  melody:
    catalog.tools.melody +
    ' Optional degrees (eight motif offsets 0..13). With degrees, rhythm may be straight/syncopated/sparse/flowing.',
  volume: 'Relative dB change. value -72..72, track? Result limited to -60..12 dB.',
  select: catalog.tools.select,
  transport: 'op home or seek (beat from 0 through project.bars × 4). Applies to subsequent batches.',
  history: catalog.tools.history,
}
const headless = {
  ...catalog,
  tools,
  limits: {
    commands: 64,
    history: historyLimit,
    tracks: 1024,
    notesAndClips: 1500000,
    statePage: 512,
    stateOffset: 10000000,
  },
  batching:
    'Send {commands:[{action,...}], revision?, dryRun?}. Put selection and edits first, then seek or home. ' +
    'Each committed batch increments revision once. Music edits form one undo step. Run history alone. ' +
    'Dry runs validate and preview without changing the session. Patterns start on the current bar.',
}

function fields(value, names) {
  if (!isObject(value)) throw Error('Expected an object.')
  for (const key of Object.keys(value)) if (!names.includes(key)) throw Error('Unknown field ' + key + '.')
}

function selection({ p, t, c, n }) {
  const track = p.tracks[t],
    clip = track?.clips[c]
  return {
    track: track ? t + 1 : null,
    clip: clip ? c + 1 : null,
    note: clip?.notes[n] ? n + 1 : null,
  }
}

// Project snapshots follow the same copy-on-write convention as stage().
// The host owns file access and passes in an already parsed project.
export function createSession(project, options = {}) {
  const { beat = 0, media, assets = [] } = options
  if (!Number.isFinite(beat) || beat < 0 || beat > 4 * bars(project))
    throw Error('Seek within this arrangement.')
  let current = { p: project, t: 0, c: 0, n: -1, arm: -1, beat }
  let revision = 0
  const undo = [],
    redo = []
  const history = () => ({ undo: undo.length, redo: redo.length })

  function state(params = {}) {
    fields(params, ['track', 'clip', 'limit', 'offset'])
    for (const key of Object.keys(params)) {
      const min = key === 'offset' ? 0 : 1
      if (!Number.isInteger(params[key]) || params[key] < min) throw Error('Invalid ' + key + '.')
    }
    const info = stateOf(
      { ...current, progression: [], score: { page: 0 } },
      revision,
      { beat: current.beat, playing: false },
      params,
    )
    // Keep music, notation analysis and theory suggestions, omit GUI defaults.
    if (info.focus.fx) info.focus.fx = { ...info.focus.fx }
    for (const t of info.tracks) t.color = current.p.tracks[t.track - 1].color
    return {
      revision,
      project: info.project,
      selection: info.selection,
      transport: info.transport,
      tracks: info.tracks,
      focus: info.focus,
      clips: info.clips,
      notes: info.notes,
      diatonicChords: info.diatonicChords,
      theoryAids: info.theoryAids,
      critique: info.critique,
      harmony: info.harmony,
      history: history(),
    }
  }

  function execute(request) {
    fields(request, ['commands', 'revision', 'dryRun'])
    const { commands, revision: expected, dryRun = false } = request
    if (expected !== undefined) {
      if (!Number.isSafeInteger(expected) || expected < 0) throw Error('Invalid revision.')
      if (expected !== revision)
        throw Object.assign(Error('Stale revision. Read state before retrying.'), { code: 'STALE_REVISION' })
    }
    if (typeof dryRun !== 'boolean') throw Error('dryRun must be a boolean.')
    if (!Array.isArray(commands) || !commands.length || commands.length > headless.limits.commands)
      throw Error('Send 1 to 64 commands.')
    if (media && typeof commands[0]?.action === 'string' && Object.hasOwn(mediaTools, commands[0].action)) {
      if (commands.length !== 1) throw Error('Run a media operation by itself.')
      const base = revision
      return mediaStage(current, commands[0], media, assets).then((result) => {
        if (base !== revision)
          throw Object.assign(Error('Stale revision. Read state before retrying.'), {
            code: 'STALE_REVISION',
          })
        return finish(result, dryRun)
      })
    }
    for (const [i, cmd] of commands.entries()) {
      if (!isObject(cmd) || typeof cmd.action !== 'string')
        throw Error('Step ' + (i + 1) + ' needs an action.')
      if (
        !Object.hasOwn(tools, cmd.action) ||
        (cmd.action === 'transport' && !['seek', 'home'].includes(cmd.op))
      ) {
        const op = cmd.action === 'transport' && typeof cmd.op === 'string' ? ' ' + cmd.op : ''
        const error = Error('Step ' + (i + 1) + ' · Unsupported headless command: ' + cmd.action + op)
        error.code = 'UNSUPPORTED_COMMAND'
        throw error
      }
      if (Object.hasOwn(legacy, cmd.action)) {
        fields(cmd, ['action', ...legacy[cmd.action]])
        if (cmd.track === 0) throw Error('Track numbers start at 1.')
        if (cmd.rhythm !== undefined && !cmd.degrees) throw Error('A melody rhythm requires motif degrees.')
      }
    }
    return finish(stage(current, { commands }, current.beat), dryRun)
  }

  function finish({ p, t, c, n, edited, labels, tail, control, pending }, dryRun) {
    const replay = control?.action === 'history'
    let next
    if (replay) {
      const { op, count = 1 } = control
      const [source, dest] = op === 'undo' ? [undo, redo] : [redo, undo]
      if (source.length < count) throw Error('Only ' + source.length + ' step(s) available to ' + op + '.')
      next = source.at(-count)
      if (!dryRun) {
        dest.push(current)
        for (let i = 1; i < count; i++) dest.push(source.pop())
        source.pop()
      }
    } else {
      let beat = Math.min(current.beat, 4 * bars(p))
      for (const command of tail) beat = command.op === 'home' ? 0 : command.beat
      next = { p, t, c, n, arm: -1, beat }
      if (!dryRun && edited) {
        undo.push(current)
        if (undo.length > historyLimit) undo.shift()
        redo.length = 0
      }
    }
    if (!dryRun) {
      if (pending) for (const [id, bytes] of pending) media.set(id, bytes)
      current = next
      revision++
    }
    return {
      status: dryRun ? 'preview' : 'applied',
      revision,
      labels,
      dryRun,
      edited: !dryRun && (edited || replay),
      wouldEdit: edited || replay,
      selection: selection(next),
      beat: next.beat,
      history: history(),
    }
  }
  return {
    get project() {
      return current.p
    },
    get revision() {
      return revision
    },
    tools: () => {
      const info = structuredClone(headless)
      if (media) {
        Object.assign(info.tools, mediaTools)
        info.assets = assets.map((item) => ({ ...item.info }))
        info.limits.assets = 32
        info.batching += ' Run importAsset, freezeMidi and transcribe as individual requests.'
      }
      return info
    },
    state,
    execute,
  }
}
