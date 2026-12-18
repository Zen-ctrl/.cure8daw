import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import sharp from 'sharp'
import {
  newTheme,
  normalizeTheme,
  defaults,
  fields,
  themeColor,
  setCanvasColors,
  ratio,
  lightMode,
  shuffleColors,
  palette,
  imageInfo,
} from '../src/theme.js'

test('file version, colors, names and controls fail closed without CSS values', () => {
  const valid = newTheme()
  assert.equal(Object.keys(valid.colors).length, 22)
  assert.deepEqual(Object.keys(fields), Object.keys(defaults))
  assert.deepEqual(
    normalizeTheme({ ...valid, colors: { unrecognized: 'url(http://localhost/)' }, extra: 'no' }),
    valid,
  )
  for (const bad of [
    { name: '' },
    { version: 2 },
    { name: 'Bad\u0000Name' },
    { name: 'a'.repeat(53) },
    { format: 'other' },
    { colors: { bg: 'url(file:///C:/test)' } },
    { colors: { green: 'auto' } },
    { colors: { grid: '#123456ff' } },
    { colors: null },
    { radius: 17 },
    { radius: -1 },
    { radius: 'parseMe' },
    { radius: NaN },
  ])
    assert.throws(() => normalizeTheme({ ...valid, ...bad }))
  for (const background of [
    { strength: 101 },
    { blur: 26 },
    { scope: 'html' },
    { position: 'url()' },
    { fit: [] },
    { still: 'false' },
    { image: 'http://example.com' },
    { image: 'data:image/svg+xml;base64,AAAA' },
    { image: 'data:image/png;base64,1234' },
    { image: [] },
  ]) {
    assert.throws(() => newTheme('Music', {}, background))
  }
})
test('single edit, whole palette, locking and auto colors', () => {
  const random = () => 0.25
  const next = shuffleColors(defaults, 'ink', [], random)
  assert.deepEqual(
    Object.keys(defaults).filter((k) => defaults[k] !== next[k]),
    ['ink'],
  )
  const many = shuffleColors(defaults, 'all', new Set(['ink', 'green', 'timeline']), random)
  assert.notEqual(many.panel, defaults.panel)
  for (const k of ['ink', 'green', 'timeline']) assert.equal(many[k], defaults[k])
  for (const light of [false, true])
    for (const seed of ['#000000', '#ffffff', '#ff0000', '#0100ff', '#44eeff', '#9a9a9a']) {
      const colors = palette(seed, light)
      assert.equal(lightMode(colors), light)
      assert.equal(colors.green, seed)
      assert.deepEqual(newTheme('Seed', colors).colors, colors)
      assert.ok(ratio(colors.ink, colors.panel) > 7)
    }
  assert.equal(themeColor('notes', '#abcdef'), '#abcdef')
  setCanvasColors({ ...defaults, wave: '#223344' })
  assert.equal(themeColor('wave', '#222222'), '#223344')
  setCanvasColors(defaults)
})
test('image validation covers animated WebP, lossless WebP, JPEG, PNG, GIF and size limits', async () => {
  const raw = Buffer.alloc(84 * 80 * 3)
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 13) % 255
  const src = sharp(raw, { raw: { width: 84, height: 80, channels: 3 } })
  const loop = sharp(raw, { raw: { width: 84, height: 80, channels: 3, pageHeight: 40 } })
  for (const [type, img, height = 80] of [
    ['webp', src.clone().webp()],
    ['webp', src.clone().webp({ lossless: true })],
    ['webp', loop.clone().webp(), 40],
    ['jpeg', src.clone().jpeg()],
    ['gif', loop.clone().gif(), 40],
    ['png', src.clone().png()],
  ]) {
    const data = await img.toBuffer()
    const image = 'data:image/' + type + ';base64,' + data.toString('base64')
    assert.deepEqual(imageInfo(image), { type, w: 84, h: height })
    assert.equal(newTheme('Image', {}, { image }).background.image, image)
  }
  const huge = await loop.clone().gif().toBuffer()
  huge.writeUInt16LE(12000, 6)
  assert.throws(() => imageInfo('data:image/gif;base64,' + huge.toString('base64')), /8192/)
  assert.throws(() => imageInfo('data:image/gif;base64,' + 'A'.repeat(12 * 1024 * 1024)), /8 MiB/)
})
test('layout is optional and only named presets are allowed', () => {
  const base = newTheme()
  assert.equal(normalizeTheme(base).layout, undefined)
  assert.equal(normalizeTheme({ ...base, layout: 'broadcast' }).layout, 'broadcast')
  assert.throws(() => normalizeTheme({ ...base, layout: 'url(file:///bad)' }), /layout/)
})
test('each shipped theme is portable, legible and complete with the included media', async () => {
  const root = new URL('../themes/', import.meta.url)
  const names = (await readdir(root)).filter((n) => n.endsWith('.cure8theme'))
  assert.equal(names.length, 14)
  for (const name of names) {
    const t = JSON.parse(await readFile(new URL(name, root), 'utf8'))
    assert.deepEqual(normalizeTheme(t), t)
    for (const surface of ['timeline', 'panel', 'sidebar', 'track', 'bar', 'editor', 'tile'])
      assert.ok(ratio(t.colors.ink, t.colors[surface]) > 4.5, t.name + ' ' + surface)
    if (t.background.image) {
      const data = Buffer.from(t.background.image.split(',')[1], 'base64')
      const info = await sharp(data, { animated: true }).metadata()
      if (t.name === 'Afterglow') {
        assert.equal(info.pages, 36)
        assert.equal(info.loop, 0)
      } else assert.equal(info.format, 'png')
    }
  }
})
