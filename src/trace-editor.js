import { clamp, pitchName } from './music.js'
import { minNote as minLength } from './trace.js'

const gutter = 44,
  ruler = 20,
  overview = 28
const sharp = new Set([1, 3, 6, 8, 10])

// Work from the original gesture, so hitting a boundary and dragging back
// never loses time, pitch or the other fields captured during transcription.
export function editTraceNote(notes, index, duration, mode, delta, pitch = 0) {
  const n = notes[index],
    left = notes[index - 1]?.end ?? 0,
    right = notes[index + 1]?.start ?? duration
  if (mode === 'start') return { ...n, start: clamp(n.start + delta, left, n.end - minLength) }
  if (mode === 'end') return { ...n, end: clamp(n.end + delta, n.start + minLength, right) }
  const shift = clamp(delta, left - n.start, right - n.end)
  return {
    ...n,
    start: Math.max(left, n.start + shift),
    end: Math.min(right, n.end + shift),
    midi: clamp(n.midi + Math.round(pitch), 0, 127),
  }
}

export function splitTraceNote(notes, index, time) {
  const n = notes[index]
  if (!n || n.end - n.start < 2 * minLength - 1e-9 || !Number.isFinite(time)) return notes
  const cut = clamp(time, n.start + minLength, n.end - minLength)
  const copy = notes.slice()
  copy.splice(index, 1, { ...n, end: cut }, { ...n, start: cut })
  return copy
}

// Binary search keeps zoomed edits independent of the length of the take.
function firstAt(list, field, time) {
  let a = 0,
    b = list.length
  while (a < b) {
    const m = (a + b) >>> 1
    if (list[m][field] < time) a = m + 1
    else b = m
  }
  return a
}

const help =
  'Use left and right to select, up and down to change pitch. Hold Shift with left or right to move by 10 ms. Hold Alt to trim the end or Shift and Alt to trim the start. Double-click to split. Scroll the pitch lanes or drag the keys to pan. Use plus or minus to zoom and 0 to fit.'
export function mountTraceEditor(container, { duration, notes, trace, peaks, onChange, onSelect, onSeek }) {
  container.innerHTML = `
    <div class="traceEditor">
      <div class="trPlot">
        <canvas tabindex="0" role="group" aria-label="Pitch editor" aria-description="${help}"></canvas>
        <i class="trHead" aria-hidden="true"></i><i class="trMini" aria-hidden="true"></i>
      </div>
      <div class="trTools">
        <span class="trReadout" role="status" aria-live="polite"></span>
        <span class="trLegend">Original pitch</span>
        <span class="trHint">Drag to move · Pull ends to trim · Double-click to split</span>
        <button type="button" aria-label="Zoom out" title="Zoom out (−)">−</button>
        <button type="button" aria-label="Fit all notes" title="Fit all notes (0)">Fit</button>
        <button type="button" aria-label="Zoom in" title="Zoom in (+)">+</button>
      </div>
    </div>`
  const root = container.firstElementChild
  const canvas = root.querySelector('canvas'),
    ctx = canvas.getContext('2d')
  const head = root.querySelector('.trHead'),
    mini = root.querySelector('.trMini')
  const readout = root.querySelector('.trReadout'),
    hint = root.querySelector('.trHint')
  const [minus, fit, plus] = root.querySelectorAll('button')
  hint.title = canvas.title = help
  const events = new AbortController()
  const listen = (el, name, fn) => el.addEventListener(name, fn, { signal: events.signal })
  let width = 0,
    height = 0,
    rows = 0,
    top = 0,
    row = 0,
    start = 0,
    span = duration
  let selected = -1,
    now = 0,
    drag = null,
    frame = 0
  const maxZoom = Math.max(1, duration / 0.25)
  const plot = () => width - gutter
  const x = (t) => gutter + ((t - start) * plot()) / span
  const y = (pitch) => ruler + (top - pitch + 0.5) * row
  const timeAt = (px) => clamp(start + ((px - gutter) * span) / plot(), 0, duration)
  const clampTop = (p) => clamp(Math.round(p), rows - 1, 127)
  const clampTime = (t) => clamp(t, 0, duration - span)
  const current = () => drag?.preview ?? notes[selected]
  const overlay = (el, px) => {
    el.hidden = px < gutter || px > width
    el.style.transform = 'translateX(' + Math.min(width - 1, Math.round(px)) + 'px)'
  }
  // Playback usually moves two CSS hairlines only, without repainting the canvas.
  function playhead(time) {
    now = clamp(time, 0, duration)
    if (!drag && (now < start || now > start + span)) {
      start = clampTime(now - 0.1 * span)
      schedule()
    }
    overlay(head, x(now))
    overlay(mini, gutter + (now * plot()) / duration)
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw)
  }
  function fitPitch() {
    if (height <= ruler + overview) return
    let low = 127,
      high = 0
    for (const n of notes) {
      low = Math.min(low, n.midi)
      high = Math.max(high, n.midi)
    }
    if (!notes.length) low = high = 60
    const pixels = height - overview - ruler
    rows = clamp(high - low + 3, Math.ceil(pixels / 25), Math.floor(pixels / 14))
    row = pixels / rows
    top = clampTop((low + high + rows - 1) / 2)
  }
  function reveal(n) {
    if (!n) return
    if (n.midi > top || n.midi <= top - rows) top = clampTop(n.midi + (rows - 1) / 2)
    if (n.start < start || n.end > start + span) start = clampTime((n.start + n.end - span) / 2)
  }
  function resize() {
    width = canvas.clientWidth
    height = canvas.clientHeight
    if (width <= gutter || height <= ruler + overview) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0)
    fitPitch()
    reveal(notes[selected])
    schedule()
  }
  function setWindow(offset, seconds) {
    span = seconds
    start = clampTime(offset)
    minus.disabled = span >= duration
    plus.disabled = span <= duration / maxZoom
    schedule()
  }
  function zoom(factor, at) {
    if (drag) return
    const center = at ?? (notes[selected] ? (notes[selected].start + notes[selected].end) / 2 : now)
    const anchor = clamp(center, start, start + span)
    const next = clamp(span / factor, duration / maxZoom, duration)
    setWindow(anchor - ((anchor - start) * next) / span, next)
  }
  listen(minus, 'click', () => zoom(0.5))
  listen(plus, 'click', () => zoom(2))
  function fitAll() {
    if (drag) return
    fitPitch()
    setWindow(0, duration)
  }
  listen(fit, 'click', fitAll)

  function draw() {
    frame = 0
    if (width <= gutter || height <= ruler + overview || !rows) return
    const bottom = height - overview,
      n = current()
    const css = getComputedStyle(canvas)
    const color = (name) => css.getPropertyValue('--' + name).trim()
    const panel = color('panel'),
      ink = color('ink'),
      dim = color('dim'),
      green = color('green')
    const blue = color('blue'),
      bg = color('bg'),
      grid = color('grid')
    const rect = (c, x, y, w, h, a = 1) => {
      ctx.globalAlpha = a
      ctx.fillStyle = c
      ctx.fillRect(x, y, w, h)
      ctx.globalAlpha = 1
    }
    function label(s, c, px, py, size = 10, align = 'left') {
      ctx.fillStyle = c
      ctx.font = '550 ' + size + 'px Geist, sans-serif'
      ctx.textAlign = align
      ctx.fillText(s, px, py)
    }
    ctx.clearRect(0, 0, width, height)
    ctx.textBaseline = 'middle'
    rect(panel, 0, 0, width, height)
    rect(bg, gutter, ruler, plot(), bottom - ruler)
    for (let i = 0; i < rows; i++) {
      const midi = top - i,
        center = y(midi),
        py = Math.round(center - row / 2)
      const black = sharp.has(midi % 12),
        active = n?.midi === midi
      if (!black || active)
        rect(active ? green : ink, gutter, py, plot(), Math.ceil(row), active ? 0.08 : 0.032)
      const c = midi % 12 === 0
      rect(grid, 0, Math.round(py + row) - 1, width, 1, c ? 1 : 0.43)
      rect(
        active ? green : black ? bg : ink,
        0,
        py,
        gutter - 1,
        Math.ceil(row) - 1,
        active ? 1 : black ? 0.92 : 0.07,
      )
      label(pitchName(midi), active ? bg : c ? ink : dim, gutter - 7, center, 10, 'right')
    }
    const interval = (68 * span) / plot(),
      power = 10 ** Math.floor(Math.log10(interval))
    const tick = [1, 2, 5, 10].find((k) => k * power >= interval) * power
    label('Time', dim, 8, ruler / 2)
    for (let i = Math.ceil(start / tick); i * tick <= start + span; i++) {
      const px = Math.round(x(i * tick))
      rect(grid, px, ruler - 4, 1, bottom - ruler + 4, 0.85)
      label((i * tick).toFixed(Math.max(0, -Math.floor(Math.log10(tick)))) + 's', dim, px + 4, ruler / 2)
    }
    ctx.save()
    ctx.beginPath()
    ctx.rect(gutter, ruler, plot(), bottom - ruler)
    ctx.clip()
    const begin = firstAt(notes, 'end', start)
    for (let i = begin; i < notes.length && notes[i].start <= start + span; i++) {
      const active = i === selected
      const note = active ? n : notes[i],
        py = y(note.midi),
        px = x(note.start)
      if (py < ruler || py >= bottom) continue
      const w = Math.max(1, x(note.end) - px - 1)
      ctx.beginPath()
      ctx.roundRect(px + 0.5, py - row / 2 + 1.5, w, row - 3, Math.min(6, w / 2))
      ctx.fillStyle = green
      ctx.globalAlpha = active ? 0.58 : 0.13 + 0.18 * (note.velocity ?? 0.75)
      ctx.fill()
      ctx.globalAlpha = active ? 1 : 0.7
      ctx.strokeStyle = active ? ink : green
      ctx.lineWidth = active ? 1.5 : 1
      ctx.stroke()
      ctx.globalAlpha = 1
      if (active && w >= 18) for (const dx of [3, w - 3]) rect(ink, px + dx, py - 3, 1, 6, 0.75)
    }

    // Original, unquantized pitch stays fixed while the MIDI notes move.
    ctx.beginPath()
    let prev = null,
      lastX,
      lastY
    for (let i = Math.max(0, firstAt(trace, 'time', start) - 1); i < trace.length; i++) {
      const { time, pitch } = trace[i]
      if (!Number.isFinite(pitch) || pitch <= 0) {
        if (time > start + span) break
        prev = null
        continue
      }
      const px = x(time),
        py = y(pitch)
      if (prev === null || time - prev > 0.09) ctx.moveTo(px, py)
      else if (Math.abs(px - lastX) + Math.abs(py - lastY) > 0.65 || time >= start + span) ctx.lineTo(px, py)
      else continue
      prev = time
      lastX = px
      lastY = py
      if (time > start + span) break
    }
    ctx.strokeStyle = bg
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.strokeStyle = blue
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.restore()

    // Overview waveform also navigates the full take at any zoom setting.
    rect(grid, 0, bottom, width, 1)
    label('Take', dim, 8, bottom + overview / 2)
    const a = (start * plot()) / duration,
      b = ((start + span) * plot()) / duration
    rect(green, gutter + a, bottom + 2, b - a, overview - 4, 0.09)
    const per = peaks.length / plot()
    for (let i = 0; i < plot(); i += 2) {
      let peak = 0
      for (let k = Math.floor(i * per); k < Math.ceil((i + 2) * per) && k < peaks.length; k++)
        peak = Math.max(peak, peaks[k])
      const h = Math.max(1, peak * (overview - 8))
      rect(i >= a && i < b ? green : dim, gutter + i, bottom + (overview - h) / 2, 1, h, 0.83)
    }
    if (span < duration) {
      ctx.lineWidth = 1
      ctx.strokeStyle = green
      ctx.strokeRect(gutter + a + 0.5, bottom + 2.5, Math.max(1, b - a - 1), overview - 5)
    }
    const text = n
      ? pitchName(n.midi) + ' · ' + n.start.toFixed(3) + '–' + n.end.toFixed(3) + ' s'
      : notes.length + ' notes'
    if (readout.textContent !== text) readout.textContent = text
    overlay(head, x(now))
    overlay(mini, gutter + (now * plot()) / duration)
  }

  function select(index) {
    selected = index
    onSelect(index)
    schedule()
  }
  function commit(next, index) {
    notes = next
    selected = index
    reveal(notes[index])
    schedule()
    onChange(next, index)
  }
  function replace(note) {
    const old = notes[selected]
    if (note.start === old.start && note.end === old.end && note.midi === old.midi) return
    const next = notes.slice()
    next[selected] = note
    commit(next, selected)
  }
  function point(e) {
    const box = canvas.getBoundingClientRect()
    return {
      px: ((e.clientX - box.left) * width) / box.width,
      py: ((e.clientY - box.top) * height) / box.height,
    }
  }
  function hit({ px, py }) {
    if (px < gutter || py < ruler || py >= height - overview) return
    const t = timeAt(px),
      index = firstAt(notes, 'end', t)
    const n = notes[index]
    if (!n || t < n.start || Math.abs(py - y(n.midi)) > row / 2) return
    const edge = Math.min(7, (x(n.end) - x(n.start)) * 0.24)
    return { index, mode: px - x(n.start) < edge ? 'start' : x(n.end) - px < edge ? 'end' : 'move' }
  }
  function seek(px, global) {
    const t = global ? clamp((px - gutter) / plot(), 0, 1) * duration : timeAt(px)
    if (global) start = clampTime(t - span / 2)
    playhead(t)
    onSeek(t)
    if (global) schedule()
  }
  listen(canvas, 'pointerdown', (e) => {
    if (drag || e.button !== 0 || !rows) return
    canvas.focus({ preventScroll: true })
    canvas.setPointerCapture(e.pointerId)
    const pos = point(e),
      note = hit(pos)
    const global = pos.py >= height - overview
    const mode = note?.mode ?? (pos.px < gutter ? 'pan' : global ? 'overview' : 'seek')
    drag = { id: e.pointerId, ...pos, mode, top }
    if (note) select(note.index)
    else if (mode !== 'pan') seek(pos.px, global)
  })
  listen(canvas, 'pointermove', (e) => {
    if (drag && drag.id !== e.pointerId) return
    const p = point(e)
    if (!drag) {
      const note = hit(p)
      canvas.style.cursor =
        p.px < gutter ? 'ns-resize' : !note ? 'crosshair' : note.mode === 'move' ? 'move' : 'ew-resize'
      return
    }
    if (drag.mode === 'pan') top = clampTop(drag.top + (p.py - drag.py) / row)
    else if (drag.mode === 'seek' || drag.mode === 'overview') return seek(p.px, drag.mode === 'overview')
    else
      drag.preview = editTraceNote(
        notes,
        selected,
        duration,
        drag.mode,
        ((p.px - drag.px) * span) / plot(),
        (drag.py - p.py) / row,
      )
    schedule()
  })
  function endDrag(e) {
    if (drag?.id !== e.pointerId) return
    const { preview } = drag
    drag = null
    if (e.type === 'pointerup' && preview) replace(preview)
    schedule()
  }
  listen(canvas, 'pointerup', endDrag)
  listen(canvas, 'lostpointercapture', endDrag)
  listen(canvas, 'pointercancel', endDrag)
  listen(canvas, 'dblclick', (e) => {
    const p = point(e),
      note = hit(p)
    if (!note) return
    const next = splitTraceNote(notes, note.index, timeAt(p.px))
    if (next !== notes) commit(next, note.index + 1)
  })
  listen(canvas, 'wheel', (e) => {
    if (drag) return
    if (e.ctrlKey || e.metaKey) zoom(e.deltaY < 0 ? 1.3 : 1 / 1.3, timeAt(point(e).px))
    else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      if (span >= duration) return
      start = clampTime(start + ((e.deltaX || e.deltaY) * span) / plot())
    } else {
      const next = clampTop(top - Math.sign(e.deltaY) * 2)
      if (next === top) return
      top = next
    }
    e.preventDefault()
    schedule()
  })
  listen(canvas, 'keydown', (e) => {
    if (drag) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        canvas.releasePointerCapture(drag.id)
        drag = null
        schedule()
      }
      return
    }
    if (e.ctrlKey || e.metaKey) return
    const n = notes[selected],
      right = e.key === 'ArrowRight',
      up = e.key === 'ArrowUp'
    if (e.key === '0') fitAll()
    else if (['+', '=', '-'].includes(e.key)) zoom(e.key === '-' ? 0.5 : 2)
    else if (e.key === 'Home' || e.key === 'End') {
      if (!notes.length) return
      select(e.key === 'Home' ? 0 : notes.length - 1)
      reveal(notes[selected])
    } else if (right || e.key === 'ArrowLeft') {
      const d = right ? 1 : -1
      if (!n || (!e.altKey && !e.shiftKey)) {
        if (!notes.length) return
        select(clamp(selected + d, 0, notes.length - 1))
        reveal(notes[selected])
      } else
        replace(
          editTraceNote(
            notes,
            selected,
            duration,
            e.altKey ? (e.shiftKey ? 'start' : 'end') : 'move',
            d * 0.01,
          ),
        )
    } else if (n && (up || e.key === 'ArrowDown')) {
      replace(editTraceNote(notes, selected, duration, 'move', 0, (up ? 1 : -1) * (e.shiftKey ? 12 : 1)))
    } else return
    e.preventDefault()
    e.stopPropagation()
  })
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  fitAll()
  resize()
  return {
    update(next, index) {
      if (drag && (index !== selected || notes[selected] !== next[index])) drag = null
      notes = next
      selected = notes[index] ? index : -1
      if (!drag) reveal(notes[selected])
      schedule()
    },
    playhead,
    destroy() {
      observer.disconnect()
      events.abort()
      cancelAnimationFrame(frame)
      root.remove()
    },
  }
}
