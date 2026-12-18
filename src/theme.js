// Only these named tokens and bounded numeric controls can reach the renderer.
export const groups = {
  'Studio surfaces': {
    bg: ['Background', '#0e0f0e'],
    bar: ['Transport', '#10110f'],
    panel: ['Panels', '#171816'],
    sidebar: ['Co-producer', '#151614'],
    editor: ['Editor', '#151614'],
    tile: ['Controls', '#222321'],
    hover: ['Hover', '#30312e'],
    line: ['Borders', '#292a28'],
    track: ['Track headers', '#191a18'],
  },
  'Text & actions': {
    ink: ['Text', '#f0f0ed'],
    dim: ['Secondary', '#a2a39e'],
    quiet: ['Hints', '#747670'],
    green: ['Accent', '#b2e6a4'],
    red: ['Record', '#f18c89'],
    meter: ['Level meters', '#6ac781'],
  },
  'Arrangement & piano': {
    timeline: ['Timeline', '#171816'],
    grid: ['Grid', '#2e2f2c'],
    playhead: ['Playhead', '#dadbd7'],
    keys: ['White keys', '#deded8'],
    blacks: ['Black keys', '#171816'],
    notes: ['MIDI notes', 'auto'],
    wave: ['Waveforms', 'auto'],
  },
}
export const fields = Object.assign({}, ...Object.values(groups))
export const defaults = Object.fromEntries(Object.entries(fields).map(([k, [, v]]) => [k, v]))
export const maxImage = 8 * 1024 * 1024
const object = (v) => v && typeof v === 'object' && !Array.isArray(v)
const choice = (v, options) => {
  if (v === undefined) return options[0]
  if (!options.includes(v)) throw Error('Unsupported wallpaper setting.')
  return v
}
const number = (v, min, max, d) => {
  if (v === undefined) return d
  if (!Number.isFinite(v) || v < min || v > max) throw Error('Theme control outside its allowed range.')
  return Math.round(v)
}
export function imageInfo(data) {
  if (typeof data !== 'string' || data.length > 32 + 4 * Math.ceil(maxImage / 3))
    throw Error('Choose an image up to 8 MiB.')
  const tag = /^data:image\/(png|jpeg|gif|webp);base64,/.exec(data)
  if (!tag) throw Error('Use a local PNG, JPG, WebP or GIF image.')
  const enc = data.slice(tag[0].length)
  if (
    !enc ||
    enc.length % 4 ||
    /[^a-z0-9+/]/i.test(enc.replace(/={1,2}$/, '')) ||
    (enc.length / 4) * 3 - (enc.endsWith('==') ? 2 : enc.endsWith('=') ? 1 : 0) > maxImage
  )
    throw Error('Invalid or oversized image data.')
  const type = tag[1]
  const bytes = typeof Buffer === 'function' ? Buffer.from(enc, 'base64') : Uint8Array.fromBase64(enc)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const text = (start, len) => String.fromCharCode(...bytes.subarray(start, start + len))
  let w = 0,
    h = 0
  if (
    bytes.length >= 13 &&
    type === 'gif' &&
    ['GIF87a', 'GIF89a'].includes(text(0, 6)) &&
    bytes.includes(59)
  ) {
    w = view.getUint16(6, true)
    h = view.getUint16(8, true)
  }
  if (bytes.length >= 33 && type === 'png' && text(0, 8) === '\x89PNG\r\n\x1a\n' && text(12, 4) === 'IHDR') {
    w = view.getUint32(16)
    h = view.getUint32(20)
  }
  if (type === 'webp' && bytes.length >= 30 && text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') {
    const variant = text(12, 4)
    if (variant === 'VP8X') {
      w = (view.getUint32(24, true) & 0xffffff) + 1
      h = (view.getUint32(26, true) >>> 8) + 1
    } else if (variant === 'VP8L' && bytes[20] === 47) {
      w = (view.getUint16(21, true) & 16383) + 1
      h = ((view.getUint32(21, true) >>> 14) & 16383) + 1
    } else if (variant === 'VP8 ') {
      w = view.getUint16(26, true) & 16383
      h = view.getUint16(28, true) & 16383
    }
  }
  if (type === 'jpeg' && bytes[0] === 255 && bytes[1] === 216) {
    for (let p = 2; p + 9 < bytes.length && bytes[p] === 255;) {
      if (bytes[p + 1] === 255) {
        p++
        continue
      }
      const m = bytes[p + 1],
        len = view.getUint16(p + 2)
      if (m === 218 || len < 2) break
      if (m >= 192 && m <= 207 && ![196, 200, 204].includes(m)) {
        h = view.getUint16(p + 5)
        w = view.getUint16(p + 7)
        break
      }
      p += len + 2
    }
  }
  if (!w || !h) throw Error('Cannot read this image. Try a different file.')
  if (w > 8192 || h > 8192 || w * h > 24e6)
    throw Error('Use an image up to 8192 px per side and 24 megapixels.')
  return { type, w, h }
}
export function normalizeTheme(raw) {
  if (!object(raw) || raw.format !== 'cure8theme' || raw.version !== 1)
    throw Error('Choose a cure8daw theme file (version 1).')
  const name = typeof raw.name === 'string' ? raw.name.normalize('NFC').trim() : ''
  if (!name || name.length > 52 || /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(name))
    throw Error('Enter a theme name of 1–52 characters.')
  const colors = { ...defaults }
  if (raw.colors !== undefined && !object(raw.colors)) throw Error('Invalid theme palette.')
  for (const key of Object.keys(colors)) {
    if (!raw.colors || !Object.hasOwn(raw.colors, key)) continue
    const v = raw.colors[key]
    if (v === 'auto' && defaults[key] === 'auto') continue
    if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v))
      throw Error('Invalid color for ' + fields[key][0] + '. Use #RRGGBB.')
    colors[key] = v.toLowerCase()
  }
  if (raw.layout != null && !['studio', 'broadcast', 'sleeve', 'index', 'foundry'].includes(raw.layout))
    throw Error('Unsupported studio layout.')
  const b = raw.background === undefined ? {} : raw.background
  if (!object(b)) throw Error('Invalid wallpaper.')
  const image = b.image === undefined ? '' : b.image
  if (image !== '') imageInfo(image)
  if (b.still !== undefined && typeof b.still !== 'boolean') throw Error('Invalid wallpaper motion setting.')
  return {
    format: 'cure8theme',
    version: 1,
    name,
    ...(raw.layout && raw.layout !== 'studio' ? { layout: raw.layout } : {}),
    colors,
    radius: number(raw.radius, 0, 16, 6),
    background: {
      image,
      scope: choice(b.scope, ['studio', 'timeline', 'sidebar', 'editor']),
      fit: choice(b.fit, ['cover', 'contain', 'tile']),
      position: choice(b.position, ['center', 'top', 'bottom', 'left', 'right']),
      strength: number(b.strength, 0, 100, 45),
      blur: number(b.blur, 0, 25, 0),
      still: b.still ?? false,
    },
  }
}
export const newTheme = (name = 'Studio', colors = {}, background = {}, radius = 6) =>
  normalizeTheme({ format: 'cure8theme', version: 1, name, colors, background, radius })
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
const rgb = (values) =>
  '#' +
  values
    .map((c) =>
      Math.min(255, Math.max(0, Math.round(c * 255)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
export function luma(color) {
  return channels(color).reduce(
    (l, c, i) => l + [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4),
    0,
  )
}
export const ratio = (a, b) => (Math.max(luma(a), luma(b)) + 0.05) / (Math.min(luma(a), luma(b)) + 0.05)
export const lightMode = (colors) => luma(colors.panel) > 0.32
function hsl(h, s, l) {
  const f = (n) => {
    const k = (n + h / 30 + 24) % 12
    return (l - ((s * Math.min(l, 100 - l)) / 100) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) / 100
  }
  return rgb([f(0), f(8), f(4)])
}
export function palette(seed, light = false) {
  const [r, g, b] = channels(seed),
    hi = Math.max(r, g, b),
    lo = Math.min(r, g, b),
    d = hi - lo
  const hue =
    d === 0 ? 0 : (60 * ((hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d) + 6)) % 360
  const sat = d === 0 ? 0 : Math.min(56, Math.round((38 * d) / (1 - Math.abs(lo + hi - 1))))
  const base = (a, b, n = 1) => hsl(hue, sat * n, light ? b : a)
  return {
    bg: base(5, 91),
    bar: base(7, 95),
    panel: base(10, 97),
    sidebar: base(9, 96),
    editor: base(9, 96),
    tile: base(15, 90, 0.82),
    hover: base(21, 85, 0.75),
    line: base(19, 80, 0.65),
    track: base(11, 94, 0.8),
    ink: base(96, 11),
    dim: base(75, 32, 0.55),
    quiet: base(59, 41, 0.5),
    green: seed,
    red: light ? '#ae2941' : '#ff828e',
    meter: hsl(hue + 35, 64, light ? 33 : 64),
    timeline: base(8, 98, 0.76),
    grid: base(22, 80, 0.65),
    playhead: hsl(hue + 150, 86, light ? 34 : 76),
    keys: base(91, 99, 0.45),
    blacks: base(9, 16, 0.55),
    notes: 'auto',
    wave: 'auto',
  }
}
export function shuffleColors(colors, key, locked = [], random = Math.random) {
  const light = lightMode(colors),
    h = Math.floor(random() * 360)
  if (key !== 'all') {
    const [lo, hi] = ['green', 'red', 'ink', 'dim', 'quiet', 'meter', 'playhead', 'notes', 'wave'].includes(
      key,
    )
      ? light
        ? [18, 38]
        : [72, 91]
      : key === 'keys'
        ? [80, 100]
        : key === 'blacks'
          ? [5, 22]
          : light
            ? [80, 97]
            : [7, 25]
    return { ...colors, [key]: hsl(h, 30 + random() * 50, lo + random() * (hi - lo)) }
  }
  const result = palette(hsl(h, 55 + random() * 30, light ? 29 + random() * 4 : 71 + random() * 11), light)
  for (const k of locked) if (Object.hasOwn(defaults, k)) result[k] = colors[k]
  return result
}
let current = defaults
export const themeColor = (key, fallback) => (current[key] === 'auto' ? fallback : (current[key] ?? fallback))
export function setCanvasColors(colors) {
  current = colors
}
