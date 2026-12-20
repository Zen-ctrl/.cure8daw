import { createRequire } from 'node:module'
import { readFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { instruments } from '../palette.js'
import { unpackProject } from '../../browser-studio/files-codec.js'

const { chromium } = createRequire(import.meta.url)('playwright-core')
const root = fileURLToPath(new URL('../../build-cache/atelier-web/chromium', import.meta.url))
const output = resolve(root, '../checks', process.env.ATELIER_CHECK_NAME || 'chromium')
await mkdir(output, { recursive: true })
const context = await chromium.launchPersistentContext('', {
  executablePath: process.env.CURE8_TEST_CHROMIUM,
  viewport: { width: 1360, height: 900 },
  headless: true,
  acceptDownloads: true,
  args: [
    '--mute-audio',
    '--disable-background-networking',
    '--load-extension=' + root,
    '--disable-extensions-except=' + root,
  ],
})
const errors = []
let page
try {
  context.on('page', (p) => {
    if (p.url() && !p.url().startsWith('chrome-extension:')) return
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 200))
    })
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url())
    })
  })
  const match = (w) => w.url().endsWith('/browser-studio/launch.js')
  const w =
    context.serviceWorkers().find(match) ||
    (await context.waitForEvent('serviceworker', { predicate: match, timeout: 10000 }))
  ;[page] = await Promise.all([
    context.waitForEvent('page', { timeout: 12000 }),
    w.evaluate(() => openStudio()),
  ])
  page.setDefaultTimeout(7500)
  const click = (s) => page.locator(s).first().click()
  const shot = (name) => page.screenshot({ path: resolve(output, name + '.png'), fullPage: true })
  const text = (s) => page.locator(s).innerText()
  await page.waitForSelector('nav button')
  await w.evaluate(() => openStudio())
  assert.equal(context.pages().filter((p) => p.url() === page.url()).length, 1)
  assert.equal(await page.locator('nav button').count(), 20)
  await shot('atelier')
  await click('#play')
  await page.waitForFunction(() => document.querySelector('#play').textContent.includes('Stop'))
  const tick = () => page.locator('.count.now').getAttribute('data-tick')
  await page.waitForSelector('.count.now')
  await page.waitForFunction(() => Number(document.querySelector('#level').getAttribute('aria-valuenow')) > 3)
  const start = await tick()
  await page.waitForTimeout(350)
  assert.notEqual(start, await tick())
  await click('#play')
  await page.keyboard.down('a')
  assert.equal(await page.locator('#keyboard .on').count(), 1)
  await page.keyboard.up('a')
  assert.equal(await page.locator('#keyboard .on').count(), 0)
  await click('#up')
  assert.equal(await text('#octave'), 'C4')
  await click('#down')
  await page.selectOption('#key', '3')
  assert.equal(await text('#octave'), 'D♯3')
  await page.selectOption('#key', '0')
  for (const sound of instruments) {
    await click('nav [data-id="' + sound.id + '"]')
    assert.equal(await text('h1'), sound.name)
    await page.waitForFunction(() => document.querySelector('#cover').naturalWidth > 0)
    assert.equal(await page.locator('#grid button').count(), 128)
    if (sound.index === 19) await shot('kit')
  }
  await page.fill('#search', 'Prism')
  assert.equal(await page.locator('nav button').count(), 1)
  await click('nav button')
  await click('#clear')
  await click('#grid button')
  await page.fill('#bpm', '124')
  await page.press('#bpm', 'Tab')
  await page.reload()
  await page.waitForSelector('nav button')
  assert.equal(await text('h1'), 'Prism')
  assert.equal(await page.locator('#grid button[aria-pressed=true]').count(), 1)
  assert.equal(await page.inputValue('#bpm'), '124')
  await click('#restore')
  assert.equal(await page.locator('#grid button[aria-pressed=true]').count(), 7)
  const get = async (ext) => {
    await click('#export')
    const [d] = await Promise.all([page.waitForEvent('download'), click('[data-save=' + ext + ']')])
    assert.ok(d.suggestedFilename().endsWith('.' + ext))
    return readFile(await d.path())
  }
  const audio = await get('wav')
  assert.equal(audio.subarray(0, 4).toString(), 'RIFF')
  assert(audio.subarray(200).some((v) => v !== 0))
  assert.equal((await get('mid')).subarray(0, 4).toString(), 'MThd')
  const { project, media } = await unpackProject(new Blob([await get('cure8')]))
  assert.equal(project.bpm, 124)
  assert.equal(project.tracks[1].clips[0].notes.length, 7)
  assert.deepEqual(Buffer.from(await media.get(project.tracks[0].clips[0].audioId).arrayBuffer()), audio)
  for (const width of [1024, 768, 390]) {
    await page.setViewportSize({ width, height: 760 })
    await shot('layout-' + width)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS · toolbar reuse, playback clock, keys, presets, edits, reload, layouts, file exports and no network calls',
  )
} catch (e) {
  console.error(
    'Errors',
    errors,
    await page
      ?.locator('#status')
      .innerText()
      .catch(() => ''),
  )
  throw e
} finally {
  await context.close()
}
