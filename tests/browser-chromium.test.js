// Install playwright-core as an optional testing tool.
// CURE8_TEST_CHROMIUM points to Chrome for Testing, Brave or Edge.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, readFile, rm, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unpack } from '../src/files.js'

// Always exercise the current renderer. A developer's last packaged build
// may be several releases behind or rebuilding in parallel with this test.
async function launchStudio(t, chromium) {
  const { editor, manifest } = await import('../browser-studio/build.mjs')
  const files = await editor()
  files.set('manifest.json', JSON.stringify(manifest('chromium')))
  const root = await mkdtemp(join(tmpdir(), 'cure8-browser-test-'))
  let context
  t.after(async () => {
    try {
      await context?.close()
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 3 })
    }
  })
  for (const [path, data] of files) {
    const file = join(root, path)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, data)
  }
  context = await chromium.launchPersistentContext('', {
    executablePath,
    headless: true,
    acceptDownloads: true,
    args: [
      '--disable-extensions-except=' + root,
      '--load-extension=' + root,
      '--mute-audio',
      '--disable-background-networking',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
    ],
  })
  return context
}

function melody() {
  const rate = 44100
  const bytes = Buffer.alloc(44 + 4 * rate)
  bytes.write('RIFF')
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(rate, 24)
  bytes.writeUInt32LE(rate * 2, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(bytes.length - 44, 40)
  for (let i = 0; i < rate * 2; i++) {
    const hz = [220, 330, 440, 330][Math.floor((i * 2) / rate)]
    if (i % (rate / 2) < rate * 0.45)
      bytes.writeInt16LE(8000 * Math.sin((2 * Math.PI * hz * i) / rate), 44 + i * 2)
  }
  return bytes
}

const executablePath = process.env.CURE8_TEST_CHROMIUM
test(
  'Chromium studio plays, edits, transcribes, exports and recovers offline',
  {
    skip: !executablePath,
    timeout: 120000,
  },
  async (t) => {
    const { chromium } = createRequire(import.meta.url)('playwright-core')
    const context = await launchStudio(t, chromium)
    const errors = []
    context.on('page', (page) => {
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('request', (r) => {
        if (/^https?:/.test(r.url())) errors.push(r.url())
      })
    })
    const launcher = (worker) => worker.url().endsWith('/browser-studio/launch.js')
    const worker =
      context.serviceWorkers().find(launcher) ||
      (await context.waitForEvent('serviceworker', { predicate: launcher, timeout: 15000 }))
    const [page] = await Promise.all([context.waitForEvent('page'), worker.evaluate(() => openStudio())])
    page.setDefaultTimeout(15000)
    const click = (selector) => page.locator(selector).first().click()
    const action = (name) => click('[data-do="' + name + '"]')
    const visible = (selector) => page.locator(selector).first().waitFor({ state: 'visible' })
    const pick = async (selector, file) => {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), click(selector)])
      await chooser.setFiles(file)
    }
    const save = async (selector, magic) => {
      const [download] = await Promise.all([page.waitForEvent('download'), click(selector)])
      const bytes = await readFile(await download.path())
      assert.equal(bytes.subarray(0, magic.length).toString(), magic)
      return bytes
    }
    await visible('#transport [data-do=play]')
    await worker.evaluate(() => openStudio())
    assert.equal(context.pages().filter((p) => p.url() === page.url()).length, 1)
    await action('play')
    await page.waitForFunction(() => document.querySelector('#beat').textContent !== '1.1.1')
    await action('stop')
    await action('tabScore')
    await visible('.musicSystem svg')
    await action('tabTheory')
    await action('tabClip')
    await page.fill('#prompt', 'Set tempo to 110 BPM')
    await page.press('#prompt', 'Enter')
    await action('apply')
    await page.waitForFunction(() => document.querySelector('#bpm').value === '110')
    await click('#themeButton')
    await visible('#themeStudio')
    await page.keyboard.press('Escape')
    const snapshot = async () => unpack(await save('#webButton', 'CURE8DAW'))
    const { project: before } = await snapshot()
    const checkInstrument = async (name, compact = false) => {
      const source = await page.inputValue('#bankSource')
      assert.notEqual(source, '', 'An existing MIDI track should be selected')
      const index = Number(source)
      const depth = page.locator('#bankBits')
      assert.equal(await depth.inputValue(), '24')
      if (compact) await depth.selectOption('16')
      const bits = compact ? 16 : 24
      await click('#bankPlay')
      await page.waitForFunction(() => document.querySelector('#bankPlay').textContent === 'Stop')
      await click('#bankPlay')
      await page.waitForFunction(() => document.querySelector('#bankPlay').textContent === 'Audition')
      await click('#bankPrint')
      await page.waitForFunction(() => !document.querySelector('#dialog').open)
      const { project, media } = await snapshot()
      assert.equal(project.tracks.length, before.tracks.length + 1)
      assert.equal(project.tracks[index].mute, true)
      assert.deepEqual(project.tracks[index].clips, before.tracks[index].clips)
      const lane = project.tracks.at(-1)
      assert.equal(lane.name, name)
      assert.equal(lane.instrument, 'audio')
      assert.equal(media.size, 1)
      const bytes = media.get(lane.clips[0].audioId)
      assert.equal(bytes.subarray(0, 4).toString(), 'RIFF')
      assert.equal(bytes.readUInt16LE(22), 2)
      assert.equal(bytes.readUInt32LE(24), 44100)
      assert.equal(bytes.readUInt16LE(34), bits)
      assert.ok(bytes.subarray(100).some((v) => v !== 0))
      await page.keyboard.press('Control+z')
      const restored = await snapshot()
      assert.deepEqual(restored.project.tracks, before.tracks)
      assert.equal(restored.media.size, 0)
    }
    await click('#extensionsButton')
    await visible('[data-ex=run]')
    const tools = page.locator('.exCard[data-ex=run]')
    assert.equal(await tools.count(), 8)
    for (let index = 0; index < 8; index++) {
      await tools.nth(index).click()
      await click('[data-ex=preview]')
      await visible('[data-ex=apply]:enabled')
      assert.ok(await page.locator('#exPreview li').count())
      await click('[data-ex=back]')
    }
    await visible('[data-ex=circuit]')
    await visible('[data-ex=atelier]')
    await click('[data-ex=atelier]')
    await visible('#soundBank')
    assert.equal(await page.locator('[data-sound]').count(), 20)
    await click('[data-sound="5"]')
    const voice = await page.innerText('[data-sound="5"] span')
    await checkInstrument('Atelier · ' + voice)
    await click('#extensionsButton')
    await click('[data-ex=circuit]')
    await visible('[data-circuit=sample]')
    const panels = page.locator('[data-circuit-model]')
    assert.equal(await panels.count(), 20)
    await panels.nth(3).click()
    const title = await page.innerText('.ctDetails .ctHeadline strong')
    await click('[data-circuit=sample]')
    await page.setInputFiles('#bankFile', { name: 'sample.wav', mimeType: 'audio/wav', buffer: melody() })
    await page.waitForFunction(() => document.querySelector('#bankStatus').textContent.includes('Ready'))
    await page.selectOption('#bankRoot', '57')
    await checkInstrument('Circuit · ' + title, true)
    await click('#extensionsButton')
    await click('[data-ex=run][data-id=answer-back]')
    await click('[data-ex=remove]')
    await click('[data-ex=confirm]')
    await visible('[data-ex=restore]')
    await page.keyboard.press('Escape')
    await click('#extensionsButton')
    await visible('[data-ex=restore]')
    assert.equal(await page.locator('.exCard[data-ex=run]').count(), 7)
    await click('[data-ex=restore]')
    await page.waitForFunction(() => document.querySelectorAll('.exCard[data-ex=run]').length === 8)
    await click('[data-ex=run][data-id=answer-back]')
    await click('[data-ex=remove]')
    await click('[data-ex=confirm]')
    await visible('[data-ex=restore]')
    await click('[data-ex=tab][data-id=discover]')
    await click('[data-ex=review][data-id=answer-back]')
    await click('[data-ex=install]')
    await visible('[data-ex=toggle]')
    await page.keyboard.press('Escape')
    await action('new')
    await visible('.projectTab:nth-child(2)')
    await click('#micButton')
    await page.check('input[value=sketch]', { force: true })
    await pick('[data-do=takeImport]', { name: 'melody.wav', mimeType: 'audio/wav', buffer: melody() })
    await visible('#takeReview')
    assert.match(await page.innerText('#takeReview'), /Melody/)
    await page.keyboard.press('Escape')
    await action('export')
    const midi = await save('#menu [data-do=mid]', 'MThd')
    assert.ok(midi.length > 40)
    await action('export')
    const audio = await save('#menu [data-do=wav]', 'RIFF')
    assert.ok(audio.subarray(100).some((x) => x !== 0))
    const project = await save('#webButton', 'CURE8DAW')
    await pick('#labButton', { name: 'session.cure8', mimeType: 'application/octet-stream', buffer: project })
    await visible('.projectTab:nth-child(3)')
    await click('#pairButton')
    await visible('#peerPane')
    await click('#pairButton')
    await click('.brand')
    await action('recover')
    await click('[data-do^="recoverDoc:"]')
    await visible('.projectTab:nth-child(4)')
    // Select an actual directory. Both a bundle and a standalone DLL should
    // appear for reference, with no executable files inside the download.
    const folder = await mkdtemp(join(tmpdir(), 'cure8-test-'))
    const sample = {
      'Shoreline.als': 'Ableton fixture',
      'Bridge.wav': melody(),
      'Night drive.cure8': project,
      'Reprise.mid': midi,
      'Glass keys.dll': 'DLL fixture',
      'Studio.vst3/Inside.wav': 'Plug-in package fixture',
      'Old mix.logicx/Alternate.wav': 'Logic package fixture',
    }
    await mkdir(join(folder, 'Studio.vst3'))
    await mkdir(join(folder, 'Old mix.logicx'))
    for (const [name, data] of Object.entries(sample)) await writeFile(join(folder, name), data)
    t.after(async () => {
      for (const name of Object.keys(sample)) await unlink(join(folder, name))
      for (const name of ['Studio.vst3', 'Old mix.logicx', '']) await rmdir(join(folder, name))
    })
    await click('#libraryButton')
    await pick('[data-lib=pick]', folder)
    await page.waitForFunction(() => document.querySelectorAll('#libRows .libRow').length === 7)
    assert.equal(await page.locator('#libRows [data-item]:disabled').count(), 3)
    if (process.env.CURE8_LIBRARY_PREVIEW === '1') {
      await page.screenshot({
        path: fileURLToPath(new URL('../build-cache/browser-library.png', import.meta.url)),
      })
    }
    await click('#libOrganize')
    const grouped = await save('[data-lib=copy]', 'PK')
    assert(grouped.includes(Buffer.from('CURE8/Night drive.cure8')))
    assert(grouped.includes(Buffer.from('Audio/Bridge.wav')))
    assert(!grouped.includes(Buffer.from('DLL fixture')))
    assert(!grouped.includes(Buffer.from('package fixture')))
    await page.fill('#libQuery', 'night drive')
    assert.equal(await page.locator('#libRows .libRow').count(), 1)
    await click('#libRows [data-item]')
    await visible('.projectTab:nth-child(5)')
    assert.deepEqual(errors, [])
  },
)
