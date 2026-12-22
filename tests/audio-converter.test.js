import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { OfflineAudioContext } from 'node-web-audio-api'
import { collectAudio, convertBatch, decodeSource } from '../src/audio-converter.js'
import { wav } from '../src/sound.js'

const signal = () => new AbortController().signal
const file = (name) => new File(['x'], name)
const rows = (...names) => names.map((name) => ({ file: file(name), state: 'ready' }))
const noop = () => {}
const options = { format: 'mp3', rate: 48000, bitrate: 192, channels: 2 }
const makeFolder = (...pages) => ({
  name: 'session',
  isDirectory: true,
  createReader() {
    return { readEntries: (resolve) => resolve(pages.shift() || []) }
  },
})

test('audio drop scans every directory page, filters unsupported and empty files, and stops at capacity', async () => {
  let opened = 0
  const handle = {
    isFile: true,
    name: 'loop.wav',
    file(yes) {
      opened++
      yes(file(this.name))
    },
  }
  const folder = makeFolder(
    [handle, file('X.EXE'), file('Acoustic.AIFF')],
    [
      makeFolder([file('loop.wav'), new File([], 'empty.ogg')]),
      { ...handle, file: (_, reject) => reject(Error('Unreadable')) },
      { name: 'too-big.mp3', size: 512 * 1024 ** 2 + 1 },
    ],
  )
  const result = await collectAudio([folder], 500, signal())
  assert.deepEqual(
    result.files.map((f) => f.name),
    ['loop.wav', 'Acoustic.AIFF', 'loop.wav'],
  )
  assert.equal(result.skipped, 4)
  assert.equal(result.limited, false)
  assert.equal((await collectAudio([handle, handle], 1, signal())).limited, true)
  assert.equal(opened, 2)
  await assert.rejects(collectAudio([handle], 1, AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(opened, 2)
})

function tone() {
  const pcm = Float32Array.from({ length: 4410 }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 400 * i) / 44100))
  return wav({ sampleRate: 44100, length: pcm.length, numberOfChannels: 1, getChannelData: () => pcm })
}

test('converter decodes at the output rate, including native-rate CAF recordings, without a playback device', async (t) => {
  const previous = globalThis.OfflineAudioContext
  globalThis.OfflineAudioContext = OfflineAudioContext
  t.after(() => {
    if (previous) globalThis.OfflineAudioContext = previous
    else delete globalThis.OfflineAudioContext
  })
  const source = tone()
  const pcm = source.subarray(44)
  const caf = Buffer.alloc(68 + pcm.length)
  caf.write('caff')
  caf.writeUInt16BE(1, 4)
  caf.write('desc', 8)
  caf.writeBigInt64BE(32n, 12)
  caf.writeDoubleBE(44100, 20)
  caf.write('lpcm', 28)
  ;[2, 4, 1, 2, 16].forEach((n, i) => caf.writeUInt32BE(n, 32 + 4 * i))
  caf.write('data', 52)
  caf.writeBigInt64BE(BigInt(4 + pcm.length), 56)
  caf.set(pcm, 68)
  for (const sample of [new File([source], 'tone.wav'), new File([caf], 'tone.caf')]) {
    const audio = await decodeSource(sample, 48000, signal())
    assert.equal(audio.sampleRate, 48000)
    assert.equal(audio.numberOfChannels, 2)
    assert(Math.abs(audio.length - 4800) <= 1)
    assert(Math.max(...audio.getChannelData(0)) > 0.39)
    await assert.rejects(decodeSource(sample, 48000, AbortSignal.abort()), { name: 'AbortError' })
  }
  await assert.rejects(decodeSource(new File([], 'empty.wav'), 48000, signal()), /empty/)
})

test('batch keeps one file in flight and isolates decode and write failures', async () => {
  const entries = rows('1.wav', '2.wav', '3.wav', '4.MP3')
  const calls = []
  const progress = []
  await convertBatch(entries, options, {
    signal: signal(),
    async process(f, settings, cancel, onProgress) {
      assert.equal(settings.bitrate, 192)
      calls.push('encode ' + f.name)
      onProgress(0.5)
      if (f.name === '2.wav') throw Error('Bad header')
      return new Uint8Array([1])
    },
    async save(op, data) {
      calls.push(op === 'add' ? 'write ' + data.name : op)
      if (op === 'begin') return { id: 'one', kind: 'folder' }
      assert.equal(data.id, 'one')
      if (op === 'finish') return { count: 2 }
      if (data.name === '3') throw Error('Cannot write')
      return data.name + '.mp3'
    },
    update: (row, i, n) => progress.push(i + n),
  })
  assert.deepEqual(calls, [
    'begin',
    'encode 1.wav',
    'write 1',
    'encode 2.wav',
    'encode 3.wav',
    'write 3',
    'encode 4.MP3',
    'write 4 converted',
    'finish',
  ])
  assert.deepEqual(
    entries.map((row) => row.text),
    ['1.mp3', 'Bad header', 'Cannot write', '4 converted.mp3'],
  )
  assert.deepEqual(
    entries.map((row) => row.state),
    ['done', 'error', 'error', 'done'],
  )
  assert.deepEqual(
    progress,
    [...progress].sort((a, b) => a - b),
  )
  assert(!entries.some((entry) => 'bytes' in entry))
})

test('a stop keeps previous conversions, ignores late encoder output and releases the batch', async () => {
  const entries = rows('first.wav', 'second.wav', 'third.wav')
  const controller = new AbortController()
  const calls = []
  const result = await convertBatch(entries, options, {
    signal: controller.signal,
    process(f) {
      if (f.name.startsWith('second')) controller.abort()
      return new Uint8Array([1])
    },
    save(op) {
      calls.push(op)
      if (op === 'begin') return { id: 'x', kind: 'zip' }
      if (op === 'finish') return { count: 1, download: 'batch.zip' }
      return 'first.mp3'
    },
    update: noop,
  })
  assert(result.canceled)
  assert.deepEqual(calls, ['begin', 'add', 'finish'])
  assert.deepEqual(
    entries.map((row) => row.state),
    ['done', 'ready', 'ready'],
  )
})

test('no false success on ZIP failure or canceled destination pickers', async () => {
  const entries = rows('one.wav', 'two.wav')
  const io = { signal: signal(), update: noop, process: () => new Uint8Array([1]) }
  await assert.rejects(
    convertBatch(entries, options, {
      ...io,
      save(op) {
        if (op === 'begin') return { id: 'x', kind: 'zip' }
        if (op === 'finish') throw Error('Failed download')
        return 'file.mp3'
      },
    }),
    /Failed download/,
  )
  assert.deepEqual(
    entries.map((row) => row.state),
    ['error', 'error'],
  )
  for (const group of [entries, entries.slice(0, 1)]) {
    const calls = []
    const state = await convertBatch(group, options, {
      ...io,
      save(op) {
        calls.push(op)
        return null
      },
    })
    assert(state.canceled)
    assert.deepEqual(calls, group.length === 2 ? ['begin'] : ['single'])
    assert(!group.some((row) => row.state === 'done'))
  }
})

for (const engine of ['chromium', 'firefox']) {
  const executablePath = process.env['CURE8_TEST_' + engine.toUpperCase()]
  test(
    engine + ' converter handles drop and file picker without importing, even through cancel and reopen',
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
            body: `<!doctype html>
        <link rel="stylesheet" href="/style.css">
        <link rel="stylesheet" href="/audio-converter.css">
        <link rel="stylesheet" href="/export-format.css">
        <dialog id="dialog"></dialog>`,
          })
        if (!/^\/[a-z-]+\.(?:js|css)$/.test(path)) return route.abort()
        return route.fulfill({ path: fileURLToPath(new URL('../src' + path, import.meta.url)) })
      })
      await page.goto('https://converter.invalid')
      await page.evaluate(async () => {
        const { openAudioConverter } = await import('/audio-converter.js')
        window.dropCount = 0
        window.calls = []
        window.addEventListener('drop', () => window.dropCount++)
        window.openPanel = () =>
          openAudioConverter({
            modal(title, body) {
              const dialog = document.querySelector('dialog')
              dialog.innerHTML = '<button data-do="dismiss">Close</button>' + body
              dialog.showModal()
            },
            api: {
              browser: true,
              async audioExport(op) {
                window.calls.push(op)
                if (op === 'begin')
                  return new Promise((resolve) => {
                    window.finishPicking = () => resolve({ kind: 'zip', id: 'x' })
                  })
                if (op === 'finish') return { count: 0 }
                throw Error('Unexpected save')
              },
            },
          })
        window.openPanel()
      })
      const summary = page.locator('#converterSummary')
      const queue = page.locator('#converterQueue li')
      await page.setInputFiles('#converterFiles', {
        name: 'same.WAV',
        mimeType: 'audio/wav',
        buffer: Buffer.from(tone()),
      })
      await page.evaluate(() => {
        const dataTransfer = new DataTransfer()
        for (const name of ['keep <b>this.mp3', 'skip.txt']) dataTransfer.items.add(new File(['abc'], name))
        document
          .querySelector('#converterDrop')
          .dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }))
      })
      await queue.nth(1).waitFor()
      assert.equal(await page.evaluate(() => window.dropCount), 0)
      assert.equal(await queue.nth(1).locator('b').textContent(), 'keep <b>this.mp3')
      assert.match(await summary.textContent(), /Skipped 1/)
      await page.selectOption('#convertFormat', 'opus')
      assert(await page.locator('#convertRate').isDisabled())
      assert.equal(await page.locator('#convertRate').inputValue(), '48000')
      assert.match(await page.locator('#converterDestination').textContent(), /ZIP/)
      await page.locator('#converterStart').click()
      assert(await page.locator('#convertFormat').isDisabled())
      await page.keyboard.press('Escape')
      assert(await page.locator('dialog').isVisible())
      await page.evaluate(() => window.finishPicking())
      await page.locator('#converterStart').waitFor()
      assert.deepEqual(await page.evaluate(() => window.calls), ['begin', 'finish'])
      assert.match(await summary.textContent(), /Stopped/)
      await queue.nth(0).locator('button').click()
      assert.equal(await queue.count(), 1)
      assert.doesNotMatch(await page.locator('#converterDestination').textContent(), /ZIP/)
      assert(
        await page.evaluate(
          () =>
            document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth + 1,
        ),
      )
      await page.locator('#converterClear').click()
      assert(await page.locator('#converterStart').isDisabled())
      await page.keyboard.press('Escape')
      await page.locator('dialog').waitFor({ state: 'hidden' })
      await page.evaluate(() => window.openPanel())
      assert.equal(await queue.count(), 0)
      assert.deepEqual(errors, [])
    },
  )
}
