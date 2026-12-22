import { keys, scales } from './music.js'

const lanes = ['events', 'bass', 'drums']
const fields = ['pitch', 'start', 'duration', 'velocity']
const extra = ['slice', 'reverse', 'unpitched']
const styles = ['pulse', 'syncopated', 'sparse', 'none']
const limit = 1024
const index = (n, size) => Number.isInteger(n) && n >= 0 && n < size
const byTime = (a, b) => a.start - b.start
const endOf = (notes) => notes.reduce((end, n) => Math.max(end, n.start + n.duration), 0)

function check(ok, message = 'Invalid sampler edit. Check the lane, note and edit values.') {
  if (!ok) throw Error(message)
}

function only(record, fields) {
  check(
    !!record &&
      typeof record === 'object' &&
      !Array.isArray(record) &&
      Object.keys(record).every((k) => fields.includes(k)),
  )
}

function settings({ mode, count, bpm, root, arrange = false, grid = 0, key }) {
  const tonic = key?.root ?? key ?? root % 12
  const scale = key?.scale ?? 'Major'
  check(
    ['melody', 'beatbox', 'mixed'].includes(mode) &&
      index(count - 1, 16) &&
      Number.isInteger(count) &&
      index(root, 128) &&
      Number.isFinite(bpm) &&
      bpm >= 20 &&
      bpm <= 999 &&
      [0, 0.25, 0.5].includes(grid) &&
      typeof arrange === 'boolean' &&
      index(tonic, 12) &&
      typeof scale === 'string' &&
      Object.hasOwn(scales, scale),
    'Check your sampler settings and tempo.',
  )
  return { mode, count, bpm, root, arrange, grid, key: { root: tonic, scale }, end: bpm / 2 }
}

// The only fields allowed to leave the local analysis pass are musical values.
// Keep free timing and dynamics at source precision throughout edits.
function midi({ pitch, start, duration, velocity }, end) {
  check(
    index(pitch, 128) &&
      [start, duration, velocity].every(Number.isFinite) &&
      start >= 0 &&
      duration >= 0.000001 &&
      velocity >= 0 &&
      velocity <= 1,
    'Check the MIDI pitch, timing and velocity.',
  )
  check(start < end && start + duration <= end + 1e-8, 'Sampler notes must fit in 30 seconds.')
  return { pitch, start, duration: Math.min(end - start, duration), velocity }
}

function readNote(note, lane, options) {
  const n = midi(note, options.end)
  if (lane !== 'events') return n
  const { slice, reverse, unpitched } = note
  check(
    index(slice, options.count) && typeof reverse === 'boolean' && typeof unpitched === 'boolean',
    'Check the slice number, playback direction and tuning.',
  )
  return { ...n, slice, reverse, unpitched }
}

function bounded(notes) {
  check(Array.isArray(notes) && notes.length <= limit, 'Use at most 1,024 notes per sampler part.')
  return notes
}

function copy(phrase, options) {
  const result = {}
  for (const lane of lanes) {
    result[lane] = Array.from(bounded(phrase[lane]), (note) => readNote(note, lane, options)).sort(byTime)
    const active = []
    for (const n of result[lane]) {
      for (let i = active.length - 1; i >= 0; i--) if (active[i] <= n.start + 1e-8) active.splice(i, 1)
      check(active.length < 16, 'Use at most 16 simultaneous notes in one sampler part.')
      active.push(n.start + n.duration)
    }
  }
  check(result.events.length, 'The sampler needs at least one note.')
  return result
}

// Repeated notes trigger the same cut, even during live monitoring. Drums
// keep consistent pads regardless of which beat was detected first.
export function sliceFor(note, count, pitches = new Map()) {
  if (note.unpitched) return (note.pitch === 36 ? 0 : note.pitch === 38 ? 1 : 2) % count
  if (!pitches.has(note.pitch)) pitches.set(note.pitch, pitches.size % count)
  return pitches.get(note.pitch)
}

function sampleLine(notes, unpitched, options) {
  const { grid, end, count } = options
  const pitches = new Map()
  return Array.from(bounded(notes), (n) => midi(n, end))
    .sort(byTime)
    .map((n) => {
      if (grid) {
        n.start = Math.min(Math.round(n.start / grid), Math.ceil(end / grid) - 1) * grid
        n.duration = Math.min(n.duration, end - n.start)
      }
      const note = { ...n, reverse: false, unpitched }
      return { ...note, slice: sliceFor(note, count, pitches) }
    })
}

export function makePhrase({ melody = [], drums = [] }, options) {
  const opts = settings(options)
  const events = [
    ...sampleLine(opts.mode === 'beatbox' ? [] : melody, false, opts),
    ...sampleLine(opts.mode === 'melody' ? [] : drums, true, opts),
  ].sort(byTime)
  check(
    events.length,
    opts.mode === 'beatbox'
      ? 'No beats detected. Try Melody or a clearer beatbox take.'
      : opts.mode === 'melody'
        ? 'No melody detected. Try Beatbox or sing one note at a time.'
        : 'No notes detected. Try a clearer voice take.',
  )
  const phrase = { events, bass: [], drums: [] }
  if (opts.arrange) backing(phrase, opts, 'pulse')
  return copy(phrase, opts)
}

function inKey(pitch, key) {
  const scale = scales[key.scale]
  // Snap only generated parts to the key. The singer can bend outside it.
  for (const delta of [0, -1, 1, -2, 2, -3, 3]) {
    const p = pitch + delta
    if (index(p, 128) && scale.includes((p - key.root + 12) % 12)) return p
  }
  return pitch
}

// Follow recorded kick placements and changes in the vocal line. If the
// input has no percussion, supply a groove starting on its first attack.
function backing(phrase, { key, bpm }, style) {
  check(styles.includes(style))
  const events = [...phrase.events].sort(byTime)
  phrase.bass = []
  phrase.drums = []
  if (style === 'none') return
  check(events.length)
  const melody = events.filter((n) => !n.unpitched)
  const hits = events.filter((n) => n.unpitched)
  const end = endOf(events)
  const step = bpm > 300 ? 2 : 1
  function put(lane, pitch, start, duration, velocity) {
    if (end - start >= 0.005)
      phrase[lane].push({ pitch, start, duration: Math.min(duration, end - start), velocity })
  }
  let pointer = 0
  function low(start, velocity) {
    while (melody[pointer + 1]?.start <= start) pointer++
    const pitch = melody[pointer]?.pitch ?? key.root
    put('bass', 33 + ((inKey(pitch, key) + 3) % 12), start, style === 'sparse' ? 1.5 : 0.68, velocity * 0.8)
  }
  if (hits.length) {
    let next = 0
    for (const { start, pitch, duration, velocity } of hits) {
      put('drums', pitch, start, duration, velocity)
      if ((pitch === 36 || (style === 'syncopated' && pitch === 38)) && start >= next) {
        low(start, velocity)
        next = start + (style === 'sparse' ? 1.5 : 0.5)
      }
    }
    if (phrase.bass.length) return
  }
  for (let i = 0, at = events[0].start; at < end; i++, at += step) {
    if (style === 'sparse' && i % 2) continue
    const off = style === 'syncopated' && i % 4 === 2 ? 0.5 : 0
    if (!hits.length) {
      put('drums', i % 2 ? 38 : 36, at + off, 0.18, i % 2 ? 0.6 : 0.78)
      if (style !== 'sparse') put('drums', 42, at + 0.5, 0.09, i % 2 ? 0.37 : 0.43)
    }
    if (i % 2 === 0 || style === 'syncopated') low(at + off, i % 2 ? 0.62 : 0.83)
  }
}

// Local models have a compact musical vocabulary. The main process builds
// the schema itself, never from arbitrary inbound schema data.
const changes = [
  'keep',
  'reverse',
  'next cut',
  'raise octave',
  'lower octave',
  'louder',
  'softer',
  'staccato',
  'swing',
  'tighten',
  'roll',
  'vary',
]
const targets = ['all', 'first', 'last', 'alternating']
const repeats = ['once', 'twice', 'answer']
const choices = { change: changes, target: targets, backing: ['keep', ...styles], play: repeats }

function play(phrase, options, change, target) {
  check(changes.includes(change) && targets.includes(target))
  const notes = phrase.events
  const roll = []
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i]
    if (
      (target === 'first' && i > 0) ||
      (target === 'last' && i !== notes.length - 1) ||
      (target === 'alternating' && i % 2 === 0)
    )
      continue
    switch (change) {
      case 'reverse':
        n.reverse = !n.reverse
        break
      case 'next cut':
        n.slice = (n.slice + 1) % options.count
        break
      case 'raise octave':
        if (!n.unpitched) n.pitch += 12
        break
      case 'lower octave':
        if (!n.unpitched) n.pitch -= 12
        break
      case 'louder':
        n.velocity = Math.min(1, n.velocity * 1.25)
        break
      case 'softer':
        n.velocity *= 0.75
        break
      case 'staccato':
        n.duration *= 0.52
        break
      case 'tighten':
        // Move halfway to a sixteenth. Retain some of the singer's timing.
        n.start = Math.min(options.end - n.duration, (n.start + Math.round(n.start * 4) / 4) / 2)
        break
      case 'swing': {
        if (Math.abs((n.start % 1) - 0.5) < 0.17) {
          const delay = Math.min(1 / 6, n.duration * 0.35)
          n.start += delay
          n.duration -= delay
        }
        break
      }
      case 'roll':
        n.duration /= 2
        roll.push({ ...n, start: n.start + n.duration, velocity: n.velocity * 0.82 })
        break
      case 'vary':
        if (n.unpitched) n.slice = (n.slice + 1) % options.count
        else n.pitch = inKey(n.pitch + (i % 2 ? -2 : 2), options.key)
        break
    }
  }
  phrase.events.push(...roll)
}

function repeat(phrase, transpose, end) {
  check(Number.isInteger(transpose) && Math.abs(transpose) <= 24)
  const span = Math.max(...lanes.map((lane) => endOf(phrase[lane])))
  const offset = Math.ceil(span * 4) / 4
  check(offset + span <= end + 1e-8, 'The repeated pattern must fit in 30 seconds.')
  for (const lane of lanes) {
    const notes = phrase[lane]
    notes.push(
      ...notes.map((n) => ({
        ...n,
        start: n.start + offset,
        pitch: n.pitch + (lane === 'drums' || n.unpitched ? 0 : transpose),
      })),
    )
  }
}

function changeNote(phrase, options, edit) {
  const { op, lane, index: i, ...values } = edit
  check(lanes.includes(lane))
  const part = phrase[lane]
  if (op !== 'add') check(index(i, part.length))
  if (op === 'remove') {
    only(values, [])
    part.splice(i, 1)
    return
  }
  only(values, lane === 'events' ? [...fields, ...extra] : fields)
  if (op === 'set') {
    check(Object.keys(values).length)
    part[i] = readNote({ ...part[i], ...values }, lane, options)
  } else {
    check(op === 'add' && !Object.hasOwn(edit, 'index'))
    part.push(readNote({ slice: 0, reverse: false, unpitched: false, ...values }, lane, options))
  }
}

// All operations are transactional. Unknown properties (including command
// names), non-finite numbers and out-of-range note requests fail closed.
export function applyPhraseEdits(phrase, options, edits) {
  const opts = settings(options)
  const next = copy(phrase, opts)
  check(Array.isArray(edits) && edits.length > 0 && edits.length <= 64, 'Send 1 to 64 sampler edits.')
  for (const edit of edits) {
    check(edit && typeof edit === 'object' && !Array.isArray(edit))
    if (edit.op === 'backing') {
      only(edit, ['op', 'style'])
      backing(next, opts, edit.style)
    } else if (edit.op === 'repeat') {
      only(edit, ['op', 'transpose'])
      repeat(next, Object.hasOwn(edit, 'transpose') ? edit.transpose : 0, opts.end)
    } else if (edit.op === 'play') {
      only(edit, ['op', 'change', 'target'])
      play(next, opts, edit.change, edit.target)
    } else changeNote(next, opts, edit)
    for (const lane of lanes) bounded(next[lane])
  }
  return copy(next, opts)
}

function gestures(reply) {
  only(reply, Object.keys(choices))
  for (const [key, allowed] of Object.entries(choices)) check(allowed.includes(reply[key]))
  const edits = [{ op: 'play', change: reply.change, target: reply.target }]
  if (reply.backing !== 'keep') edits.push({ op: 'backing', style: reply.backing })
  if (reply.play !== 'once') edits.push({ op: 'repeat', transpose: reply.play === 'answer' ? 7 : 0 })
  return edits
}

// Keep unrelated actions out of a small model's grammar. It can otherwise
// repeat the whole performance in response to a request about one note.
function vocabulary(prompt) {
  if (/\b(tighten|quantize|quantise|fix timing|clean up timing)\b/i.test(prompt))
    return { change: ['tighten'], target: targets, backing: ['keep'], play: ['once'] }
  const repeat = /\b(repeat|twice|extend|longer|continue|answer|echo|again|loop|double)\b/i.test(prompt)
  const backing =
    /\b(backing|backbeat|bass|drums?|percussion|groove|beats?|kit|accompaniment|rhythm section|arrange|arrangement)\b/i.test(
      prompt,
    )
  const slices =
    /\b(reverse|backwards?|cuts?|slices?|notes?|melody|octave|higher|lower|quieter|louder|softer|volume|shorter|staccato|swing|roll|stutter|variation|vary)\b/i.test(
      prompt,
    )
  if (!repeat && !backing && !slices) return { ...choices, play: ['once'] }
  return {
    change: slices ? changes : ['keep'],
    target: slices ? targets : ['all'],
    backing: backing ? choices.backing : ['keep'],
    play: repeat ? repeats : ['once'],
  }
}

// A dedicated, constrained correction request lets even small local models
// choose a pitch for each ambiguous sung note. Keep the timing and dynamics.
function tuning(prompt, data) {
  if (
    !/\b(tune|retune|pitch correction|correct (the )?pitch|fix (the )?(pitch|tuning)|in key)\b/i.test(prompt)
  )
    return
  const { tonic, scale, events } = data
  if (
    !index(tonic, 12) ||
    typeof scale !== 'string' ||
    !Object.hasOwn(scales, scale) ||
    !Array.isArray(events?.rows)
  )
    return
  const parts = {}
  for (const row of events.rows.slice(0, 24)) {
    if (!Array.isArray(row)) continue
    const [i, pitch, , , , , , hit] = row
    if (!index(i, limit) || !index(pitch, 128) || hit) continue
    const fits = (p) => index(p, 128) && scales[scale].includes((p - tonic + 12) % 12)
    if (fits(pitch)) continue
    const neighbors = [pitch - 1, pitch + 1, pitch - 2, pitch + 2].filter(fits).slice(0, 2)
    if (neighbors.length) parts['note' + i] = neighbors
    if (Object.keys(parts).length === 8) break
  }
  return Object.keys(parts).length ? parts : null
}

const instructions = [
  'Propose sampler MIDI changes as JSON only: {"edits":[{"op":"set","lane":"events","index":0,"reverse":true}]}.',
  'Send 1-64 edits. Preserve the performance except as requested. Input note rows are [index,pitch,start,duration,velocity,slice,reverse,unpitched]. Lane names are events, bass, drums. Zero-based indices and slices. Time in beats. Stay within 30 seconds.',
  'Use set with only fields to change, add without index (give pitch 0-127, start, duration and velocity 0-1), remove with lane and index. Only events have slice, reverse and unpitched (true for percussion).',
  'Or {"op":"backing","style":"pulse"} to replace bass/drums (pulse,syncopated,sparse,none), {"op":"repeat","transpose":0} to extend all parts (semitones -24 to 24), {"op":"play","change":"reverse","target":"last"}.',
  'Changes: ' + changes.join(', ') + '. Targets: ' + targets.join(', ') + '.',
].join(' ')

export function phraseRequest(settings, prompt, context, local) {
  const pitches = local ? tuning(prompt, context.voiceSampler) : undefined
  if (pitches === null) throw Error('No out-of-key sung notes in the model excerpt. Try a timing change.')
  const allowed = pitches ?? vocabulary(prompt)
  const schema = {
    type: 'object',
    required: Object.keys(allowed),
    additionalProperties: false,
    properties: Object.fromEntries(
      Object.entries(allowed).map(([key, values]) => [
        key,
        { type: pitches ? 'integer' : 'string', enum: values },
      ]),
    ),
  }
  const system = pitches
    ? 'Retune the sung notes into the given key. For each named note choose a MIDI pitch preserving the melodic contour. Each input row begins with note number and MIDI pitch. Reply with JSON only.'
    : local
      ? 'Choose a musical edit for the sampler. Return only JSON. Backing adds bass and drums in pulse, syncopated or sparse style. Use none to remove them. Play twice repeats the pattern. Answer repeats it higher. A roll splits a note into two hits. Vary changes pitches within the key.'
      : instructions
  return {
    body: {
      model: local ? 'local' : settings.model,
      stream: false,
      temperature: 0.2,
      max_tokens: local ? 160 : 1600,
      messages: [
        { role: 'system', content: system },
        {
          role: 'user',
          content:
            'Sampler data: ' +
            JSON.stringify(context.voiceSampler) +
            '\nRequest: ' +
            prompt +
            (local ? ' /no_think' : ''),
        },
      ],
      response_format: local
        ? { type: 'json_schema', json_schema: { name: 'sampler', strict: true, schema } }
        : { type: 'json_object' },
    },
  }
}

function summary(phrase, opts) {
  const { mode, count, bpm, root, key, end } = opts
  const rounded = (n) => +n.toFixed(3)
  const data = {
    mode,
    count,
    bpm,
    root,
    key: keys[key.root] + ' ' + key.scale,
    tonic: key.root,
    scale: key.scale,
    maxBeats: end,
  }
  for (const lane of lanes) {
    const notes = phrase[lane]
    const length = lane === 'events' ? 24 : 8
    // Keep both ends of long takes inside the bundled model's context.
    const rows = []
    for (let i = 0; i < notes.length; i++) {
      if (i >= length / 2 && i < notes.length - length / 2) continue
      const n = notes[i]
      const row = [i, n.pitch, rounded(n.start), rounded(n.duration), rounded(n.velocity)]
      if (lane === 'events') row.push(n.slice, n.reverse, n.unpitched)
      rows.push(row)
    }
    data[lane] = { total: notes.length, rows }
  }
  return data
}

export async function refinePhrase(
  phrase,
  options,
  direction,
  service,
  signal = new AbortController().signal,
) {
  signal.throwIfAborted()
  const opts = settings(options)
  const input = copy(phrase, opts)
  check(
    typeof direction === 'string' && direction.trim() && direction.length <= 500,
    'Describe the change in 1 to 500 characters.',
  )
  check(typeof service?.ask === 'function', 'Connect a model in Settings to ask for sampler edits.')
  const request = {
    edit: false,
    tools: {},
    prompt: direction.trim(),
    context: { voiceSampler: summary(input, opts) },
  }
  const raw = await service.ask(request, signal)
  signal.throwIfAborted()
  let reply
  try {
    check(typeof raw === 'string' && raw.length <= 12000)
    reply = JSON.parse(
      raw
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, ''),
    )
    check(reply && typeof reply === 'object' && !Array.isArray(reply))
  } catch {
    throw Error('The model did not return a sampler edit. Try a shorter request.')
  }
  let edits
  if (Object.hasOwn(reply, 'edits')) {
    only(reply, ['edits'])
    edits = reply.edits
  } else if (Object.keys(reply).some((k) => k.startsWith('note'))) {
    const pitches = tuning(request.prompt, request.context.voiceSampler)
    check(pitches)
    only(reply, Object.keys(pitches))
    edits = Object.entries(pitches).map(([k, values]) => {
      check(values.includes(reply[k]))
      return { op: 'set', lane: 'events', index: Number(k.slice(4)), pitch: reply[k] }
    })
  } else edits = gestures(reply)
  const next = applyPhraseEdits(input, opts, edits)
  check(JSON.stringify(next) !== JSON.stringify(input), 'No change to preview. Try a more specific request.')
  return next
}
