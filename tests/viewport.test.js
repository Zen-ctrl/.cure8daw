import test from 'node:test'
import assert from 'node:assert/strict'
import { visible, ghosts, invalidateRange } from '../src/viewport.js'
import { clip, note, track } from '../src/music.js'

test('seek matches brute force, including held, touching, equal and out-of-order starts', () => {
  for (const length of [0, 23, 256, 257, 4096]) {
    const data = Array.from({ length }, (_, i) =>
      note(52, ((i * 31) % 641) / 8, i === 0 ? 82 : ((i % 5) + 1) / 8),
    )
    for (const sorted of [false, true]) {
      const items = sorted ? data.toSorted((a, b) => a.start - b.start) : data
      for (const from of [0, 1.5, 3, 18, 48, 79, 81, 82, 90]) {
        const to = from + 2
        const expected = items.flatMap((n, i) => (n.start < to && n.start + n.duration > from ? [i] : []))
        assert.deepEqual(visible(items, from, to), expected)
      }
      assert.deepEqual(visible(items, 8, 8), [])
    }
  }
})
test('drag invalidation updates the index and late positions remain editable', () => {
  const arr = Array.from({ length: 22500 }, (_, i) => note(61, i, 0.5))
  assert.deepEqual(visible(arr, 22499, 22500), [22499])
  arr[1].start = 22499
  invalidateRange(arr)
  assert.deepEqual(visible(arr, 22499, 22500), [1, 22499])
})
test('stacked pitches survive the front trim and respect source and destination ends', () => {
  const c = clip('edit', 4, 4, [note(70, 1, 1)]),
    t = track('current', 'piano', 0, [c])
  const other = track('ghost', 'bass', 1, [
    clip('early', 0, 6, [note(55, 1, 7), note(57, 6, 2)]),
    clip('late', 7, 4, [note(60, 0, 3)]),
  ])
  const p = { tracks: [t, other] }
  assert.deepEqual(ghosts(p, t, c, 0, 4), [note(55, 0, 2), note(60, 3, 1)])
  assert.deepEqual(ghosts(p, t, c, 2, 3), [])
})
