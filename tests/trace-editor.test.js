import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { editTraceNote, splitTraceNote } from '../src/trace-editor.js'

const notes = [
  { midi: 59, start: 0, end: 0.25, velocity: 0.4 },
  { midi: 60, start: 0.5, end: 1.25, velocity: 0.7, confidence: 0.91 },
  { midi: 61, start: 1.5, end: 2, velocity: 0.5 },
]
test('Trace gestures preserve note data, duration and neighbors at either boundary', () => {
  const orig = structuredClone(notes)
  const move = (index, dt, dp = 0) => editTraceNote(notes, index, 2, 'move', dt, dp)
  assert.deepEqual(move(1, -2, 2.3), { ...notes[1], start: 0.25, end: 1, midi: 62 })
  assert.deepEqual(move(1, 2, -200), { ...notes[1], start: 0.75, end: 1.5, midi: 0 })
  assert.equal(move(0, -100, 200).midi, 127)
  assert.equal(move(0, -1).start, 0)
  assert.equal(move(2, 3).end, 2)
  assert.deepEqual(notes, orig)
})

test('Trace trim and split keep at least 30 ms and never mutate the original', () => {
  const trim = (mode, dt) => editTraceNote(notes, 1, 2, mode, dt, 1)
  assert.deepEqual(trim('start', -8), { ...notes[1], start: 0.25 })
  assert.deepEqual(trim('start', 8), { ...notes[1], start: 1.22 })
  assert.deepEqual(trim('end', -8), { ...notes[1], end: 0.53 })
  assert.deepEqual(trim('end', 8), { ...notes[1], end: 1.5 })
  const split = splitTraceNote(notes, 1, 0.502)
  assert.equal(split.length, 4)
  assert.deepEqual(split[1], { ...notes[1], end: 0.53 })
  assert.deepEqual(split[2], { ...notes[1], start: 0.53 })
  assert.equal(splitTraceNote(split, 1, 0.52), split)
  assert.equal(splitTraceNote(notes, 1, NaN), notes)
  assert.equal(notes[1].end, 1.25)
})

for (const engine of ['chromium', 'firefox']) {
  const executablePath = process.env['CURE8_TEST_' + engine.toUpperCase()]
  test(
    engine + ' Trace gestures, keyboard, scrub, zoom and disposal',
    { skip: !executablePath, timeout: 45000 },
    async (t) => {
      const browser = await createRequire(import.meta.url)('playwright-core')[engine].launch({
        executablePath,
        headless: true,
        args: engine === 'chromium' ? ['--mute-audio'] : [],
      })
      t.after(() => browser.close())
      const page = await browser.newPage({ viewport: { width: 980, height: 480 }, deviceScaleFactor: 2 })
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.route('**/*', (route) => {
        const path = new URL(route.request().url()).pathname
        if (path === '/')
          return route.fulfill({
            contentType: 'text/html',
            body: `<!doctype html>
      <link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/trace-editor.css">
      <div id="plot" style="height:307px;width:90vw"></div>`,
          })
        if (!/^\/[a-z0-9-]+\.(?:js|css)$/.test(path)) return route.abort()
        return route.fulfill({ path: fileURLToPath(new URL('../src' + path, import.meta.url)) })
      })
      await page.goto('https://trace.invalid/')
      await page.evaluate(async (notes) => {
        const { mountTraceEditor } = await import('/trace-editor.js')
        const state = (window.state = { notes, index: -1, changes: 0, time: null })
        const editor = (window.editor = mountTraceEditor(document.getElementById('plot'), {
          duration: 2,
          notes,
          trace: [
            { time: 0, pitch: 59 },
            { time: 0.1, pitch: null },
            { time: 0.62, pitch: 60.2 },
            { time: 0.68, pitch: 60.1 },
          ],
          peaks: Float32Array.of(0.1, 0.6, 0.2, 0.5),
          onSelect(index) {
            state.index = index
            editor.update(state.notes, index)
          },
          onSeek(time) {
            state.time = time
          },
          onChange(next, index) {
            state.changes++
            state.notes = next
            state.index = index
            editor.update(next, index)
          },
        }))
      }, notes)
      const canvas = page.locator('#plot canvas')
      const get = () => page.evaluate(() => window.state)
      const { x, y, width, height } = await canvas.boundingBox()
      // 225 px of pitch lanes, nine rows centered on C4.
      const px = (time) => x + 44 + ((width - 44) * time) / 2
      const center = y + 20 + (height - 48) / 2
      const drag = async (x1, x2, dy = 0, cancel = false) => {
        await page.mouse.move(x1, center)
        await page.mouse.down()
        await page.mouse.move(x2, center + dy, { steps: 4 })
        if (cancel) await page.keyboard.press('Escape')
        await page.mouse.up()
      }
      await drag(px(0.8), px(0.94), -25)
      let state = await get()
      assert.equal(state.index, 1)
      assert.equal(state.changes, 1)
      assert.equal(state.notes[1].midi, 61)
      assert.ok(Math.abs(state.notes[1].start - 0.64) < 0.01)
      await canvas.press('ArrowDown')
      await canvas.press('Shift+ArrowLeft')
      await drag(px(0.63) + 3, px(0.72))
      state = await get()
      assert.ok(Math.abs(state.notes[1].start - 0.71) < 0.02)
      assert.equal(state.notes[1].midi, 60)
      assert.equal(state.changes, 4)
      await drag(px(1), px(0.9), 25, true)
      assert.equal((await get()).changes, 4)
      await page.mouse.dblclick(px(1), center)
      state = await get()
      assert.equal(state.notes.length, 4)
      assert.equal(state.index, 2)
      assert.equal(state.notes[1].end, state.notes[2].start)
      await canvas.press('ArrowLeft')
      assert.equal((await get()).index, 1)
      await page.getByRole('button', { name: 'Zoom in' }).click()
      assert.equal(await page.getByRole('button', { name: 'Zoom out' }).isEnabled(), true)
      await page.mouse.click(px(1.8), y + height - 10)
      assert.ok(Math.abs((await get()).time - 1.8) < 0.01)
      await page.getByRole('button', { name: 'Fit all notes' }).click()
      assert.ok(await page.getByRole('button', { name: 'Zoom out' }).isDisabled())
      await page.setViewportSize({ width: 360, height: 480 })
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      assert.ok(await page.locator('.traceEditor').evaluate((el) => el.scrollWidth <= el.clientWidth))
      await page.evaluate(() => window.editor.destroy())
      assert.equal(await canvas.count(), 0)
      assert.deepEqual(errors, [])
    },
  )
}
