import test from 'node:test'
import assert from 'node:assert/strict'
import { historyLimits, historyDefaults, syncHistory, historySize } from '../src/history-budget.js'

const frame = (label, notes = []) => ({ label, p: { tracks: [{ clips: [{ notes }] }] } })
test('Undo and redo share one budget but never affect other tabs', () => {
  const history = Array.from({ length: 50 }, (_, i) => frame(String(i)))
  const u = history.slice(0, 25),
    r = history.slice(25).reverse(),
    other = history.slice()
  const limits = historyLimits({ steps: 10, mb: 16 })
  assert.equal(syncHistory(u, r, limits).dropped, 40)
  assert.equal(u.at(-1).label, '24')
  assert.equal(r.at(-1).label, '25')
  assert.equal(syncHistory(other, [], historyDefaults).steps, 50)
  const bytes = syncHistory(u, r, limits).bytes
  r.push(u.pop())
  assert.equal(syncHistory(u, r, limits).bytes, bytes)
  r.length = 0
  assert(syncHistory(u, r, limits).bytes < bytes)
})
test('Large projects count shared MIDI once, evict oldest states, and keep a single oversized undo', () => {
  const a = Array(120000),
    b = Array(120000)
  const u = [frame('a', a), frame('b', a)]
  const limits = historyLimits({ mb: 16 })
  const first = syncHistory(u, [], limits)
  assert.equal(first.steps, 2)
  assert(first.bytes < 16 * 1048576)
  u.push(frame('c', b))
  assert.equal(syncHistory(u, [], limits).dropped, 2)
  assert.equal(u.at(-1).label, 'c')
  u.push(frame('d', Array(200000)))
  assert(syncHistory(u, [], limits).oversized)
  assert.equal(u.length, 1)
  u.length = 0
  assert.equal(syncHistory(u, [], limits).bytes, 0)
})
test('Broken preferences fall back to safe limits', () => {
  assert.deepEqual(historyLimits({ steps: NaN, mb: 9000 }), historyDefaults)
  assert.deepEqual(historyLimits(null), historyDefaults)
  assert.equal(historySize(0), '0 MB')
  assert.equal(historySize(128000), '125 KB')
})
