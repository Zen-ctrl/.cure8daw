// Each tab owns an undo stack and a redo stack. Both share the same budget.
// Count shared immutable MIDI buffers once. Audio buffers belong to the media
// cache and are not copied into history. Estimates are independent of JS engine.
export const historyDefaults = Object.freeze({ steps: 240, mb: 128 })
const storageKey = 'cure8.history.v1'
export function historyLimits(raw = {}) {
  const integer = (n, low, high, fallback) => (Number.isInteger(n) && n >= low && n <= high ? n : fallback)
  return {
    steps: integer(raw?.steps, 10, 2000, historyDefaults.steps),
    mb: integer(raw?.mb, 16, 2048, historyDefaults.mb),
  }
}
export function readHistoryLimits() {
  try {
    return historyLimits(JSON.parse(localStorage.getItem(storageKey)))
  } catch {
    return { ...historyDefaults }
  }
}
export function saveHistoryLimits(next) {
  const limits = historyLimits(next)
  localStorage.setItem(storageKey, JSON.stringify(limits))
  return limits
}

const ledgers = new WeakMap()
function account(book, snap, direction) {
  const p = snap.p
  let overhead = 1024 + (p.name?.length || 0) * 2 + (snap.label?.length || 0) * 2
  for (const t of p.tracks) {
    overhead += 896 + (t.name?.length || 0) * 2
    for (const c of t.clips) {
      overhead += 512 + (c.name?.length || 0) * 2
      const notes = c.notes
      if (!notes?.length) continue
      const before = book.notes.get(notes) || 0
      const after = before + direction
      if (!before || !after) book.bytes += direction * (48 + notes.length * 96)
      if (after) book.notes.set(notes, after)
      else book.notes.delete(notes)
    }
  }
  book.bytes += overhead * direction
}
// The hot path touches only the new or evicted frames, regardless of depth.
export function syncHistory(undo, redo, limits) {
  let book = ledgers.get(undo)
  if (!book) {
    book = { bytes: 0, notes: new WeakMap(), frames: new Set() }
    ledgers.set(undo, book)
  }
  const keep = new Set([...undo, ...redo])
  for (const snap of book.frames) if (!keep.has(snap)) account(book, snap, -1)
  for (const snap of keep) if (!book.frames.has(snap)) account(book, snap, 1)
  book.frames = keep
  let dropped = 0
  // Keep the nearest reversible edit even if a single very large edit exceeds
  // the estimate. Never strand a newer redo behind a discarded prerequisite.
  while (keep.size > 1 && (keep.size > limits.steps || book.bytes > limits.mb * 1048576)) {
    const snap = (undo.length >= redo.length ? undo : redo).shift()
    account(book, snap, -1)
    keep.delete(snap)
    dropped++
  }
  return { bytes: book.bytes, steps: keep.size, dropped, oversized: book.bytes > limits.mb * 1048576 }
}
export function historySize(bytes) {
  if (!bytes) return '0 MB'
  if (bytes < 1048576) return Math.ceil(bytes / 1024) + ' KB'
  return (bytes / 1048576).toFixed(1) + ' MB'
}
