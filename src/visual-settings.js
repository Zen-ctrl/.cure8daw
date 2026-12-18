// All persisted, remote and generated looks use the same bounded data-only model.
export const scenes = {
  ribbons: 'Silk ribbons',
  orbit: 'Orbit',
  spectrum: 'Spectrum',
  world: '3D world flight',
}
export const palettes = {
  aurora: ['#6fffe0', '#5fa9ff', '#ac86ff', '#ff84b7', '#ffd684'],
  glacier: ['#d9ffff', '#65faff', '#329eff', '#5167f6', '#b4e0ff'],
  ember: ['#ffda77', '#ff945f', '#fa505a', '#f53688', '#ffbe8c'],
  orchid: ['#ac73ff', '#fd8be3', '#f5aaff', '#655dff', '#78e3ff'],
  grove: ['#fff6a1', '#89ffb1', '#13dfb9', '#58bfed', '#adf7dc'],
  silver: ['#ffffff', '#aebed3', '#728297', '#c3d1e6', '#e9eff7'],
}
export const patterns = { manual: 'Manual', tide: 'Breathe', spin: 'Orbit center', pulse: 'Beat pulse' }
export const numeric = {
  intensity: [0, 2],
  speed: [0, 2],
  glow: [0, 1],
  density: [0, 1],
  smoothing: [0, 1],
  sensitivity: [0.25, 3],
  x: [0, 1],
  y: [0, 1],
  seed: [1, 99999, true],
  focus: [-1, 11, true],
}
const choices = {
  scene: Object.keys(scenes),
  palette: Object.keys(palettes),
  layout: ['scene', 'both', 'fifths'],
  source: ['mix', 'track'],
  pattern: Object.keys(patterns),
  bars: [1, 2, 4, 8, 16],
}
const defaults = Object.freeze({
  scene: 'ribbons',
  layout: 'both',
  palette: 'aurora',
  source: 'mix',
  seed: 328,
  intensity: 1,
  speed: 1,
  glow: 0.66,
  density: 0.62,
  smoothing: 0.46,
  sensitivity: 1,
  motion: true,
  pattern: 'tide',
  bars: 4,
  x: 0.5,
  y: 0.5,
  focus: -1,
})
function valid(key, value) {
  if (Object.hasOwn(choices, key)) return choices[key].includes(value)
  if (Object.hasOwn(numeric, key)) {
    const [min, max, integer] = numeric[key]
    return Number.isFinite(value) && value >= min && value <= max && (!integer || Number.isInteger(value))
  }
  return key === 'motion' && typeof value === 'boolean'
}
export function readLook(data) {
  const out = { ...defaults }
  if (data && typeof data === 'object')
    for (const [key, value] of Object.entries(data)) if (valid(key, value)) out[key] = value
  return out
}
export function validateVisualCommand(cmd) {
  for (const [key, value] of Object.entries(cmd)) {
    if (key === 'action') continue
    if (['generate', 'reset', 'expanded', 'settings', 'hold'].includes(key) && typeof value === 'boolean')
      continue
    if (!valid(key, value)) throw Error('Invalid visuals option ' + key)
  }
  if (cmd.reset && cmd.generate) throw Error('Choose either reset or generate.')
  return cmd
}
export function visualSchema() {
  const props = {}
  for (const [key, values] of Object.entries(choices))
    props[key] = { type: key === 'bars' ? 'integer' : 'string', enum: values }
  for (const [key, [minimum, maximum, integer]] of Object.entries(numeric))
    props[key] = { type: integer ? 'integer' : 'number', minimum, maximum }
  for (const key of ['motion', 'generate', 'reset', 'expanded', 'settings', 'hold'])
    props[key] = { type: 'boolean' }
  return props
}
export function nextLook(previous, cmd, random = Math.random) {
  validateVisualCommand(cmd)
  const base = readLook(cmd.reset ? null : previous)
  if (cmd.generate) {
    const choose = (list) => list[Math.floor(random() * list.length)]
    const unit = (min, max) => Math.round((min + (max - min) * random()) * 100) / 100
    Object.assign(base, {
      palette: choose(Object.keys(palettes).filter((k) => k !== base.palette)),
      scene: base.scene === 'world' ? 'world' : choose(Object.keys(scenes)),
      seed: 1 + ((base.seed + Math.floor(random() * 99998)) % 99999),
      intensity: unit(0.7, 1.6),
      speed: unit(0.45, 1.45),
      glow: unit(0.32, 0.96),
      density: unit(0.32, 0.94),
      pattern: choose(['tide', 'spin', 'pulse']),
      bars: choose([2, 4, 8]),
      x: unit(0.34, 0.66),
      y: unit(0.32, 0.68),
    })
  }
  return readLook({ ...base, ...cmd })
}
// Transient changes are computed from musical time, never written into the saved settings.
export function animateLook(look, at) {
  if (!look.motion || look.pattern === 'manual') return look
  const phase = (at * Math.PI * 2) / (4 * look.bars)
  const bound = (n) => Math.min(1, Math.max(0, n))
  const wave = 0.5 - 0.5 * Math.cos(phase)
  if (look.pattern === 'spin')
    return { ...look, x: bound(look.x + 0.24 * Math.sin(phase)), y: bound(look.y + 0.19 * Math.cos(phase)) }
  if (look.pattern === 'pulse') {
    const beat = Math.exp(-6 * (at % 1))
    return {
      ...look,
      intensity: Math.min(2, look.intensity * (0.7 + 0.81 * beat)),
      glow: bound(look.glow * (0.67 + 0.65 * beat)),
      y: bound(look.y + 0.075 * wave),
    }
  }
  return {
    ...look,
    intensity: look.intensity * (0.71 + 0.29 * wave),
    glow: look.glow * (0.6 + 0.4 * wave),
    y: bound(look.y + 0.1 * Math.sin(phase)),
  }
}
export const visualHelp =
  'Open live visuals. layout? scene/both/fifths, scene? ribbons/orbit/spectrum/world (seeded 3D flight), palette? aurora/glacier/ember/orchid/grove/silver, source? mix/track, pattern? manual/tide/spin/pulse, bars? 1/2/4/8/16, intensity?/speed? 0..2, glow?/density?/smoothing?/x?/y? 0..1, sensitivity? .25..3, seed? integer 1..99999, focus? pitch class C=0..11 or -1 unpin, motion?/generate?/reset?/expanded?/settings?/hold? booleans.'
