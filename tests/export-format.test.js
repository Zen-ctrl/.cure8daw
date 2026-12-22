import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { formatLabels, formatExtensions, validateExportFormat } from '../src/export-format.js'

const wav = { format: 'wav', rate: 44100, bits: 16, channels: 2, normalization: 'off', dither: false }
const valid = (settings) => assert.equal(validateExportFormat(settings), settings)
const reject = (change) => assert.throws(() => validateExportFormat({ ...wav, ...change }))

test('output formats are an explicit extension allowlist and require typed common settings', () => {
  const formats = ['wav', 'aiff', 'flac', 'mp3', 'aac', 'ogg', 'opus']
  assert.deepEqual(Object.keys(formatLabels), formats)
  assert.deepEqual(Object.values(formatExtensions), formats)
  valid({ ...wav, tail: 2.5 })
  for (const format of ['wave', 'm4a', 'constructor', '__proto__', '../wav', undefined, ['wav']])
    reject({ format })
  for (const change of [
    { rate: '44100' },
    { channels: 0 },
    { channels: '1' },
    { channels: 3 },
    { bits: 8 },
    { bits: 32, dither: true },
    { dither: 1 },
    { normalization: -1 },
    { normalization: 'constructor' },
    { bitrate: 160 },
    { compression: 0 },
  ])
    reject(change)
})

test('lossless settings keep dither and compression attached to compatible outputs', () => {
  for (const rate of [44100, 48000, 88200, 96000]) {
    for (const channels of [1, 2]) {
      valid({ ...wav, rate, channels, bits: 32, normalization: '-1' })
      for (const bits of [16, 24]) {
        const base = { ...wav, rate, channels, bits, dither: true, normalization: '-3' }
        valid(base)
        valid({ ...base, format: 'aiff' })
        for (const compression of [0, 5, 8]) valid({ ...base, format: 'flac', compression })
      }
    }
  }
  reject({ format: 'flac' })
  reject({ format: 'flac', compression: 4 })
  reject({ format: 'flac', compression: 8, bits: 32 })
  reject({ format: 'aiff', bits: 32 })
})

test('lossy outputs enforce encoder rate and mono bitrate limits', () => {
  for (const format of ['mp3', 'aac', 'ogg', 'opus']) {
    const base = { ...wav, format, rate: 48000, bitrate: 192 }
    valid(base)
    valid({ ...base, channels: 1, bitrate: 128 })
    if (format === 'mp3') valid({ ...base, channels: 1, bitrate: 320 })
    else reject({ ...base, channels: 1 })
    if (format === 'opus') {
      valid({ ...base, bitrate: 64 })
      reject({ ...base, rate: 44100 })
    } else {
      valid({ ...base, rate: 44100 })
      reject({ ...base, bitrate: 64 })
    }
    for (const change of [
      { rate: 96000 },
      { rate: 88200 },
      { bitrate: undefined },
      { bitrate: '128' },
      { bitrate: 284 },
      { dither: true },
      { bits: 24 },
      { compression: 5 },
    ])
      reject({ ...base, ...change })
  }
})

// Run with the optional browser fixtures used by Browser Studio's integration suite.
for (const engine of ['chromium', 'firefox']) {
  const executablePath = process.env['CURE8_TEST_' + engine.toUpperCase()]
  test(
    engine + ' updates shared render and batch controls before parent listeners',
    {
      skip: !executablePath,
      timeout: 45000,
    },
    async (t) => {
      const browser = await createRequire(import.meta.url)('playwright-core')[engine].launch({
        executablePath,
        headless: true,
        args: engine === 'chromium' ? ['--mute-audio'] : [],
      })
      t.after(() => browser.close())
      const page = await browser.newPage({ viewport: { width: 360, height: 640 } })
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.route('**/*', (route) => {
        const path = new URL(route.request().url()).pathname
        if (path === '/')
          return route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><link rel="stylesheet" href="/export-format.css"><main id="dialog"><div id="mix"></div><div id="batch"></div></main>',
          })
        if (!['/export-format.js', '/export-format.css'].includes(path)) return route.abort()
        return route.fulfill({ path: fileURLToPath(new URL('../src' + path, import.meta.url)) })
      })
      await page.goto('https://settings.invalid')
      await page.evaluate(async () => {
        const { mountExportFormat } = await import('/export-format.js')
        const mix = document.querySelector('#mix')
        window.render = mountExportFormat(mix)
        window.batch = mountExportFormat(document.querySelector('#batch'), { format: 'flac' }, 'convert')
        mix.addEventListener('change', () => {
          window.last = window.render.read()
        })
      })
      const select = (id, value) => page.selectOption('#mix' + id, String(value))
      const read = () => page.evaluate(() => window.render.read())
      assert.deepEqual(await read(), wav)
      assert.equal(await page.locator('#convertCompression').inputValue(), '5')
      await select('Dither', 'tpdf')
      await select('Depth', 32)
      assert.equal((await read()).dither, false)
      assert(await page.locator('#mixDither').isDisabled())
      await select('Rate', 96000)
      await select('Format', 'opus')
      assert.deepEqual(await page.evaluate(() => window.last), {
        ...wav,
        format: 'opus',
        rate: 48000,
        bitrate: 160,
      })
      assert(await page.locator('#mixRate').isDisabled())
      assert(await page.locator('#mixDepth').isHidden())
      await select('Bitrate', 256)
      await select('Channels', 1)
      assert.equal((await read()).bitrate, 96)
      await select('Channels', 2)
      assert.equal((await read()).bitrate, 256)
      await select('Format', 'flac')
      await select('Compression', 0)
      assert.deepEqual(await read(), { ...wav, format: 'flac', bits: 24, rate: 96000, compression: 0 })
      await select('Format', 'wav')
      assert.deepEqual(await read(), { ...wav, rate: 96000, bits: 32 })
      await page.evaluate(() => window.batch.setDisabled(true))
      assert.equal(await page.locator('#batch select:enabled').count(), 0)
      await page.evaluate(() => {
        window.batch.reset({ format: 'opus' })
        window.batch.setDisabled(false)
        window.render.reset()
      })
      assert.deepEqual(await read(), wav)
      assert(await page.locator('#convertRate').isDisabled())
      assert(await page.locator('#convertBitrate').isEnabled())
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      assert.deepEqual(errors, [])
    },
  )
}
