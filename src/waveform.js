import { keyHint } from './key-hints.js'
import { clamp } from './music.js'
import { media } from './sound.js'
import { clipWindow } from './reverse-clip.js'

// Use the same beat mapping for the scrollbar, pointer and playhead. Keep
// just the visible part on canvas, even at several pixels per sample.
const maxWidth = 15_000_000
export function waveLayout(viewport, width, left, anchor, factor, frames) {
  viewport = Math.max(1, viewport)
  const limit = Math.max(viewport, Math.min(maxWidth, Math.ceil(frames * 5)))
  const x = clamp(anchor, 0, viewport, viewport / 2)
  const position = (left + x) / Math.max(1, width)
  const next = factor === null ? viewport : clamp(Math.round(width * factor), viewport, limit, width)
  return { width: next, left: clamp(position * next - x, 0, next - viewport), limit }
}

// One min/max pair per block costs ~0.8% of the underlying PCM. Build it in
// small idle slices. The cache belongs to the media, so reversing, splitting,
// and moving a clip can all reuse it. Never retain a Web Audio channel view
// between slices, as playback can detach that view.
const block = 256
const cache = new WeakMap()
export class WavePeaks {
  constructor(length) {
    this.values = new Float32Array(2 * Math.ceil(length / block))
    this.ready = 0
  }
  add(data, blocks = 256) {
    const target = Math.min(this.values.length, this.ready + 2 * blocks)
    for (let i = this.ready; i < target; i += 2) {
      const first = i * (block / 2)
      const end = Math.min(first + block, data.length)
      let min = Infinity,
        max = -Infinity
      for (let j = first; j < end; j++) {
        const value = data[j]
        if (value < min) min = value
        if (value > max) max = value
      }
      this.values[i] = min
      this.values[i + 1] = max
    }
    this.ready = target
    return target === this.values.length
  }
}

// Convert half-open bounds in display time to source frames. Cache only
// complete blocks so peaks outside a trim never leak into the waveform.
export function waveColumns(data, span, first, stride, count, peaks) {
  const points = new Float32Array(count * 2)
  const coarse = peaks && peaks.ready < peaks.values.length
  const hop = coarse ? Math.max(1, Math.floor(stride / 96)) : 1
  for (let i = 0; i < count; i++) {
    const a = Math.max(0, Math.floor(first + i * stride))
    const b = Math.min(span.frames, Math.max(a + 1, Math.floor(first + (i + 1) * stride)))
    if (a >= b) continue
    const from = Math.max(0, span.reversed ? span.end - b : span.start + a)
    const to = Math.min(data.length, span.reversed ? span.end - a : span.start + b)
    if (from >= to) continue
    const padded = to - from < b - a
    let min = padded ? 0 : Infinity,
      max = padded ? 0 : -Infinity
    let j = from
    if (peaks && !coarse && to - from >= block) {
      while (j % block && j < to) {
        const value = data[j++]
        if (value < min) min = value
        if (value > max) max = value
      }
      for (; j + block <= to; j += block) {
        const k = j / (block / 2)
        min = Math.min(min, peaks.values[k])
        max = Math.max(max, peaks.values[k + 1])
      }
    }
    for (; j < to; j += hop) {
      const value = data[j]
      if (value < min) min = value
      if (value > max) max = value
    }
    points[2 * i] = min
    points[2 * i + 1] = max
  }
  return points
}

function drawChannel(g, data, span, first, stride, width, middle, gain, peaks) {
  const y = (value) => middle - clamp(value, -1, 1, 0) * gain
  if (stride <= 1) {
    // Connect adjacent samples rather than drawing one oversized pixel per sample.
    g.beginPath()
    const last = Math.min(span.frames, Math.ceil(first + width * stride) + 1)
    for (let j = Math.floor(first); j < last; j++) {
      const index = span.reversed ? span.end - 1 - j : span.start + j
      g.lineTo((j - first + 0.5) / stride, y(data[index]))
    }
    g.stroke()
    return
  }
  const points = waveColumns(data, span, first, stride, width, peaks)
  let previous
  for (let x = 0; x < width; x++) {
    const top = y(points[x * 2 + 1]),
      bottom = y(points[x * 2])
    const start = Math.min(top, previous ?? top)
    const end = Math.max(bottom, previous ?? bottom)
    g.fillRect(x, Math.floor(start), 1, Math.max(1, Math.ceil(end) - Math.floor(start)))
    previous = clamp(previous, top, bottom, (top + bottom) / 2)
  }
}

function clock(seconds, digits) {
  const unit = 10 ** digits
  const total = Math.round(seconds * unit)
  const minutes = Math.floor(total / (60 * unit))
  const rest = ((total % (60 * unit)) / unit).toFixed(digits)
  return minutes + ':' + (Number(rest) < 10 ? '0' : '') + rest
}

function drawRuler(el, seconds, width, viewport, left) {
  // Thin out tick labels independently of the project snap setting.
  const target = (90 * seconds) / width
  const power = 10 ** Math.floor(Math.log10(target))
  const step = [1, 2, 5, 10].find((n) => n * power >= target) * power
  const pixels = (step * width) / seconds
  const digits = Math.max(0, Math.ceil(-Math.log10(step)))
  const start = Math.floor(left / pixels)
  const end = Math.ceil((left + viewport) / pixels)
  let labels = ''
  for (let i = start; i < end; i++) {
    const x = Math.round(i * pixels - left)
    labels += `<span style="left:${x}px">${clock(i * step, digits)}</span>`
  }
  el.style.setProperty('--wave-step', pixels + 'px')
  el.style.setProperty('--wave-origin', -(left % pixels) + 'px')
  el.querySelector('.waveRuler').innerHTML = labels
}

const positions = new WeakMap()
export function mountWave(el, s, t, c, { btn, esc, icon }) {
  const buffer = c.offline ? null : media.get(c.audioId)
  const seconds = (c.duration * 60) / s.p.bpm
  const span = buffer && clipWindow(buffer, c, seconds)
  const channels = Math.min(2, buffer?.numberOfChannels ?? 0)
  const name = c.fileName || c.name || t.name
  const format = buffer
    ? (channels === 1 ? 'Mono' : buffer.numberOfChannels === 2 ? 'Stereo' : 'Channels 1–2') +
      ' · ' +
      buffer.sampleRate / 1000 +
      ' kHz'
    : 'Offline'
  const reverse = `<button class="waveReverse" data-do="reverseClip" aria-pressed="${!!c.reversed}" title="${c.reversed ? 'Restore forward playback for this clip' : 'Reverse this clip without changing the original recording'}">${icon('ArrowLeftRight')}${c.reversed ? 'Reversed' : 'Reverse'}</button>`
  const edit = (action, symbol, title, label, cls = '') =>
    `<button class="${cls} waveAction" data-do="${action}" title="${title}" aria-label="${label}">${icon(symbol)}<span>${label}</span></button>`
  const actions = t.frozen
    ? btn('freezeMidi', 'Piano', 'Restore editable MIDI', 'Unfreeze MIDI')
    : (buffer
        ? reverse +
          edit('transcribe', 'Piano', 'Extract notes into a new track', 'Audio to MIDI', 'convertControl')
        : '') +
      edit('relink', 'FolderOpen', 'Relink audio file', 'Relink') +
      edit('splitclip', 'Scissors', keyHint('Split at the playhead · Ctrl+E'), 'Split') +
      edit('duplicate', 'Copy', keyHint('Duplicate this clip · Ctrl+D'), 'Duplicate')
  el.innerHTML = `<section id="waveEditor">
    <div class="toolrow row" id="waveBar">
      <div class="row waveMeta" title="${esc(name)} · ${clock(seconds, 3)} · ${format}">${icon('AudioLines')}<b class="cut">${esc(name)}</b><span>${clock(seconds, 3)}</span><span class="waveFormat">${format}</span></div>
      <span class="push"></span>${actions}<span class="vline"></span>
      <div class="group waveScale">
        ${btn('waveOut', 'Minus', keyHint('Zoom out · Ctrl + scroll down'))}
        <button data-do="waveFit" title="Fit the entire clip" aria-label="Fit the entire clip">Fit</button>
        ${btn('waveIn', 'Plus', keyHint('Zoom in · Ctrl + scroll up'))}
      </div>
    </div>
    <div id="waveScroll">
      <div id="waveGrid" title="${keyHint('Click or drag to seek · Ctrl + scroll to zoom')}">
        <div id="waveWindow">
          <div class="waveRuler"></div>
          <div class="wavePlot">
            <canvas aria-label="${esc(name)} · ${format}"></canvas>
            ${channels === 2 ? '<span class="waveBadge">L</span><span class="waveBadge right">R</span>' : channels ? '' : '<div class="waveOffline">Offline · Relink the recording to see its waveform</div>'}
          </div>
        </div>
        <div id="waveHead" hidden></div>
      </div>
    </div>
  </section>`
  const scroll = el.querySelector('#waveScroll')
  const grid = el.querySelector('#waveGrid')
  const view = el.querySelector('#waveWindow')
  const canvas = view.querySelector('canvas')
  const g = canvas.getContext('2d')
  const frames = span?.frames ?? Math.ceil(seconds * 44100)
  const fit = el.querySelector('[data-do="waveFit"]')
  let position = positions.get(s)
  if (!position || position.track !== s.t || position.clip !== s.c || position.id !== c.audioId) {
    position = { track: s.t, clip: s.c, id: c.audioId, zoom: 1, center: 0.5 }
    positions.set(s, position)
  }
  let pending, building
  function requestPaint() {
    pending ??= requestAnimationFrame(paint)
  }
  function build(peaks) {
    building = null
    if (!scroll.isConnected) return
    const until = performance.now() + 3
    for (let i = 0; i < channels; i++) {
      const part = peaks[i]
      if (part.ready === part.values.length) continue
      const data = buffer.getChannelData(i)
      while (!part.add(data)) {
        if (performance.now() >= until) {
          building = requestIdleCallback(() => build(peaks), { timeout: 120 })
          return
        }
      }
    }
    requestPaint()
  }
  function paint() {
    pending = null
    const vw = scroll.clientWidth,
      vh = canvas.clientHeight
    if (!scroll.isConnected || !vw || !vh) return
    const left = scroll.scrollLeft,
      width = grid.clientWidth
    position.center = (left + vw / 2) / width
    drawRuler(view, seconds, width, vw, left)
    if (!buffer || !frames) return
    const ratio = Math.min(2, devicePixelRatio, 8192 / vw, 4096 / vh)
    const w = Math.ceil(vw * ratio),
      h = Math.ceil(vh * ratio)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    } else g.clearRect(0, 0, w, h)
    const stride = (frames * vw) / (w * width)
    let peaks
    if (stride > block) {
      peaks = cache.get(buffer)
      if (!peaks) {
        peaks = Array.from({ length: channels }, () => new WavePeaks(buffer.length))
        cache.set(buffer, peaks)
      }
      if (peaks.some((p) => p.ready < p.values.length) && !building)
        building = requestIdleCallback(() => build(peaks), { timeout: 120 })
    }
    g.lineWidth = Math.max(1, ratio)
    g.fillStyle = g.strokeStyle = getComputedStyle(canvas).color
    const lane = h / channels
    for (let i = 0; i < channels; i++)
      drawChannel(
        g,
        buffer.getChannelData(i),
        span,
        (frames * left) / width,
        stride,
        w,
        (i + 0.5) * lane,
        lane * 0.46,
        peaks?.[i],
      )
  }
  function apply(box) {
    const viewport = scroll.clientWidth
    grid.style.width = box.width + 'px'
    view.style.width = viewport + 'px'
    scroll.scrollLeft = box.left
    s.wavePx = box.width / c.duration
    s.waveZoom = position.zoom = box.width / viewport
    position.center = (scroll.scrollLeft + viewport / 2) / box.width
    fit.textContent = position.zoom === 1 ? 'Fit' : 'Fit · ' + +position.zoom.toFixed(2) + '×'
    el.querySelector('[data-do="waveOut"]').disabled = box.width === viewport
    el.querySelector('[data-do="waveIn"]').disabled = box.width === box.limit
    requestPaint()
  }
  function resize() {
    if (!scroll.isConnected) {
      observer.disconnect()
      return
    }
    const viewport = scroll.clientWidth
    if (!viewport) return
    apply(
      waveLayout(viewport, viewport, viewport * (position.center - 0.5), viewport / 2, position.zoom, frames),
    )
  }
  scroll.zoomWave = (factor, clientX) => {
    const viewport = scroll.clientWidth
    if (!viewport) return
    const anchor = clientX == null ? viewport / 2 : clientX - scroll.getBoundingClientRect().left
    apply(waveLayout(viewport, grid.clientWidth, scroll.scrollLeft, anchor, factor, frames))
  }
  scroll.onscroll = requestPaint
  scroll.refreshWave = requestPaint
  // A width change can also show or hide the horizontal scrollbar. Apply it
  // outside ResizeObserver delivery so the height notification can settle.
  let pendingResize = false
  const observer = new ResizeObserver(() => {
    if (pendingResize) return
    pendingResize = true
    requestAnimationFrame(() => {
      pendingResize = false
      resize()
    })
  })
  observer.observe(scroll)
  resize()
}

export function zoomWave(factor, clientX) {
  document.getElementById('waveScroll')?.zoomWave(factor, clientX)
}
export function refreshWave() {
  document.getElementById('waveScroll')?.refreshWave()
}
