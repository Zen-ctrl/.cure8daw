import { keyHint } from './key-hints.js'
import { gridSteps, snapBeat } from './snapping.js'
import { overlapPairs, syncFades, crossfade } from './fades.js'
import { visible } from './viewport.js'

export const resolutions = (step) =>
  gridSteps
    .map(([q, label]) => `<option value="${q}" ${q === step ? 'selected' : ''}>${label}</option>`)
    .join('')
export const displayStep = (step, px) => {
  // Thin out lines only. Timing stays precise at every zoom level.
  let stride = step * px
  if (!Number.isFinite(stride) || stride <= 0) return 0
  while (stride < 5) stride *= 2
  return stride
}
export const modeNames = { grid: 'Grid', smart: 'Smart', off: 'Free' }
export const overlapNames = { power: 'Crossfade', linear: 'Linear fade', layer: 'Layer', avoid: 'Avoid' }
export function toolbar(s, icon) {
  const el = document.querySelector('#editBar')
  const selected = s.p.tracks[s.t],
    c = selected?.clips[s.c]
  const mode = s.snapMode || 'grid',
    overlap = s.overlapMode || 'power'
  const opts = (list, key) =>
    Object.entries(list)
      .map(([v, name]) => `<option value="${v}" ${v === key ? 'selected' : ''}>${name}</option>`)
      .join('')
  el.innerHTML = `<div class="snap-set">
    <button data-do="snapToggle" aria-pressed="${mode !== 'off'}" title="${keyHint('Toggle time snapping · Ctrl+G. Hold Alt to move freely.')}">${icon('Magnet')}<span>Snap</span></button>
    <select id="snapMode" aria-label="Time snapping" title="Grid aligns every move. Smart attracts nearby beats and clip edges. Free follows your pointer.">${opts(modeNames, mode)}</select>
    <select id="snapSize" aria-label="Snap interval" title="Grid spacing · T means triplets">${resolutions(s.grid)}</select>
    </div><div class="vline"></div>
    <label class="overlap-label" for="overlapMode">${icon('Layers2')} <span>Overlap</span></label>
    <select id="overlapMode" aria-label="Overlapping clips" title="Crossfade blends clips. Layer plays both together. Avoid returns a colliding clip to its old position.">${opts(overlapNames, overlap)}</select>
    <button id="fadeButton" data-do="fades" ${!c || selected.frozen ? 'disabled' : ''} title="${selected?.frozen ? 'Unfreeze to edit fades' : c ? keyHint('Edit clip fades · Ctrl+Shift+F') : 'Select a clip first'}">${icon('ChartSpline')} Fades</button>
    <span class="push"></span><div class="stockTools">
    <button data-do="drumMachine" title="Drum machine · Step sequencer">${icon('LayoutGrid')} Drums</button>
    <button data-do="sampler" title="Trim a recording and play it from MIDI">${icon('AudioLines')} Sampler</button>
    <button data-do="dynamics" title="Compressor, sidechain and master limiter">${icon('SlidersHorizontal')} Dynamics</button>
    </div><span class="timingNote cut">${mode === 'off' ? 'Free movement' : mode === 'smart' ? 'Snaps near beats & edges' : keyHint('Alt · free move')}<span>　 Shift · layer</span></span><button data-do="snapHelp" title="How snapping and fades work" aria-label="Snapping and fades help">${icon('CircleHelp')}</button>`
}
export function timeLabel(n) {
  const beats = Math.max(0, Math.round(n * 1000) / 1000)
  return 'Bar ' + (Math.floor(beats / 4) + 1) + ' · beat ' + +((beats % 4) + 1).toFixed(3)
}
export function fadeTime(n, bpm) {
  const sec = (n * 60) / bpm
  return (
    +n.toFixed(3) +
    (n === 1 ? ' beat' : ' beats') +
    ' · ' +
    (sec < 1 ? Math.round(sec * 1000) + ' ms' : +sec.toFixed(2) + ' s')
  )
}
const path = (side, curve) =>
  side === 'in'
    ? curve === 'linear'
      ? 'M0 100 L100 0'
      : 'M0 100 C33.333 47.64 66.667 0 100 0'
    : curve === 'linear'
      ? 'M0 0 L100 100'
      : 'M0 0 C33.333 0 66.667 47.64 100 100'
// Each half shows both curves when linked so either foreground clip can reveal the blend.
export function fadeArt(c, handles = true) {
  let html = ''
  for (const side of ['in', 'out']) {
    const suffix = side === 'in' ? 'In' : 'Out',
      length = c['fade' + suffix] || 0,
      linked = c['link' + suffix]
    const width = Math.max(0, Math.min(100, (length * 100) / c.duration))
    const edge = side === 'in' ? 'left' : 'right'
    if (width) {
      const curve = c['curve' + suffix],
        d = path(side, curve)
      html += `<svg class="fade-shape ${linked ? 'linked' : ''}" viewBox="0 0 100 100" preserveAspectRatio="none" style="${edge}:0;width:${width}%" aria-hidden="true">
        <path class="fade-mask" d="${d} L${side === 'in' ? 0 : 100} 0Z"/>
        ${linked ? `<path class="fade-partner" vector-effect="non-scaling-stroke" d="${path(side === 'in' ? 'out' : 'in', curve)}"/>` : ''}
        <path class="fade-line" vector-effect="non-scaling-stroke" d="${d}"/></svg>`
    }
    if (handles)
      html += `<div class="fade-grip ${side}" data-fade="${side}" style="${edge}:clamp(0px,calc(${width}% - 6px),calc(100% - 12px))" title="Drag to fade ${side} · ${+length.toFixed(3)} beats · Double-click to reset"></div>`
  }
  return html
}
export function adjacent(items, current, first, last, px, index) {
  const margin = 8 / px
  return visible(items, first - margin, last + margin, index)
    .map((i) => items[i])
    .filter((c) => c !== current)
}
const touches = (a, b) => a.start < b.start + b.duration - 1e-8 && b.start < a.start + a.duration - 1e-8
export function motion(
  state,
  track,
  clip,
  dx,
  { resize = false, alt = false, layer = false, limit = 1e6, index = new WeakMap() } = {},
) {
  const px = state.px,
    end = clip.start + clip.duration,
    delta = dx / px
  const first = Math.max(0, clip.start + (resize ? 0 : delta))
  const near = adjacent(track.clips, clip, first, Math.max(first + clip.duration, end + delta), px, index)
  const next = { ...clip }
  if (resize) {
    const firstTick = Math.ceil((clip.start + 0.01 - 1e-8) / state.grid) * state.grid
    const minimum =
      alt || ['off', 'smart'].includes(state.snapMode)
        ? 0.01
        : Math.min(limit, Math.max(0.01, firstTick - clip.start))
    const to = snapBeat(end + delta, state, {
      alt,
      edges: near,
      min: clip.start + minimum,
      max: clip.start + limit,
    })
    next.duration = Math.max(0.01, Math.min(limit, to - clip.start))
  } else {
    next.start = snapBeat(clip.start + delta, state, { alt, edges: near, duration: clip.duration })
  }
  const overlap = adjacent(track.clips, clip, next.start, next.start + next.duration, px, index).filter((c) =>
    touches(next, c),
  )
  const mode = layer ? 'layer' : state.overlapMode || 'power'
  const collision = overlap.some(
    (other) => !resize || (next.duration > clip.duration && other.start + other.duration > end + 1e-8),
  )
  const blocked = track.frozen
    ? 'Unfreeze this track first'
    : collision && mode === 'avoid'
      ? 'Occupied · hold Shift to layer'
      : ''
  const candidates = overlap.length && !blocked ? overlapPairs({ clips: [...overlap, next] }, next) : []
  let preserve = false
  const pairs = candidates.filter(({ left, right }) => {
    const linked = left.linkOut && left.linkOut === right.linkIn
    // Trimming the right edge must leave an unrelated left transition alone.
    if (resize && right === next) return !!linked
    if (mode === 'layer') return false
    if (linked) return true
    if (mode === 'avoid') return false
    if ((left.fadeOut && !left.linkOut) || (right.fadeIn && !right.linkIn)) {
      preserve = true
      return false
    }
    return true
  })
  return { next, mode, blocked, overlap, pairs, preserve, resize }
}
export function applyMotion(source, dest, c, move) {
  if (move.blocked) return false
  // Retain an existing link's identity and curve for as long as it remains
  // valid. An explicit Layer move detaches only the edges being moved.
  for (const end of ['In', 'Out'])
    if (c['link' + end] && (source !== dest || (move.mode === 'layer' && !(end === 'In' && move.resize)))) {
      delete c['link' + end]
      delete c['fade' + end]
      delete c['curve' + end]
    }
  if (source !== dest) {
    source.clips.splice(source.clips.indexOf(c), 1)
    dest.clips.push(c)
    syncFades(source)
  }
  c.start = move.next.start
  c.duration = move.next.duration
  syncFades(dest)
  if (move.pairs.length)
    crossfade(
      dest,
      c,
      move.mode,
      ({ left, right }) =>
        !left.linkOut && move.pairs.some((pair) => (left === c ? pair.right === right : pair.left === left)),
    )
  return move.pairs.length
}
export function guide(e, label, x, y, height, blocked = false) {
  const marker = document.getElementById('timingGuide')
  const status = document.getElementById('timingTip')
  if (!status || !marker) return
  status.hidden = false
  status.textContent = label
  status.classList.toggle('rejected', !!blocked)
  status.style.left = Math.max(6, Math.min(innerWidth - status.offsetWidth - 6, e.clientX + 14)) + 'px'
  status.style.top = Math.max(8, e.clientY - 42) + 'px'
  marker.hidden = false
  marker.classList.toggle('rejected', !!blocked)
  Object.assign(marker.style, { left: x + 'px', top: y + 'px', height: height + 'px' })
}
export function hideGuide() {
  document.getElementById('timingGuide').hidden = true
  document.getElementById('timingTip').hidden = true
}
