// Names are display hints only. Neither identification nor opening this list
// grants trust. The native broker always resolves and approves the selected ID.
export const circuitModels = [
  ['JUNO-106', 'Ribbon', 'Poly synth', '#8fd9ef'],
  ['JUPITER-8', 'Solar', 'Poly synth', '#ff994a'],
  ['D-50', 'Vector', 'Digital synth', '#a9b7ff'],
  ['JV-1080', 'Atlas', 'Sound module', '#d1ee69'],
  ['JX-3P', 'Parade', 'Poly synth', '#fd796a'],
  ['PROMARS', 'Comet', 'Mono synth', '#f6be65'],
  ['SH-101', 'Sprint', 'Mono synth', '#66c6ff'],
  ['SH-2', 'Phase', 'Mono synth', '#ffe494'],
  ['SYSTEM-1', 'Quanta', 'Synth', '#82e3ad'],
  ['SYSTEM-8', 'Grid', 'Synth', '#9def74'],
  ['SYSTEM-100', 'Patch', 'Modular', '#78d3bc'],
  ['TB-303', 'Silver', 'Bass', '#b6cbe5'],
  ['TR-808', 'Orbit', 'Rhythm', '#ff8059'],
  ['TR-909', 'Pulse', 'Rhythm', '#ffb248'],
  ['SRX DANCE TRAX', 'Flash', 'Sound module', '#fd94c5'],
  ['SRX KEYBOARDS', 'Ivory', 'Keys', '#8fdbf3'],
  ['SRX ORCHESTRA', 'Arc', 'Ensemble', '#ffca81'],
  ['SRX WORLD', 'Terra', 'Sound module', '#b8da73'],
  ['Concerto', 'Hall', 'Sampler', '#c9a1f9'],
  ['SOUND Canvas VA', 'Mosaic', 'Sound module', '#f1d66a'],
].map(([source, title, family, accent], i) =>
  Object.freeze({
    source,
    title,
    family,
    accent,
    number: String(i + 1).padStart(2, '0'),
    id: source.toLowerCase().replace(/[^a-z0-9]/g, ''),
  }),
)

function key(name) {
  return String(name || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\.(vst3|dll)$/, '')
    .replace(/^(?:roland(?:[ _-]+cloud)?)[ _-]+/, '')
    .replace(
      /[\s(_\[-]+(?:vst[23](?:i)?(?:[ _-]+(?:x|win)?(?:32|64)(?:[ _-]?bit)?)?|(?:x|win)(?:32|64))[\])\s]*$/,
      '',
    )
    .replace(/[\s_.-]/g, '')
}
export function circuitModel(item, info) {
  if (!item || !['VST2', 'VST3'].includes(item.format) || (info && !info.instrument)) return null
  const identified = circuitModels.find((m) => m.id === key(info?.name))
  return identified || circuitModels.find((m) => m.id === key(item.name)) || null
}
export function circuitRack(items) {
  const index = new Map(circuitModels.map((m) => [m, []]))
  for (const [i, item] of items.entries()) {
    const model = circuitModel(item)
    if (model) index.get(model).push({ item, index: i })
  }
  return circuitModels.map((model) => ({
    model,
    choices: index.get(model).sort((a, b) => b.item.format.localeCompare(a.item.format)),
  }))
}

const sections = [
  ['Rhythm', /\b(kick|snare|tom|clap|hat|hh|cym|bd|sd|rim|perc|drum|cowbell|clave)\b/],
  ['Filter', /filter|cutoff|resonance|\b(vcf|lpf|hpf|bpf|res|cut)\b/],
  ['Envelope', /env|attack|decay|sustain|release|adsr/],
  ['Modulation', /lfo|modulat|vibrato|bend|glide|porta|wheel/],
  ['Oscillator', /osc|detune|wave|pitch|tune|octave|pulse|noise|sub |vco|dco/],
  ['Effects', /reverb|delay|echo|chorus|phaser|flanger|drive|dist|effect|mfx|\bfx\b/],
  ['Output', /gain|volume|pan|level|balance|width|output|vca/],
]
export function panelControls(info) {
  const seen = new Set()
  return info.parameters.slice(0, 8192).map((p) => {
    if (
      !Number.isInteger(p.id) ||
      p.id < 0 ||
      p.id > 0xffffffff ||
      seen.has(p.id) ||
      !Number.isFinite(p.value)
    )
      throw Error('Invalid plug-in parameter data.')
    seen.add(p.id)
    const name = String(p.name || 'Parameter ' + p.id)
    const group = sections.find(([, re]) => re.test(name.toLowerCase()))?.[0] || 'Other'
    return {
      id: p.id,
      name,
      group,
      initial: Math.max(0, Math.min(p.value, 1)),
      search: (name + ' ' + p.id + ' ' + group).toLowerCase(),
    }
  })
}

// Start on the first sounding note, even for clips late in the arrangement.
// The demo patterns are MIDI only. The selected plug-in renders all audio.
export function auditionPhrase(notes, bpm, rhythm = false) {
  if (!Number.isFinite(bpm) || bpm <= 0) throw Error('Invalid preview tempo.')
  if (notes.length) {
    notes = notes.filter((n) => (n.velocity ?? 0.8) > 0)
    if (!notes.length) throw Error('Choose a track with audible MIDI notes.')
  }
  const beats = Math.min(4, (4 * bpm) / 60)
  if (!notes.length) {
    const pitches = rhythm ? [36, 42, 38, 42, 36, 36, 38, 46] : [60, 67, 70, 67]
    notes = pitches.map((pitch, i) => ({
      pitch,
      velocity: i % 2 ? 0.56 : 0.75,
      start: (i * beats) / pitches.length,
      duration: ((rhythm ? 0.18 : 0.85) * beats) / pitches.length,
    }))
  }
  const first = notes.reduce((start, n) => Math.min(start, n.start), Infinity)
  const phrase = []
  for (const note of notes) {
    const start = note.start - first
    if (start < beats) phrase.push({ ...note, start, duration: Math.min(note.duration, beats - start) })
  }
  if (phrase.length > 8192) throw Error('Choose a less dense MIDI track to audition.')
  return { bpm, sampleRate: 44100, duration: (beats * 60) / bpm + 0.7, notes: phrase }
}

// The broker returns a 44-byte WAV header followed by signed stereo PCM16.
// Reject a silent result before CURE8 can stash it or mute its MIDI source.
export function checkCircuitAudio(bytes) {
  for (let i = 44; i < bytes.length; i++) if (bytes[i]) return
  throw Error('The instrument returned silence. Check the program, MIDI range and main output.')
}

// We can't read a new patch's per-control values without a separate native
// render. Leave those controls unset and send only explicit overrides.
export function circuitState(info, publish) {
  const controls = panelControls(info)
  const known = new Set(controls.map((p) => p.id))
  let changes = {},
    program
  function sync() {
    publish({ ...changes }, program)
  }
  return {
    controls,
    get program() {
      return program ?? -1
    },
    get count() {
      return Object.keys(changes).length
    },
    edited: (id) => Object.hasOwn(changes, id),
    value: (p) => changes[p.id] ?? (program === undefined ? p.initial : undefined),
    choose(n) {
      if (!Number.isInteger(n) || n < -1 || n >= info.presets.length) throw Error('Unavailable program.')
      program = n === -1 ? undefined : n
      changes = {}
      sync()
    },
    set(id, value) {
      if (!known.has(id) || !Number.isFinite(value) || value < 0 || value > 1)
        throw Error('Invalid parameter change.')
      changes[id] = value
      sync()
    },
    reset(id) {
      if (id === undefined) changes = {}
      else delete changes[id]
      sync()
    },
  }
}
