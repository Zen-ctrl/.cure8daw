// A scene owns its random samples and meter peaks. No animation loop, AudioNode
// or timer lives here. The host supplies the clock and a snapshot of the sound.
const { sin, cos, PI, min, max, round, floor } = Math
const TAU = PI * 2
const unit = (x) => min(1, max(0, x))
const bg = '#050710'

function samples(seed) {
  let n = seed
  return Float32Array.from({ length: 8192 }, () => {
    let v = (n = (n + 0x6d2b79f5) | 0)
    v = Math.imul(v ^ (v >>> 15), 1 | v)
    v ^= v + Math.imul(v ^ (v >>> 7), 61 | v)
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296
  })
}

function colors(ctx, w, h, skin, tilt, reverse = false) {
  const g = ctx.createLinearGradient(0, h * (0.5 - tilt), w, h * (0.5 + tilt))
  for (let i = 0; i < 5; i++) g.addColorStop(i / 4, skin[reverse ? 4 - i : i])
  return g
}

// Soft light without per-path shadowBlur, canvas readbacks or filter passes.
function haze(ctx, x, y, radius, color, alpha) {
  if (radius < 1 || alpha <= 0) return
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius)
  g.addColorStop(0, color)
  g.addColorStop(0.47, color + '56')
  g.addColorStop(1, color + '00')
  ctx.globalAlpha = unit(alpha)
  ctx.fillStyle = g
  ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius)
}

function field(ctx, w, h, f, c, skin, r) {
  const size = min(w, h)
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = 1
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)
  ctx.globalCompositeOperation = 'lighter'
  const shade = 0.045 + c.glow * (0.09 + f.rms * 0.048)
  haze(ctx, w * (0.28 + f.dx * 0.11), h * 0.54, size * 0.82, skin[1], shade)
  haze(ctx, w * (0.73 + f.dx * 0.11), h * 0.44, size * 0.87, skin[3], shade * 0.79)
  const n = min(570, round(40 + w * h * (0.00019 + 0.0005 * c.density)))
  ctx.fillStyle = skin[1]
  ctx.globalAlpha = 0.25 + f.high * 0.08
  ctx.beginPath()
  for (let i = 0; i < n; i++) {
    const depth = r[i * 4 + 1],
      t = r[i * 4 + 2] * TAU
    const x = w * r[i * 4] + size * depth * (f.dx * 0.055 + 0.025 * sin(0.14 * f.time + t))
    const y = h * r[i * 4 + 3] + size * depth * (f.dy * 0.055 + 0.02 * cos(0.2 * f.time + t))
    const d = 0.34 + depth * depth * min(1.4, size / 420) * (0.95 + 0.44 * cos(0.67 * f.time + t))
    ctx.rect(x, y, d, d)
  }
  ctx.fill()
}

// A ruled surface. Compute the cross section only once per column, then trace
// all the filaments along it. The quadratic term makes the folds catch light.
function ribbons(ctx, w, h, f, c, skin, r, work) {
  const n = min(180, max(76, round(w / 7))),
    size = min(w, h)
  const shade = colors(ctx, w, h, skin, 0.34 * sin(f.time * 0.18 + r[7] * TAU))
  const layers = 3
  const drift = f.time * 0.48 + r[4] * TAU + f.dx * 1.24
  const energy = c.motion ? min(1, 0.45 * f.bass + 0.32 * f.rms + 0.28 * f.hit) : 0
  for (let k = layers - 1; k >= 0; k--) {
    const phase = drift * (k === 1 ? -0.83 : 1) + k * 2.15 + r[7 + k]
    const turns = (1.03 + 0.44 * r[13 + k] + 0.13 * k) * TAU
    const height = h * (0.21 + 0.088 * energy) * (1 - 0.15 * k)
    const ink = k === 1 ? colors(ctx, w, h, skin, -0.33, true) : shade
    const count = round((k === 0 ? 19 : 10) + c.density * (k === 0 ? 34 : 16))
    for (let i = 0; i <= n; i++) {
      const u = i / n,
        theta = u * turns,
        a = theta + phase
      const dist = u - 0.5 - f.dx,
        pointer = Math.exp(-dist * dist * 24)
      const audio = f.bins[floor(u * 95)] * f.warp
      const x = 4 * i
      work[x] =
        h * (0.5 + f.dy * 0.42 * pointer) +
        height *
          (0.72 * sin(a) +
            0.25 * sin(theta * 1.64 - phase * 0.74) +
            0.09 * sin(theta * 2.24 + f.time * 0.87 + k) +
            (audio * 0.04 + f.mid * 0.055) * sin(a * 3.2 + phase) +
            f.pulse * pointer * 0.32 * cos(25 * dist - f.pulse * TAU))
      work[x + 1] = height * (0.56 + 0.24 * f.mid) * sin(0.86 * theta - phase * 0.93 + r[k] * 4)
      work[x + 2] = height * 0.36 * cos(theta * 1.38 + phase - 0.3 * k)
      work[x + 3] = height * 0.14 * sin(theta * 0.4 + phase * 0.58)
    }
    const at = (i, q) => work[i] + q * (work[i + 1] + q * (work[i + 2] + q * work[i + 3]))
    const line = (q) => {
      ctx.beginPath()
      ctx.moveTo(0, at(0, q))
      for (let i = 1; i <= n; i++) ctx.lineTo((w * i) / n, at(i * 4, q))
      ctx.stroke()
    }
    ctx.strokeStyle = ink
    if (k === 0 && c.glow > 0)
      for (const scale of [0.8, 0.2]) {
        ctx.globalAlpha = (0.035 * c.glow) / Math.sqrt(scale)
        ctx.lineWidth = size * 0.085 * scale
        line(0.94)
        ctx.lineWidth = size * 0.05 * scale
        line(-0.94)
      }
    const thin = min(1.13, max(0.69, size / 550))
    for (let j = 0; j < count; j++) {
      const q = (2 * j) / (count - 1) - 1
      const edge = j === 0 || j === count - 1
      ctx.lineWidth = thin * (edge ? 1.42 : 0.86)
      const light = 0.66 + 0.34 * sin(q * 5 - f.time * 0.78 + k)
      ctx.globalAlpha = unit(
        (k === 0 ? 1 : 0.65) *
          (1.05 + 0.29 * f.high + 0.31 * f.hit) *
          (edge ? 0.8 : (0.09 + 0.29 * light) * (1.17 - 0.32 * c.density)),
      )
      line(q)
    }
    // Sparks advect along the same paths, including when the pointer bends them.
    ctx.fillStyle = ink
    ctx.globalAlpha = k === 0 ? 0.78 : 0.48
    ctx.beginPath()
    for (let j = 0; j < 40 + 150 * c.density; j++) {
      const z = 4 * j + k * 819
      const u = (r[z] + f.time * (0.018 + 0.056 * r[z + 1])) % 1
      const q = r[z + 2] * 2.5 - 1.25
      const d = 0.53 + r[z + 3] ** 3 * (1.05 + f.high * 0.8)
      const column = floor(u * n)
      const y = at(column * 4, q) + (at((column + 1) * 4, q) - at(column * 4, q)) * (u * n - column)
      ctx.rect(u * w, y, d, d)
    }
    ctx.fill()
    if (!k) {
      for (let j = 0; j < 3; j++) {
        const u = 0.5 + 0.385 * sin(drift * 0.46 + (j * TAU) / 3)
        const y = at(round(u * n) * 4, 0.84 * cos(j * 3.2 + drift * 0.51))
        haze(ctx, u * w, y, size * 0.23, skin[round(u * 4)], c.glow * (0.17 + 0.16 * f.bass))
      }
    }
  }
}

// Project braided helical paths through a tilted torus. Perspective and point
// size both depend on camera-space Z. Distort the tube with a periodic spectrum
// so the last point of every strand joins its first without a seam.
function orbit(ctx, w, h, f, c, skin, r, work) {
  const size = min(w, h),
    cx = w * 0.5 + f.dx * size * 0.105,
    cy = h * 0.5 + f.dy * size * 0.105
  const radius =
    size * (0.382 + (c.motion ? 0.039 * unit(f.bass) + 0.021 * unit(f.hit) + 0.017 * f.pulse : 0))
  const turn = f.time * 0.21 + r[3] * TAU
  const tilt = 0.59 + 0.33 * sin(f.time * 0.31 + r[4] * TAU) + f.dy * 1.24
  const roll = 0.49 * sin(f.time * 0.17 + r[0] * TAU) + f.dx * 1.48
  const tx = cos(tilt),
    ty = sin(tilt),
    rx = cos(roll),
    ry = sin(roll)
  const loops = 2 + floor(r[1] * 4)
  const n = min(204, max(100, round(size * 0.34)))
  const count = round(11 + 32 * c.density)
  const ink = ctx.createLinearGradient(cx - radius, cy - radius * 0.5, cx + radius, cy + radius * 0.5)
  for (let i = 0; i < 5; i++) ink.addColorStop(i / 4, skin[i])
  ctx.strokeStyle = ink
  for (let i = 0; i <= n; i++) {
    const u = (TAU * i) / n,
      theta = u + turn
    const a = u * loops + f.time * 0.55 + f.dx * 2
    const v = (0.5 - 0.5 * cos(u)) * 95
    const k = i * 6
    work[k] = cos(theta)
    work[k + 1] = sin(theta)
    work[k + 2] = 0.73 + 0.07 * sin(a * 2 - f.time * 0.7)
    work[k + 3] = 0.17 * sin(3 * u + f.time * 0.31) + 0.105 * sin(2 * u - f.time * 0.39)
    const j = floor(v)
    const level = (1 - v + j) * f.bins[j] + (v - j) * f.bins[min(95, j + 1)]
    const tube = 0.205 + 0.085 * cos(a + turn) + 0.044 * unit(f.mid) + 0.043 * unit(f.warp * level)
    work[k + 4] = cos(a) * tube
    work[k + 5] = sin(a) * tube
  }
  for (let j = 0; j < count; j++) {
    const phase = (TAU * j) / count
    const a = cos(phase),
      b = sin(phase)
    const halo = j % 6 === 0
    ctx.globalAlpha = halo ? 0.46 : 0.137
    ctx.lineWidth = halo ? 1 : 0.68
    const spread = halo ? 1.14 : 1
    ctx.beginPath()
    for (let i = 0; i <= n; i++) {
      const k = i * 6
      const ring = work[k + 2] + spread * (a * work[k + 4] - b * work[k + 5])
      const x = ring * work[k],
        y = ring * work[k + 1]
      const z = work[k + 3] + spread * (a * work[k + 5] + b * work[k + 4])
      const py = y * tx - z * ty
      const zoom = radius / (1 - 0.23 * (y * ty + z * tx))
      const u = cx + zoom * (x * rx - py * ry),
        v = cy + zoom * (x * ry + py * rx)
      work[1300 + i * 3] = u
      work[1301 + i * 3] = v
      work[1302 + i * 3] = zoom / radius
      ctx.lineTo(u, v)
    }
    if (halo || j % 2 === 0) ctx.stroke()
    ctx.fillStyle = ink
    ctx.globalAlpha = unit(0.67 + 0.17 * f.high + 0.18 * f.hit)
    ctx.beginPath()
    for (let i = 0; i < n; i++) {
      const k = 1300 + i * 3
      const rand = (i + j * n) & 8191
      const dust = r[rand]
      const stray = dust ** 8 * size * (0.072 + 0.035 * f.pulse)
      const d =
        (0.57 + 1.42 * r[(rand + 97) & 8191] ** 4) * work[k + 2] ** 3 * min(1.55, max(0.88, size / 435))
      const x = work[k] + (r[(rand + 556) & 8191] - 0.5) * stray
      const y = work[k + 1] + (r[(rand + 144) & 8191] - 0.5) * stray
      ctx.rect(x, y, d, d)
    }
    ctx.fill()
    if (halo) {
      const p = 1300 + round(n * (0.5 + 0.47 * sin(f.time * 0.32 + j))) * 3
      const x = work[p],
        y = work[p + 1]
      const color = skin[round(unit(((x - cx) / radius) * 0.5 + 0.5) * 4)]
      haze(ctx, x, y, radius * 0.28, color, c.glow * (0.23 + 0.13 * f.rms))
      haze(ctx, x, y, radius * 0.055, color, c.glow * (0.45 + 0.18 * f.hit))
    }
  }
}

function spectrum(ctx, w, h, f, c, skin, r, peaks) {
  const n = min(96, max(12, floor(w / 4)), round(32 + 64 * c.density))
  const pitch = (w * 0.91) / n,
    bw = pitch * (0.63 + 0.12 * r[1])
  const center = h * (0.5 + f.dy * 0.17)
  const tone = colors(ctx, w, h, skin, (r[0] - 0.5) * 0.52)
  const length = h * (0.39 + 0.06 * f.dy)
  ctx.fillStyle = skin[1]
  ctx.globalAlpha = 0.085
  for (let i = 1; i < 16; i++) ctx.fillRect(w * (0.045 + (0.91 * i) / 16), center - length, 1, length * 2)
  for (let i = -4; i <= 4; i++) ctx.fillRect(0.045 * w, center + (length * i) / 4, w * 0.91, 1)
  const bars = new Path2D(),
    caps = new Path2D()
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n,
      x = w * (0.045 + u * 0.91)
    let level = 0
    for (let j = floor((i * 96) / n); j < floor(((i + 1) * 96) / n); j++) level = max(level, f.bins[j])
    const d = u - 0.5 - f.dx
    const focus = Math.exp(-d * d * 42)
    const idle =
      0.08 +
      0.37 * (0.5 + 0.5 * sin(10 * u + f.time * 0.47 + r[2] * 6)) * (0.56 + 0.36 * cos(31 * u - f.time)) +
      r[i] * 0.067
    const amp = f.playing
      ? unit(level ** 0.78 * f.drive * (0.83 + 0.19 * focus) + f.pulse * focus * 0.23)
      : idle
    const height = max(1, length * amp)
    // The decorative stopped-state silhouette must not bleed into audio peaks.
    peaks[i] = !f.playing ? 0 : !c.motion ? amp : max(amp, peaks[i] - max(0, f.dt) * 0.41)
    const p = length * (f.playing ? peaks[i] : amp) + 3
    bars.rect(x - bw * 0.5, center - height, bw, height * 2)
    caps.rect(x - bw * 0.5, center - p - 1, bw, 1.55)
    caps.rect(x - bw * 0.5, center + p - 1, bw, 1.55)
    if (i % 10 === 2) haze(ctx, x, center, length * 0.66, skin[round(u * 4)], amp * c.glow * 0.27)
  }
  ctx.fillStyle = tone
  ctx.globalAlpha = f.playing ? 0.66 : 0.39
  ctx.fill(bars)
  ctx.globalAlpha = 0.95
  ctx.fill(caps)
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = bg
  ctx.globalAlpha = 0.68
  for (let i = 0; i < length; i += max(4, length / 30)) {
    ctx.fillRect(0, center + i, w, 1)
    ctx.fillRect(0, center - i, w, 1)
  }
  ctx.globalCompositeOperation = 'lighter'
  ctx.beginPath()
  for (let i = 0; i < 256; i++) {
    const u = i / 255
    const v = f.playing ? f.wave[i] * f.drive : 0.11 * sin(u * 42 + f.time) * cos(u * PI * 5)
    ctx.lineTo(w * (0.033 + 0.934 * u), center - length * 0.56 * v)
  }
  ctx.strokeStyle = tone
  ctx.globalAlpha = c.glow * 0.25
  ctx.lineWidth = 6
  ctx.stroke()
  ctx.globalAlpha = 0.91
  ctx.strokeStyle = '#effaff'
  ctx.lineWidth = 1.2
  ctx.stroke()
}

import { createWorld } from './world-scene.js'
export function createScene() {
  const work = new Float32Array(2048),
    peaks = new Float32Array(96)
  let seed, r, previous, source, detail
  let world
  function dispose() {
    world?.dispose?.()
    world = null
  }
  const paint = (ctx, w, h, frame, config, skin) => {
    if (!(w > 0 && h > 0)) return
    if (!r || seed !== config.seed) {
      seed = config.seed
      r = samples(seed)
    }
    if (previous !== config.scene || source !== config.source || detail !== config.density) peaks.fill(0)
    previous = config.scene
    source = config.source
    detail = config.density
    const drive = config.intensity
    // Reduced motion keeps the sound's luminance and the measured spectrum,
    // but suppresses time-based travel, ripples and geometric deformation.
    const warp = config.motion ? drive : 0
    const f = {
      ...frame,
      time: config.motion ? frame.time : 0,
      dx: frame.x - 0.5,
      dy: frame.y - 0.5,
      pulse: config.motion ? frame.pulse || 0 : 0,
      drive,
      warp,
      rms: frame.rms * drive,
      bass: frame.bass * drive,
      mid: frame.mid * warp,
      high: frame.high * warp,
      hit: frame.hit * warp,
    }
    ctx.save()
    try {
      if (config.scene === 'world') {
        world ??= createWorld()
        world(ctx, w, h, f, config, skin, r)
        return
      }
      if (world) dispose()
      field(ctx, w, h, f, config, skin, r)
      if (config.scene === 'orbit') orbit(ctx, w, h, f, config, skin, r, work)
      else if (config.scene === 'spectrum') spectrum(ctx, w, h, f, config, skin, r, peaks)
      else ribbons(ctx, w, h, f, config, skin, r, work)
      if (f.pulse > 0) {
        const x = frame.x * w,
          y = frame.y * h,
          size = min(w, h)
        haze(ctx, x, y, size * 0.31, skin[1], frame.pulse * config.glow * 0.46)
        if (config.motion) {
          ctx.strokeStyle = skin[0]
          ctx.lineWidth = 1
          ctx.globalAlpha = frame.pulse * 0.62
          ctx.beginPath()
          ctx.arc(x, y, size * (0.02 + 0.22 * (1 - frame.pulse)), 0, TAU)
          ctx.stroke()
        }
      }
    } finally {
      ctx.restore()
    }
  }
  paint.dispose = dispose
  return paint
}
