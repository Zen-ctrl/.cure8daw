// A looping alpine valley. Heights, lighting and sky are built on demand, then
// a front-to-back heightfield scan projects the world and its reflection. This
// renderer needs no GPU, textures, network, scene clock or additional RAF.
const { sin, cos, min, max, abs, floor, round, sqrt, PI } = Math
const TAU = PI * 2
const sat = (x) => min(1, max(0, x))
const mix = (a, b, t) => a + (b - a) * t
const smooth = (x) => x * x * (3 - 2 * x)
const color = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const blend = (a, b, t) => a.map((v, i) => mix(v, b[i], t))
const tint = (a, t) => a.map((v) => v * t)
const css = (a) => 'rgb(' + a.map(round).join(',') + ')'
// Little-endian RGBA on Windows. The alpha byte carries temporary occlusion
// flags during projection and is restored to 255 before presenting the image.
const byte = (x) => max(0, min(255, x))
const rgb = (r, g, b) => 0xff000000 | (byte(b) << 16) | (byte(g) << 8) | byte(r)

// A 512-unit periodic surface. Every noise octave joins exactly across the
// near/far seam, so neither the terrain nor the camera needs a reset.
function valley(r) {
  const elevation = new Float32Array(512 * 512)
  const light = new Uint8Array(elevation.length)
  const river = (z) => 11 * cos((z * TAU) / 256 + r[0] * TAU) + 4 * sin((z * TAU) / 128 + r[1] * TAU)
  const noise = new Float32Array(elevation.length)
  for (let size = 64; size; size >>= 1) {
    const mask = 512 / size - 1
    const weight = (size / 64) ** 0.78
    for (let z = 0, i = 0; z < 512; z++) {
      const row = floor(z / size)
      const j = row * 347 + size * 1061
      const k = ((row + 1) & mask) * 347 + size * 1061
      const v = smooth((z % size) / size)
      for (let x = 0; x < 512; x += size) {
        const cell = x / size
        const a = cell * 83,
          b = ((cell + 1) & mask) * 83
        const left = mix(r[(j + a) & 8191], r[(k + a) & 8191], v)
        const right = mix(r[(j + b) & 8191], r[(k + b) & 8191], v)
        for (let q = 0; q < size; q++) {
          noise[i++] += (0.5 - abs(2 * mix(left, right, smooth(q / size)) - 1)) * weight
        }
      }
    }
  }
  for (let z = 0, i = 0; z < 512; z++) {
    const middle = river(z),
      width = 12 + 4 * sin((z * TAU) / 128 + r[2] * TAU)
    for (let x = -256; x < 256; x++, i++) {
      const d = abs(x - middle) - width + noise[i] * 5
      elevation[i] = min(d, 103) * max(0.06, 0.31 + 0.32 * noise[i])
    }
  }
  for (let i = 0; i < light.length; i++) {
    const sx = (elevation[(i + 1) & 262143] - elevation[(i - 1) & 262143]) * 0.5
    const sz = (elevation[(i + 512) & 262143] - elevation[(i - 512) & 262143]) * 0.5
    const sun = (0.43 + ((i & 511) < 256 ? -0.5 : 0.5) * sx - 0.82 * sz) / sqrt(1 + sx * sx + sz * sz)
    const snow = sat((elevation[i] - 19) / 22)
    light[i] = round(127 * sat(0.04 + 0.67 * max(0, sun) + 0.33 * snow + 0.07 * noise[i]))
  }
  return { river, elevation, light }
}

function atmosphere(skin) {
  const [ice, sea, sky, blush, sun] = skin.map(color)
  const dawn = blend(blush, sun, 0.52)
  const air = blend(sky, dawn, 0.35)
  const rock = new Uint32Array(128 * 128)
  for (let depth = 0; depth < 128; depth++) {
    const haze = 1 - Math.exp(-depth * 0.023)
    const fog = blend(tint(blend(sea, sky, 0.72), 0.57), dawn, depth / 128)
    for (let i = 0; i < 128; i++) {
      const l = i / 127
      const shadow = blend([4, 6, 18], tint(blend(sea, sky, 0.65), 0.41), l)
      const lit = blend(shadow, blend(blush, [255, 253, 231], l * 0.7), l ** 3.7)
      rock[(depth << 7) + i] = rgb(...blend(lit, fog, haze))
    }
  }
  return { ice, sea, sky, blush, sun, dawn, air, rock }
}

function halo(g, x, y, radius, col, strength) {
  const fill = g.createRadialGradient(x, y, 0, x, y, radius)
  fill.addColorStop(0, col)
  fill.addColorStop(0.4, col + '66')
  fill.addColorStop(1, col + '00')
  g.globalAlpha = sat(strength)
  g.fillStyle = fill
  g.fillRect(x - radius, y - radius, radius * 2, radius * 2)
}

// Thin rings pass behind the dark hemisphere and in front of the lit edge.
function planet(g, x, y, radius, skin, p, r) {
  g.save()
  g.translate(x, y)
  g.rotate(-0.22 - r[7] * 0.23)
  g.scale(radius, radius)
  g.globalCompositeOperation = 'lighter'
  halo(g, 0, 0, 2.1, skin[2], 0.38)
  halo(g, 0.75, 0.39, 1.64, skin[3], 0.49)
  function rings(start) {
    g.strokeStyle = '#fff3e9'
    for (let i = 0; i < 52; i++) {
      const a = 1.18 + i * 0.014
      if (i === 31 || i === 32 || (i > 10 && i < 17)) continue
      g.beginPath()
      g.ellipse(0, 0, a, a * 0.184, 0, start, start + PI)
      g.globalAlpha = i === 29 ? 0.42 : r[i + 170] * 0.15
      g.lineWidth = i === 29 ? 0.014 : 0.006
      g.stroke()
    }
  }
  rings(PI)
  g.globalCompositeOperation = 'source-over'
  g.save()
  g.beginPath()
  g.arc(0, 0, 1, 0, TAU)
  g.clip()
  const body = g.createRadialGradient(-0.39, -0.32, 0, -0.39, -0.32, 1.5)
  body.addColorStop(0, css(tint(p.sky, 0.18)))
  body.addColorStop(0.57, css(tint(p.sky, 0.41)))
  body.addColorStop(0.81, css(blend(p.sky, p.blush, 0.38)))
  body.addColorStop(0.97, css(blend(p.dawn, [255, 255, 255], 0.6)))
  body.addColorStop(1, '#fffef4')
  g.globalAlpha = 1
  g.fillStyle = body
  g.fillRect(-1, -1, 2, 2)
  g.strokeStyle = '#fceefc'
  for (let i = 0; i < 116; i++) {
    const y0 = r[i + 211] * 2 - 1
    g.beginPath()
    g.moveTo(-1, y0)
    g.quadraticCurveTo(0, y0 + 0.4, 1, y0)
    g.globalAlpha = 0.012 + r[i + 330] * 0.046
    g.lineWidth = 0.003 + r[i + 460] ** 4 * 0.046
    g.stroke()
  }
  g.restore()
  g.beginPath()
  g.arc(0, 0, 1, 0, TAU)
  g.strokeStyle = '#fff2eb'
  g.globalAlpha = 0.52
  g.lineWidth = 0.009
  g.stroke()
  g.globalCompositeOperation = 'lighter'
  rings(0)
  g.restore()
}

function skyMap(w, h, skin, p, r) {
  const width = w + 2 * round(h * 0.4),
    height = round(h * 0.7)
  const sky = new OffscreenCanvas(width, height)
  const g = sky.getContext('2d', { willReadFrequently: true })
  const gradient = g.createLinearGradient(0, height - 0.6 * h, 0, height)
  gradient.addColorStop(0, '#030615')
  gradient.addColorStop(0.36, css(tint(blend(p.sky, p.sea, 0.4), 0.29)))
  gradient.addColorStop(0.71, css(tint(p.air, 0.82)))
  gradient.addColorStop(0.92, css(p.dawn))
  gradient.addColorStop(1, css(blend(p.sun, [255, 250, 228], 0.8)))
  g.fillStyle = gradient
  g.fillRect(0, 0, width, height)
  g.globalCompositeOperation = 'lighter'
  halo(g, width * 0.32, height - 0.14 * h, h * 0.5, skin[1], 0.23)
  halo(g, width * 0.66, height, h * 0.56, skin[3], 0.24)
  g.fillStyle = '#ecf6ff'
  for (let i = 600; i < 7100; i += 4) {
    const x = r[i] * width,
      y = r[i + 1] * height
    const radius = 0.25 + r[i + 2] ** 8 * 1.2
    g.globalAlpha = r[i + 3] * (1 - (y / height) ** 3)
    g.fillRect(x, y, radius, radius)
    if (radius > 1.37) {
      g.fillRect(x + 0.4, y - 2.6, 0.4, 6.6)
      g.fillRect(x - 2, y + 0.5, 5.4, 0.4)
    }
  }
  const moon = width / 2 + (r[5] - 0.5) * 0.42 * h
  planet(g, moon, height - 0.265 * h, (0.131 + r[6] * 0.038) * h, skin, p, r)
  g.globalCompositeOperation = 'source-over'
  // Far serrated ridges conceal the finite projection range.
  for (let layer = 0; layer < 3; layer++) {
    g.beginPath()
    g.moveTo(0, height)
    for (let x = 0; x <= width; x++) {
      let ridge = 0
      for (let step = 80; step > 1; step >>= 1) {
        const q = x / step,
          j = floor(q) + layer * 557 + step * 7
        ridge += step * mix(r[j], r[j + 1], q % 1)
      }
      g.lineTo(x, height - h * (0.009 + ridge * 0.00079) * (1.1 - layer * 0.23))
    }
    g.lineTo(width, height)
    g.globalAlpha = 0.8 + layer * 0.09
    g.fillStyle = css(blend(p.air, p.dawn, 0.38 - layer * 0.16))
    g.fill()
  }
  const pixels = new Uint32Array(g.getImageData(0, 0, width, height).data.buffer)
  return { pixels, width, height, moon }
}

// Draw the aurora into the sky before projecting the terrain. A slow swell
// carries the filaments while the current spectrum controls their radiance.
function aurora(stage, p, horizon, moon, t, c, f, r) {
  const { w, h, raw } = stage
  const strength = c.glow * (0.36 + 0.3 * f.mid + 0.2 * f.high + 0.24 * f.hit)
  if (!strength) return
  for (let x = 0; x < w; x++) {
    const u = (x - moon) / h
    const side = sat((abs(u) - 0.16) * 3)
    if (!side) continue
    const shift = r[120] * TAU + t * 0.21
    const phase = u * (5 + 7 * c.density) + shift + (0.26 + c.density) * sin(15 * u - 0.4 * t)
    const y0 = horizon - h * (0.29 + 0.105 * cos(phase) + 0.046 * sin(23 * u + shift))
    const length = h * (0.22 + 0.053 * cos(phase * 2 + 0.7 * t))
    const bin = floor(abs(u) * 80) % 96
    const energy = f.bins[bin] * f.drive
    const filament = 0.33 + 0.29 * energy + 0.24 * cos(phase * 5) + 0.14 * r[round(220 * u) & 8191]
    const opacity = strength * side * filament
    const hue = 0.5 + 0.5 * sin(phase * 0.64 + shift)
    const red = mix(p.ice[0], p.sea[0], hue) * opacity
    const green = mix(p.ice[1], p.sea[1], hue) * opacity
    const blue = mix(p.ice[2], p.sea[2], hue) * opacity
    for (let y = max(0, floor(y0 - length)); y < y0 + length * 0.18; y++) {
      const v = (y0 - y) / length
      const a = v > 0 ? (1 - v) ** 2 : (1 + v / 0.18) ** 2
      const i = y * w + x,
        col = raw[i]
      raw[i] = rgb((col & 255) + red * a, ((col >> 8) & 255) + green * a, ((col >> 16) & 255) + blue * a)
    }
  }
}

function surface(w, h) {
  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext('2d', { alpha: false })
  const image = ctx.createImageData(w, h)
  const output = new Uint32Array(image.data.buffer)
  const raw = new Uint32Array(output.length)
  return { canvas, ctx, image, output, raw, w, h, top: new Int16Array(w), bottom: new Int16Array(w) }
}

// Front-to-back occlusion. Carry water in the unused alpha byte until the
// wave pass. Two different stretches of water can be visible on a single ray
// when the river doubles back behind a low bank.
const openWater = 0xfe,
  reflected = 0xfd
function project(stage, terrain, p, horizon, focus, cx, cy, cz, yaw, density) {
  const { w, h, raw, top, bottom } = stage
  const { elevation, light } = terrain
  top.fill(h)
  bottom.fill(h)
  const far = 155 + 68 * density
  for (let z = 2; z < far; z += max(0.32, z * 0.02)) {
    const scale = focus / z
    const line = horizon + cy * scale
    const shore = min(h, round(line))
    const row = cz + z,
      iz = floor(row),
      v = row - iz
    const j = (iz & 511) << 9,
      k = ((iz + 1) & 511) << 9
    const depth = min(127, floor(z * 0.59)) << 7
    const step = z / focus
    let wx = 256 + cx + z * yaw - w * 0.5 * step
    for (let x = 0; x < w; x++, wx += step) {
      const ix = floor(wx)
      if (ix <= 0 || ix >= 511) continue
      const a = j + ix,
        b = k + ix,
        u = wx - ix
      const height = mix(mix(elevation[a], elevation[a + 1], u), mix(elevation[b], elevation[b + 1], u), v)
      if (height <= 0) {
        if (shore < top[x]) {
          for (let y = top[x] - 1; y >= shore; y--) raw[y * w + x] &= (openWater << 24) | 0xffffff
          top[x] = shore
        }
        bottom[x] = shore
        continue
      }
      const y = max(0, round(line - height * scale))
      const reflection = min(h, round(line + height * scale))
      const previous = bottom[x]
      bottom[x] = reflection
      if (y >= top[x] && reflection <= previous) continue
      const intensity = mix(mix(light[a], light[a + 1], u), mix(light[b], light[b + 1], u), v)
      const col = p.rock[depth + round(intensity)]
      if (y < top[x]) {
        for (let py = top[x] - 1; py >= y; py--) raw[py * w + x] = col
        top[x] = y
      }
      for (let py = previous; py < reflection; py++) {
        const i = py * w + x
        if (raw[i] >>> 24 === openWater) raw[i] = col & ((reflected << 24) | 0xffffff)
      }
    }
  }
}

function water(stage, p, horizon, focus, cy, cz, moon, f, c, r) {
  const { w, h, output, raw } = stage
  const swell = 0.72 + (c.motion ? 0.28 * f.bass + 0.21 * f.hit : 0)
  const glow = 0.28 + c.glow * (0.53 + 0.32 * f.bass + 0.22 * f.hit)
  const ice = p.ice
  output.set(raw)
  for (let y = horizon; y < h; y++) {
    const d = (y - horizon) / h
    const z = (focus * cy) / (y - horizon + 1) + cz
    const shift = 0.51 * sin(z * 2.5) + 0.24 * sin(z * 7.4) + (r[(y * 43) & 8191] - 0.5) * 0.89
    const rise = max(0.02, d)
    const distort = 0.08 * h * rise * swell
    const opacity = 0.79 - d * 0.62
    const glimmer = glow * (0.07 + max(0, shift) ** 4 * 0.44)
    for (let x = 0, i = y * w; x < w; x++, i++) {
      if (raw[i] >>> 24 === 255) continue
      const t = x * (0.025 + 0.066 * c.density) + z
      const j = floor(t),
        n = mix(r[j & 8191], r[(j + 1) & 8191], t - j) - 0.5
      const wave = shift + n * 1.6
      const sy = min(h - 1, max(horizon, y + round(wave * distort)))
      const sx = min(w - 1, max(0, x + round(n * distort * 0.8)))
      const sample = raw[sy * w + sx]
      const a = sample >>> 24 === 255 ? raw[i] : sample
      const u = (x - moon) / (h * (0.11 + 0.3 * rise))
      const ray = glimmer * max(0, 1 - u * u) * (0.55 + (n + 0.5) ** 2)
      const surf = raw[i - w] >>> 24 === 255 ? glow * 0.19 : 0
      const ripple = surf + ray * (1.3 + n) + 0.05 + d * (0.1 + wave * 0.14)
      output[i] = rgb(
        (a & 255) * opacity + ice[0] * ripple,
        ((a >> 8) & 255) * opacity + ice[1] * ripple,
        ((a >> 16) & 255) * opacity + ice[2] * ripple + 8,
      )
    }
  }
}

export function createWorld() {
  let stage, terrain, atmosphereMap, sky, seed, palette
  function drawWorld(ctx, width, height, f, c, skin, r) {
    if (width < 2 || height < 2) return
    const scale = min(1, 1110 / width, 700 / height, sqrt(500000 / (width * height)))
    const w = max(2, round(width * scale)),
      h = max(2, round(height * scale))
    if (!stage || w !== stage.w || h !== stage.h) {
      stage = surface(w, h)
      sky = null
    }
    if (!terrain || seed !== c.seed) {
      terrain = valley(r)
      seed = c.seed
      sky = null
    }
    if (!atmosphereMap || palette !== skin) {
      atmosphereMap = atmosphere(skin)
      palette = skin
      sky = null
    }
    const p = atmosphereMap
    if (!sky) sky = skyMap(w, h, skin, p, r)
    const t = c.motion ? f.time : 0
    const cz = t * 7 + 128
    const cx = terrain.river(cz) + 4.5 * f.dx + 1.6 * sin(t * 0.4)
    const cy = 5.9 + 2 * f.dy + 0.65 * sin(t * 0.29)
    const yaw = (terrain.river(cz + 55) - cx) * 0.011 + f.dx * 0.29
    const horizon = round(h * (0.535 + 0.12 * f.dy + 0.012 * sin(t * 0.39)))
    const focus = min(h * 0.92, w * 0.84)
    const offset = round((sky.width - w) * 0.5 + yaw * focus * 0.58)
    for (let y = 0; y < h; y++) {
      const row = max(0, horizon - y, y - horizon - round(0.03 * h))
      const start = max(0, sky.height - 1 - row) * sky.width + offset
      stage.raw.set(sky.pixels.subarray(start, start + w), y * w)
    }
    const moon = sky.moon - offset
    aurora(stage, p, horizon, moon, t, c, f, r)
    project(stage, terrain, p, horizon, focus, cx, cy, cz, yaw, c.density)
    water(stage, p, horizon, focus, cy, cz, moon, f, c, r)
    stage.ctx.putImageData(stage.image, 0, 0)
    ctx.save()
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.drawImage(stage.canvas, 0, 0, width, height)
    ctx.globalCompositeOperation = 'lighter'
    halo(
      ctx,
      moon / scale,
      (horizon - 0.18 * h) / scale,
      height * 0.49,
      skin[3],
      c.glow * (0.1 + 0.18 * f.rms + 0.16 * f.hit),
    )
    halo(
      ctx,
      (w / 2 - yaw * focus) / scale,
      horizon / scale,
      height * 0.3,
      skin[4],
      c.glow * (0.36 + 0.24 * f.bass + 0.2 * f.hit),
    )
    if (f.pulse > 0 && c.motion) {
      halo(ctx, f.x * width, f.y * height, height * 0.43, skin[0], c.glow * f.pulse * 0.43)
    }
    ctx.restore()
  }
  drawWorld.dispose = () => {
    terrain = stage = atmosphereMap = sky = null
  }
  return drawWorld
}
