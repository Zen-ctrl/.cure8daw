// Source order matters for overlapping clips and for note IDs. Seek past every
// interval known to end before the window, including for unsorted MIDI takes.
const cache = new WeakMap()
const blockSize = 256
function build(items) {
  const order = items.map((_, i) => i)
  let sorted = true
  for (let i = 1; i < items.length; i++)
    if (items[i].start < items[i - 1].start) {
      sorted = false
      break
    }
  if (!sorted) order.sort((i, j) => items[i].start - items[j].start)
  const ends = new Float64Array(Math.ceil(order.length / blockSize))
  const maxThrough = new Float64Array(ends.length)
  let max = -Infinity
  for (let k = 0; k < order.length; k++) {
    const item = items[order[k]]
    const b = Math.floor(k / blockSize),
      end = item.start + item.duration
    ends[b] = Math.max(ends[b], end)
    maxThrough[b] = max = Math.max(max, end)
  }
  return { order, ends, maxThrough, sorted }
}
export function visible(items, from, to, indexes = cache) {
  const out = []
  if (!(to > from)) return out
  if (items.length < blockSize) {
    for (let i = 0; i < items.length; i++) {
      const o = items[i]
      if (o.start < to && o.start + o.duration > from) out.push(i)
    }
    return out
  }
  let index = indexes.get(items)
  if (!index) {
    index = build(items)
    indexes.set(items, index)
  }
  const { order, ends, maxThrough, sorted } = index
  let lo = 0,
    hi = ends.length
  while (lo < hi) {
    const mid = (hi + lo) >>> 1
    if (maxThrough[mid] <= from) lo = mid + 1
    else hi = mid
  }
  blocks: for (let b = lo; b < ends.length; b++) {
    if (ends[b] <= from) continue
    const stop = Math.min(order.length, (b + 1) * blockSize)
    for (let k = b * blockSize; k < stop; k++) {
      const i = order[k],
        o = items[i]
      if (o.start >= to) break blocks
      if (o.start + o.duration > from) out.push(i)
    }
  }
  return sorted ? out : out.sort((a, b) => a - b)
}
export function invalidateRange(items) {
  cache.delete(items)
}

// Stacked view is bounded by both clip trims. Show notes already sounding
// across the left edge, but never draw a tail beyond its source clip.
export function ghosts(p, t, c, from, to, limit = 5000) {
  const out = []
  for (const track of p.tracks) {
    if (track === t) continue
    for (const k of track.clips) {
      const shift = k.start - c.start,
        end = Math.min(c.duration, shift + k.duration)
      if (shift >= to || end <= from) continue
      for (const i of visible(k.notes, Math.max(0, from - shift), Math.min(to, end) - shift)) {
        const n = k.notes[i],
          pos = shift + n.start,
          start = Math.max(0, pos)
        const duration = Math.min(end, pos + n.duration) - start
        if (duration > 0) out.push({ ...n, start, duration })
        if (out.length >= limit) return out
      }
    }
  }
  return out
}
