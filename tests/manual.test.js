import test from 'node:test'
import assert from 'node:assert/strict'
import { editions, book, reference, safeActions, wantsHelp } from '../src/manual/index.js'
import { makeRequest } from '../src/assistant.js'

test('manual includes distinct, safe, edition-specific walkthroughs for all 14 combinations', () => {
  const profiles = editions()
  assert.equal(new Set(profiles.map((p) => p.id)).size, 14)
  for (const p of profiles) {
    const manual = book(p)
    assert.ok(manual.guides.length >= 130)
    const ids = new Set()
    for (const g of manual.guides) {
      assert.ok(!ids.has(g.id) && /^[a-z0-9-]+$/.test(g.id), g.id)
      ids.add(g.id)
      assert.ok(!g.action || safeActions.has(g.action), g.id)
      assert.ok(g.steps.length && g.steps.every((t) => typeof t === 'string' && t.trim()))
    }
    assert.equal(ids.has('cli'), !p.browser)
    const all = reference(manual, 'how do I select all clips').topics[0]
    assert.equal(all.id, 'selection-all')
    assert.ok(all.steps.join(' ').includes(p.mod + '+A'))
    assert.equal(reference(manual, 'select all notes').topics[0].id, 'selection-notes')
    assert.equal(reference(manual, 'scale lock').topics[0].id, 'lock-scale')
    const update = reference(manual, 'update').topics[0]
    assert.ok(update.title.includes(p.label))
  }
})
test('manual answers are read only and reach both local and connected models', () => {
  const prompt = 'How do I select all clips?'
  const manual = reference(book(editions()[0]), prompt)
  assert.ok(wantsHelp(prompt))
  assert.ok(!wantsHelp('Add a track'))
  const args = { prompt, edit: false, context: { manual }, tools: {} }
  for (const mode of ['file', 'bundled', 'server', 'harness']) {
    const { body } = makeRequest({ mode }, args)
    assert.ok(JSON.stringify(body).includes('selection-all'))
    assert.equal(body.response_format, undefined)
    if (mode === 'harness') assert.equal(body.mode, 'ask')
  }
})
