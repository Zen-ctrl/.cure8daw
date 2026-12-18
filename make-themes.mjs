// Build the included portable themes from named colors and two original procedural textures.
import { mkdir, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { newTheme, palette } from './src/theme.js'

async function texture(moving) {
  const [width, height, frames] = moving ? [384, 216, 36] : [1600, 900, 1]
  const pixels = Buffer.alloc(width * height * 3 * frames)
  let i = 0
  for (let n = 0; n < frames; n++) {
    const time = (n * 2 * Math.PI) / frames
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const u = x / width,
          v = y / height
        const { sin, cos, exp, abs, pow } = Math
        if (moving) {
          const band = 0.51 + 0.24 * sin(u * 6.6 + sin(time) * 0.76) + 0.11 * cos(u * 4.1 + time)
          const glow = exp(-pow((v - band) * 3.5, 2)),
            silk = exp(-pow((v - band - 0.05 * cos(12 * u + time)) * 13, 2))
          const rose = 0.5 + 0.5 * sin(6 * u - 1.5 * v + time + 0.5)
          const violet = 0.5 + 0.5 * cos(5 * u + 3 * v - time)
          pixels[i++] = Math.min(255, 24 + 28 * violet + glow * (38 + rose * 144) + silk * 52)
          pixels[i++] = 12 + 9 * violet + glow * (22 + rose * 25) + silk * 46
          pixels[i++] = 46 + 42 * violet + glow * (118 - rose * 85) + silk * 28
        } else {
          const h =
            sin(6 * u + v * 3) +
            0.78 * cos(5 * v - 3 * u) +
            0.55 * sin(11 * v + sin(u * 13)) +
            0.24 * sin(15 * u + v * 8)
          const line = pow(1 - abs(sin(15 * h)), 3)
          const reef = 0.54 + 0.14 * h + line * 0.47
          pixels[i++] = Math.max(0, 5 + 28 * reef + line * 43)
          pixels[i++] = Math.max(0, 25 + 83 * reef + line * 48)
          pixels[i++] = Math.max(0, 37 + 78 * reef + line * 39)
        }
      }
  }
  const source = sharp(pixels, { raw: { width, height: height * frames, pageHeight: height, channels: 3 } })
  const result = await (
    moving
      ? source.gif({ colours: 64, delay: Array(frames).fill(150), loop: 0, dither: 0 })
      : source.png({ palette: true, colours: 64, dither: 0 })
  ).toBuffer()
  const info = await sharp(result, { animated: true }).metadata()
  if ((info.pages || 1) !== frames) throw Error('Unexpected frame count')
  return 'data:image/' + info.format + ';base64,' + result.toString('base64')
}
const presets = [
  newTheme(),
  newTheme(
    'Nocturne',
    {
      ...palette('#80cdff'),
      bg: '#0a0e19',
      bar: '#0e1424',
      panel: '#141d30',
      tile: '#1e2b44',
      editor: '#111a2c',
      sidebar: '#101828',
      track: '#182337',
      timeline: '#101728',
      grid: '#334260',
      meter: '#6ce2cf',
      playhead: '#ffd592',
      notes: '#bbdeff',
      wave: '#74d5ee',
    },
    {},
    8,
  ),
  newTheme(
    'Ember',
    {
      ...palette('#ffaf77'),
      bg: '#171210',
      bar: '#1c1615',
      panel: '#231d1b',
      ink: '#fff1dc',
      sidebar: '#211a18',
      track: '#292320',
      timeline: '#1c1817',
      grid: '#41352e',
      meter: '#ecb772',
      playhead: '#ff8962',
    },
    {},
    3,
  ),
  newTheme(
    'Porcelain',
    {
      ...palette('#a04426', true),
      bg: '#e6e2d9',
      ink: '#26231e',
      panel: '#f5f2eb',
      tile: '#e9e4da',
      bar: '#f9f6f0',
      sidebar: '#f5f2ec',
      editor: '#eeebe3',
      timeline: '#faf8f4',
      track: '#f1ede6',
      grid: '#d4d0c7',
      line: '#d5d1c9',
      dim: '#655f57',
      quiet: '#776c61',
      hover: '#dedad1',
      playhead: '#c34022',
      meter: '#15836c',
    },
    {},
    5,
  ),
  newTheme(
    'Afterglow',
    {
      ...palette('#ff9fbf'),
      bar: '#17121f',
      panel: '#201627',
      bg: '#100b17',
      sidebar: '#1c1222',
      editor: '#190f20',
      track: '#26192b',
      timeline: '#170f20',
      hover: '#412940',
      grid: '#48324f',
      meter: '#ffb18a',
      playhead: '#ffc290',
      dim: '#d3bbd3',
      quiet: '#ac94b7',
    },
    { image: await texture(true), strength: 64, blur: 5 },
    9,
  ),
  newTheme(
    'Bathymetry',
    {
      ...palette('#75efda'),
      bar: '#081b20',
      bg: '#06181e',
      panel: '#10252c',
      tile: '#19343c',
      track: '#0d272d',
      sidebar: '#0b2229',
      timeline: '#0c212a',
      editor: '#0d2027',
      grid: '#29515a',
      ink: '#e4fffa',
      dim: '#abd1cf',
      playhead: '#fee59a',
    },
    { image: await texture(false), strength: 53 },
    4,
  ),
  newTheme(
    'Ultraviolet',
    {
      ...palette('#bf9aff'),
      bar: '#181423',
      panel: '#211a2e',
      tile: '#2b243d',
      timeline: '#151122',
      sidebar: '#1a1526',
      bg: '#100c18',
      track: '#221b31',
      meter: '#97d7ff',
      playhead: '#c9ff78',
      wave: '#c7afff',
    },
    {},
    12,
  ),
  newTheme(
    'Glacier',
    {
      ...palette('#1756a5', true),
      bg: '#d8e3f0',
      bar: '#edf4fa',
      panel: '#f6faff',
      timeline: '#f8fafc',
      meter: '#067464',
      grid: '#c1cfdd',
      playhead: '#cc305b',
    },
    {},
    7,
  ),
]
await mkdir('themes', { recursive: true })
for (const [i, p] of presets.entries()) {
  await writeFile('themes/0' + (i + 1) + '-' + p.name + '.cure8theme', JSON.stringify(p, null, 2) + '\n')
  console.log(p.name, p.background.image.length)
}
