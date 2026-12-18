import { clamp } from './music.js'
import { snapBeat } from './snapping.js'
import { timeLabel, hideGuide } from './arrangement.js'

const $ = (id) => document.getElementById(id)

// A wheel notch and a trackpad gesture use the same multiplicative curve.
export function wheelFactor(delta, mode = 0) {
  if (!Number.isFinite(delta)) return 1
  const pixels = delta * (mode === 1 ? 32 : mode === 2 ? 360 : 1)
  return Math.pow(1.25, clamp(-pixels / 100, -3, 3))
}

export function zoomScroll(left, pointer, before, after) {
  if (!(before > 0 && after > 0)) return left
  return Math.max(0, ((left + pointer) * after) / before - pointer)
}

export function zoomTimeline(s, area, factor, x, { arrange, detail, zoomWave }) {
  if (area === 'wave') return zoomWave(factor, x)
  const roll = area === 'roll',
    peer = area === 'peer'
  const box = $(roll ? 'notes' : peer ? 'peerArrange' : 'arrange')
  if (!box) return
  const property = roll ? 'rollZoom' : 'zoom'
  const scale = roll ? 'rpx' : 'px'
  const old = s[scale],
    left = box.scrollLeft
  const origin = roll ? 47 : parseFloat(getComputedStyle(box).getPropertyValue('--lane'))
  const width = box.clientWidth - origin
  const anchor = x == null ? width / 2 : clamp(x - box.getBoundingClientRect().left - origin, 0, width)
  const next = factor == null ? 1 : clamp(s[property] * factor, roll ? 0.5 : 0.25, roll ? 12 : 16)
  if (next === s[property]) return
  s[property] = next
  if (roll) detail(s, true)
  else arrange(s, peer)
  const updated = roll ? $('notes') : box
  if (!updated) return
  updated.scrollLeft = zoomScroll(left, anchor, old, s[scale])
  updated.onscroll?.()
}

export function wheelArea(el) {
  if (el.closest('#waveScroll')) return 'wave'
  if (el.closest('#notes,#velocity,#rollTime')) return 'roll'
  if (el.closest('#arrange')) return 'song'
  if (el.closest('#peerArrange')) return 'peer'
}

export function scrubSurface(el) {
  if (el.closest('#ticks,#playhead')) return 'song'
  if (el.closest('#rollTime,#cliphead')) return 'roll'
  if (el.closest('#waveGrid')) return 'wave'
}

export function scrubBeat(x, { left, scroll, origin, px, offset, limit, grab }, s, alt, edges) {
  const local = (x - left + scroll - origin - grab) / px
  return offset + snapBeat(local, s, { alt, px, edges, min: 0, max: limit })
}

export function edgeSpeed(x, l, r) {
  if (x < l) return -Math.min(28, 2 + (l - x) * 0.35)
  if (x > r) return Math.min(28, 2 + (x - r) * 0.35)
  return 0
}

export const beatLabel = (at) =>
  [Math.floor(at / 4) + 1, Math.floor(at % 4) + 1, Math.floor((at % 1) * 4) + 1].join('.')
export function moveHeads(s, at, clip) {
  const readout = $('beat')
  if (readout) {
    const position = beatLabel(at)
    if (readout.textContent !== position) readout.textContent = position
  }
  const head = $('playhead'),
    mark = $('headHandle')
  const pos = 'translateX(' + at * s.px + 'px)'
  if (head) head.style.transform = pos
  if (mark) mark.style.transform = pos
  const wave = $('waveHead')
  const roll = $('cliphead')
  if (!clip || (!roll && !wave)) return
  const delta = at - clip.start
  const hidden = delta < 0 || delta > clip.duration
  if (wave) {
    wave.hidden = hidden
    if (!hidden) wave.style.transform = 'translateX(' + delta * s.wavePx + 'px)'
  }
  if (roll) {
    const marker = $('rollHandle')
    roll.hidden = hidden
    if (marker) marker.hidden = hidden
    if (!hidden) {
      const x = delta * s.rpx
      roll.style.transform = 'translateX(' + (47 + x) + 'px)'
      if (marker) marker.style.transform = 'translateX(' + x + 'px)'
    }
  }
}

// Pause the graph once on grab. No sample is retriggered during a drag.
export function scrub(e, area, s, { audio, drag, resume, finish }) {
  const song = area === 'song',
    wave = area === 'wave'
  const clip = s.p.tracks[s.t]?.clips[s.c]
  const box = $(song ? 'arrange' : wave ? 'waveScroll' : 'notes')
  if (!box || (!song && !clip)) return
  const rect = box.getBoundingClientRect()
  const origin = song ? parseFloat(getComputedStyle(box).getPropertyValue('--lane')) : wave ? 0 : 47
  const px = song ? s.px : wave ? s.wavePx : s.rpx
  if (!(px > 0)) return
  const original = audio.now(),
    direction = audio.backward ? 'reverse' : audio.playing ? 'forward' : null
  const handle = e.target.closest('#headHandle,#playhead,#cliphead,#rollHandle,#waveHead')
  const offset = song ? 0 : clip.start
  const grab = handle ? e.clientX - rect.left + box.scrollLeft - origin - (original - offset) * px : 0
  const edges = song ? s.p.tracks[s.t]?.clips : wave ? [] : clip.notes
  const limit = song ? $('ticks').clientWidth / px : clip.duration
  const bounds = { left: rect.left, scroll: box.scrollLeft, origin, px, offset, limit, grab }
  const tip = $('timingTip')
  const capture = e.target
  e.preventDefault()
  if (capture.hasPointerCapture?.(e.pointerId) === false && e.isTrusted)
    capture.setPointerCapture(e.pointerId)
  if (direction) audio.stop()
  let last = e,
    frame = 0,
    moved = false
  const show = (event, stationary = false) => {
    const x = clamp(event.clientX, rect.left + origin, rect.left + box.clientWidth)
    bounds.scroll = box.scrollLeft
    const at = stationary ? original : scrubBeat(x, bounds, s, event.altKey, edges)
    audio.beat = at
    moveHeads(s, at, clip)
    tip.hidden = false
    tip.classList.remove('rejected')
    tip.textContent = timeLabel(at) + '　' + ((at * 60) / s.p.bpm).toFixed(2) + ' s'
    tip.style.left = clamp(x + 12, 6, innerWidth - tip.offsetWidth - 6) + 'px'
    tip.style.top = clamp(event.clientY - 40, 8, innerHeight - 40) + 'px'
  }
  function pan() {
    frame = 0
    const speed = edgeSpeed(last.clientX, rect.left + origin, rect.left + box.clientWidth)
    if (!speed) return
    const before = box.scrollLeft
    box.scrollLeft += speed
    if (before === box.scrollLeft) return
    show(last)
    frame = requestAnimationFrame(pan)
  }
  document.body.classList.add('seeking')
  show(e, !!handle)
  drag(
    e,
    (dx, dy, event) => {
      last = event
      if (handle && !moved && Math.abs(dx) < 1) return
      moved = true
      show(event)
      if (!frame) frame = requestAnimationFrame(pan)
    },
    (event) => {
      cancelAnimationFrame(frame)
      if (event.type === 'pointercancel') audio.beat = original
      else if (event.clientX !== last.clientX) show(event)
      if (capture.hasPointerCapture?.(e.pointerId)) capture.releasePointerCapture(e.pointerId)
      document.body.classList.remove('seeking')
      hideGuide()
      moveHeads(s, audio.beat, clip)
      finish()
      if (direction) resume(direction, audio.beat)
    },
    true,
  )
}
