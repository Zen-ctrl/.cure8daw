import { scales, spell } from './music.js'

// One step clockwise advances by seven semitones. Only the display is in
// fifths order. Chroma, pointer results and pinned notes use C = 0 ... B = 11.
const tau = Math.PI * 2
const sector = tau / 12
const labels = ['C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'D♭', 'A♭', 'E♭', 'B♭', 'F']
const modes = new Map(Object.keys(scales).map((name) => [name.toLowerCase(), name]))

// Preserve the natural landmarks and match the score's choice of flats or
// sharps at the five enharmonic positions, including for minor keys.
export function auraName(frame, pitch) {
  const base = labels[(pitch * 7) % 12]
  if (!base || base.length === 1 || !frame.key) return base
  const scale = modes.get(frame.key.slice(frame.key.indexOf(' ') + 1).toLowerCase())
  return scale ? spell({ root: frame.root, scale }, pitch) : base
}
const spokes = Array.from({ length: 96 }, (_, i) => {
  const a = (i * tau) / 96
  return { x: Math.sin(a), y: -Math.cos(a), a }
})
const notes = labels.map((_, i) => ({
  ...spokes[i * 8],
  pitch: (i * 7) % 12,
}))

// Interpolate the same palette as the scene. Each note keeps its color when
// the chord changes, so the ear and eye can follow a repeated pitch together.
let lastSkin, colors
function tints(skin) {
  const id = skin.join('')
  if (lastSkin !== id) {
    lastSkin = id
    const rgb = skin.map((hex) => parseInt(hex.slice(1), 16))
    colors = notes.map((_, i) => {
      const p = (i * rgb.length) / 12
      const j = Math.floor(p)
      const a = rgb[j],
        b = rgb[(j + 1) % rgb.length]
      const blend = (shift) => {
        const start = (a >> shift) & 255
        return Math.round(start + (((b >> shift) & 255) - start) * (p - j))
      }
      return 'rgb(' + blend(16) + ',' + blend(8) + ',' + blend(0) + ')'
    })
  }
  return colors
}

function disk(g, x, y, radius, color, alpha = 1) {
  g.fillStyle = color
  g.globalAlpha = alpha
  g.beginPath()
  g.arc(x, y, radius, 0, tau)
  g.fill()
}

function ring(g, x, y, radius, color, alpha, width = 1, from = 0, to = tau) {
  g.strokeStyle = color
  g.globalAlpha = alpha
  g.lineWidth = width
  g.beginPath()
  g.arc(x, y, radius, from, to)
  g.stroke()
}

// Soft falloff without a full-canvas blur or a separate frame buffer.
function light(g, x, y, radius, color, alpha) {
  if (alpha < 0.01) return
  const fill = g.createRadialGradient(x, y, 0, x, y, radius)
  fill.addColorStop(0, color)
  fill.addColorStop(1, 'transparent')
  disk(g, x, y, radius, fill, alpha)
}

function caption(g, radius, frame) {
  const key = frame.key || 'C major'
  const space = key.indexOf(' ')
  const title = frame.chord || (space > 0 ? key.slice(0, space) : key)
  const subtitle = frame.chord ? key : space > 0 ? key.slice(space + 1) : 'Key'
  const big = radius >= 155
  function line(text, y, size, weight, width, ink) {
    g.font = weight + ' ' + size + 'px Geist, "Segoe UI", sans-serif'
    g.fillStyle = ink
    g.fillText(text, 0, y, width)
  }
  g.globalAlpha = 1
  if (big) {
    line(
      frame.chord ? 'CHORD' : 'KEY',
      -radius * 0.19,
      Math.max(9, radius * 0.055),
      550,
      radius * 0.52,
      '#96a5b8',
    )
  }
  line(title, big ? -radius * 0.008 : -radius * 0.059, radius * 0.224, 580, radius * 0.643, '#f6fbff')
  line(subtitle, radius * (big ? 0.176 : 0.13), Math.max(10, radius * 0.079), 480, radius * 0.58, '#b9c7dc')
}

/** Draw into an already scaled, cleared context. The hit test uses the same
 * CSS coordinates as the supplied dimensions, independent of pixel ratio. */
export function drawAura(g, w, h, frame, config, skin) {
  const r = Math.min(w, h) * 0.5
  if (!(r > 0)) return () => null
  const orbit = r * 0.765
  const button = Math.min(r * 0.16, Math.max(14.5, r * 0.12))
  const target = Math.min(r * 0.196, button + 10)
  const palette = tints(skin)
  const root = ((frame.root ?? 0) * 7) % 12
  const focus = frame.focus ?? config.focus
  const motion = config.motion !== false
  const t = motion ? frame.time || 0 : 0
  const amount = config.intensity ?? 1
  const glow = config.glow ?? 0.66
  const strength = (v) => Math.min(1, Math.max(0, v * amount))
  const bass = motion ? strength(frame.bass) : 0
  const attack = motion ? strength(frame.hit) : 0
  const energy = motion ? strength(frame.rms) : 0
  const line = Math.max(1, r / 260)
  const active = notes.map(({ pitch }) => strength(frame.chroma[pitch]))

  g.save()
  g.translate(w / 2, h / 2)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.lineCap = 'round'
  const rainbow = g.createConicGradient(-Math.PI / 2, 0, 0)
  palette.forEach((color, i) => rainbow.addColorStop(i / 12, color))
  rainbow.addColorStop(1, palette[0])

  // Three scales of response. The outer arcs follow individual notes, the
  // inner crown follows the spectrum and the contours breathe with the bass.
  disk(g, 0, 0, r * 0.958, '#070c17', 0.85)
  light(g, 0, 0, r, palette[root], glow * (0.12 + energy * 0.14))
  ring(g, 0, 0, r * 0.953, rainbow, 0.18)
  ring(g, 0, 0, orbit, rainbow, 0.26)
  ring(g, 0, 0, r * 0.572, rainbow, 0.14)

  for (let i = 0; i < 12; i++) {
    const { x, y, a, pitch } = notes[i]
    const level = active[i]
    const color = palette[i]
    const angle = a - Math.PI / 2
    const center = pitch === frame.root
    const pin = pitch === focus
    const hover = pitch === frame.hover
    const width = sector * (0.15 + (motion ? 0.29 * level : 0))
    const shine = glow * (0.08 + level * (0.67 + 0.16 * attack) + (pin || hover ? 0.2 : 0))
    const lightCenter = orbit - r * 0.09 * level
    light(g, x * lightCenter, y * lightCenter, r * (0.215 + 0.11 * level), color, Math.min(1, shine))
    ring(
      g,
      0,
      0,
      r * 0.953,
      color,
      0.24 + 0.76 * level,
      line * (1 + 1.9 * level),
      angle - width,
      angle + width,
    )
    g.beginPath()
    g.moveTo(x * orbit, y * orbit)
    g.lineTo(x * r * 0.37, y * r * 0.37)
    g.strokeStyle = color
    g.globalAlpha = 0.11 + level * 0.72
    g.lineWidth = line * (1 + level)
    g.stroke()
    if (center) disk(g, x * r * 0.955, y * r * 0.955, Math.max(2.3, r * 0.013), '#effcff')
    if (motion && level > 0.07) {
      const phase = (t * 0.52 + i * 0.37) % 1
      const position = r * (0.395 + phase * 0.205)
      disk(g, x * position, y * position, line * 1.65, '#ffffff', level * Math.sin(phase * Math.PI))
    }
  }

  g.beginPath()
  for (let i = 0; i < spokes.length; i++) {
    const { x, y } = spokes[i]
    const v = motion ? strength(frame.bins[i]) : 0
    const inner = r * 0.392
    const outer = r * (0.402 + (i % 4 === 0 ? 0.018 : 0) + v * 0.109)
    g.moveTo(x * inner, y * inner)
    g.lineTo(x * outer, y * outer)
  }
  g.strokeStyle = rainbow
  g.globalAlpha = 0.45 + energy * 0.43
  g.lineWidth = Math.max(1, r * 0.008)
  g.stroke()

  for (let layer = 0; layer < 3; layer++) {
    g.beginPath()
    for (let i = 0; i < spokes.length; i++) {
      const { a, x, y } = spokes[i]
      const note = Math.floor(i / 8)
      const level = active[note] + (active[(note + 1) % 12] - active[note]) * ((i % 8) / 8)
      const wave = Math.sin(a * 4 - t * 1.4 + layer * 0.76) + Math.cos(a * 3 + t + layer * 1.2)
      const distance =
        r *
        (0.482 +
          layer * 0.016 +
          bass * 0.028 +
          wave * (0.011 + 0.009 * energy) +
          (motion ? level * 0.049 : 0))
      g.lineTo(x * distance, y * distance)
    }
    g.closePath()
    if (layer === 1) {
      g.lineWidth = line * 5
      g.globalAlpha = glow * 0.13
      g.stroke()
    }
    g.lineWidth = line
    g.globalAlpha = layer === 1 ? 0.82 : 0.36
    g.stroke()
  }

  // Stable targets make it possible to point at a note even during a hit.
  for (let i = 0; i < 12; i++) {
    const note = notes[i]
    const x = note.x * orbit,
      y = note.y * orbit
    const pin = note.pitch === focus
    const hover = note.pitch === frame.hover
    const level = active[i],
      color = palette[i]
    const rad = button * (1 + (motion ? level * 0.07 + (hover ? 0.045 : 0) : 0))
    // The indication of a sounding note must survive a rhythm preset or
    // intensity knob crossing zero. Keep it independent of the effects.
    const bright = frame.chroma[note.pitch] >= 0.26
    if (pin || hover || level > 0.1) {
      ring(
        g,
        x,
        y,
        rad + r * 0.026,
        pin ? '#ffffff' : color,
        pin ? 1 : hover ? 0.9 : 0.53 * level,
        pin ? line * 1.65 : line,
      )
    }
    disk(g, x, y, rad, '#0d1321')
    disk(g, x, y, rad, color, 0.07 + 0.16 * level + (pin || hover ? 0.13 : 0))
    if (bright) {
      disk(g, x, y, rad, color, 0.68 + 0.32 * level)
      disk(g, x, y, rad, '#ffffff', 0.25)
    }
    ring(g, x, y, rad, color, note.pitch === frame.root ? 1 : 0.37 + 0.63 * level, line)
    g.globalAlpha = 1
    g.fillStyle = bright ? '#07101e' : '#e3edf7'
    g.font = (bright ? 680 : 550) + ' ' + Math.max(10, button * 0.84) + 'px Geist, "Segoe UI", sans-serif'
    g.fillText(auraName(frame, note.pitch), x, y, button * 1.65)
  }

  disk(g, 0, 0, r * 0.36, '#090e1a')
  ring(g, 0, 0, r * 0.36, rainbow, 0.48 + energy * 0.3, line)
  caption(g, r, frame)
  g.restore()
  return (x, y) => {
    for (const note of notes) {
      const dx = x - w / 2 - note.x * orbit
      const dy = y - h / 2 - note.y * orbit
      if (dx * dx + dy * dy <= target * target) return note.pitch
    }
    return null
  }
}
