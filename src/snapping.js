// Arrangement, piano roll and transfers all use quarter-note beats.
export const gridSteps = [
  [4, '1 bar'],
  [2, '1/2'],
  [1, '1/4'],
  [0.5, '1/8'],
  [0.25, '1/16'],
  [0.125, '1/32'],
  [0.0625, '1/64'],
  [2 / 3, '1/4 T'],
  [1 / 3, '1/8 T'],
  [1 / 6, '1/16 T'],
  [1 / 12, '1/32 T'],
]

// Snap absolute positions. Quantizing a drag delta would leave an imported,
// off-grid clip off the grid even after dragging it through several bars.
export function snapBeat(
  value,
  state,
  { px = state.px, alt = false, edges = [], exclude, duration = 0, min = 0, max = 1e7 } = {},
) {
  const bound = (v) => Math.max(min, Math.min(v, max))
  const raw = Number.isFinite(value) ? bound(value) : min
  // Keep an exact trim at the available recording boundary reachable.
  if (raw === min || raw === max || alt || state.snapMode === 'off') return raw
  const step = state.grid
  if (!Number.isFinite(step) || !(step > 0)) return raw
  const grid = Math.round(raw / step) * step
  if (state.snapMode !== 'smart' || !(px > 0) || !Number.isFinite(px)) return bound(grid)

  // The smart magnet stays seven screen pixels wide at every zoom. A
  // length lets the user line up either end without changing that length.
  const length = Number.isFinite(duration) && duration > 0 ? duration : 0
  let best = raw
  let distance = Infinity
  function consider(at) {
    if (at < min || at > max) return
    const d = Math.abs(at - raw)
    if (d < distance && d * px <= 7 + 1e-8) {
      distance = d
      best = at
    }
  }
  consider(grid)
  if (length) consider(Math.round((raw + length) / step) * step - length)
  for (const edge of edges) {
    if (distance === 0) break
    if (edge === exclude || edge == null) continue
    if (typeof edge === 'number') {
      consider(edge)
      if (length) consider(edge - length)
    } else {
      // Accept a track's clips or a clip's notes directly. Avoid allocating
      // an expanded list of start and end positions on each pointer move.
      const end = edge.start + edge.duration
      consider(end)
      if (length) consider(edge.start - length)
      consider(edge.start)
      if (length) consider(end - length)
    }
  }
  return best
}

// A recording retains seconds across tempos, while a MIDI clip retains beats.
// Use the receiving length when snapping a copied clip's trailing edge.
export function transferDuration(state, clip, sourceBpm) {
  return (clip.audioId || clip.offline) && sourceBpm !== state.p.bpm
    ? (clip.duration * state.p.bpm) / sourceBpm
    : clip.duration
}
export function transferBeat(value, state, index, clip, sourceBpm, alt = false) {
  return snapBeat(value, state, {
    duration: transferDuration(state, clip, sourceBpm),
    edges: state.p.tracks[index]?.clips,
    alt,
  })
}

// Pin previews to the same snapped beat as the final insert. Keep these out of
// the virtualized rows, whose DOM children are all expected to be real clips.
export function showLanding(id, panel, row, state, beat, { duration = 0, label } = {}) {
  const bounds = panel.getBoundingClientRect()
  const ticks = panel.querySelector('#ticks,#peerTicks').getBoundingClientRect()
  const rect = row?.getBoundingClientRect() ?? bounds
  const start = ticks.left + beat * state.px
  const left = Math.max(panel.querySelector('.corner').getBoundingClientRect().right, start)
  const top = Math.max(ticks.bottom, rect.top) + 2
  const width = Math.min(bounds.right, start + Math.max(2, duration * state.px)) - left
  const height = Math.min(bounds.bottom, rect.bottom) - top - 2
  let el = document.getElementById(id)
  if (!(width > 0 && height > 0)) return el?.remove()
  if (!el) {
    el = document.createElement('div')
    el.id = id
    el.className = 'landingGuide'
    if (label) el.append(document.createElement('span'))
    document.body.append(el)
  }
  if (el.firstChild) el.firstChild.textContent = label
  Object.assign(el.style, { left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px' })
}
