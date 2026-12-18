import { pitchName } from './music.js'
import { inputParts } from './take-model.js'
import { liveAnalysis } from './take-analysis.js'

export function monitorTake(root, tap, rate, bpm, settings, icon) {
  const { mode, part } = settings,
    live = mode === 'live'
  let frame = null,
    active = true,
    tracker = null,
    failure = '',
    drawAt = 0
  const levels = new Float32Array(640)
  let next = 0
  root.hidden = false
  root.innerHTML = `<div class="takeTop row"><span class="takeDot"></span><strong>Recording</strong><span class="takeMode">Original WAV${mode === 'audio' ? '' : live ? ' + live MIDI' : ' + MIDI after stop'}</span><span class="push"></span><span id="takeClock">00:00.0</span><button data-do="record" class="takeStop">${icon('Square')}Stop &amp; save</button></div>
   <div class="takeDisplay"><div class="takeReadout"><small>${live ? 'CURRENT NOTE' : 'INPUT LEVEL'}</small><b id="takePitch">—</b><span id="takeCents">Listening…</span><div class="takeMeter"><i></i></div><span id="takeIdentity"></span></div><canvas aria-label="Rolling microphone waveform and detected notes"></canvas></div>
   <div class="takeFoot row"><span id="takeHint"></span><span class="push"></span><span>Space to finish</span></div>`
  const q = (s) => root.querySelector(s)
  const canvas = q('canvas'),
    ctx = canvas.getContext('2d')
  const color = getComputedStyle(root)
  const get = (k, fallback) => color.getPropertyValue(k).trim() || fallback
  const ink = get('--ink', '#eeeeee'),
    green = get('--green', '#afe4a6'),
    blue = get('--blue', '#96c4fc'),
    dim = get('--dim', '#999')
  function changed(msg) {
    if (!active) return
    if (msg?.error) failure = 'Live notes unavailable. MIDI will be analyzed after recording.'
    else frame = msg
  }
  if (live)
    try {
      tracker = liveAnalysis(rate, bpm, changed)
    } catch {
      failure = 'Live notes unavailable. MIDI will be analyzed after recording.'
    }
  tap.onPcm = (block) => {
    levels[next++ % levels.length] = tap.peak
    tracker?.push(block)
  }
  function tick(ms) {
    if (!active || ms - drawAt < 42) return
    drawAt = ms
    const secs = tap.seconds,
      beat = (secs * bpm) / 60
    const pitch = frame?.pitch,
      cents = Math.round(frame?.cents || 0)
    q('#takeClock').textContent =
      String(Math.floor(secs / 60)).padStart(2, '0') + ':' + (secs % 60).toFixed(1).padStart(4, '0')
    q('#takePitch').textContent = live
      ? Number.isFinite(pitch)
        ? pitchName(pitch)
        : '—'
      : tap.peak
        ? Math.round(20 * Math.log10(tap.peak)) + ''
        : '—'
    q('#takeCents').textContent = live
      ? Number.isFinite(pitch)
        ? (cents > 0 ? '+' : '') + cents + ' cents  ·  ' + (frame?.count || 0) + ' notes'
        : (frame?.count || 0) + ' notes'
      : 'dBFS · peak'
    q('.takeMeter i').style.width = Math.min(100, Math.sqrt(tap.peak) * 100) + '%'
    const guess = part !== 'auto' ? part : frame?.guess
    q('#takeIdentity').textContent =
      part === 'auto'
        ? inputParts[guess]
          ? 'Possible ' + inputParts[guess].split(' ·')[0].toLowerCase()
          : live
            ? 'Listening…'
            : mode === 'audio'
              ? 'Audio only'
              : 'Identify on stop'
        : inputParts[part].split(' ·')[0]
    q('#takeHint').textContent =
      tap.peak >= 0.995
        ? 'Input clipping · turn down the input gain'
        : failure ||
          (live
            ? 'Follow one voice or instrument. Change the score after stopping.'
            : mode === 'post'
              ? 'Analysis starts when you stop.'
              : 'The original recording stays available for MIDI conversion.')
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (w < 5 || h < 5) return
    const dpr = Math.min(devicePixelRatio || 1, 2)
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const notes = frame?.notes || []
    const edge = w - 26,
      window = 8,
      px = edge / window
    const top = live ? Math.floor(h * 0.65) : 0
    ctx.font = '11px "Segoe UI", sans-serif'
    ctx.textBaseline = 'middle'
    for (let b = Math.floor(beat); b >= beat - window; b--) {
      const x = Math.floor(edge + (b - beat) * px)
      ctx.fillStyle = dim
      ctx.globalAlpha = b % 4 === 0 ? 0.27 : 0.12
      ctx.fillRect(x, 0, 1, h)
    }
    ctx.globalAlpha = 1
    const recent = notes.filter((n) => n.start + n.duration > beat - window)
    if (recent.length) {
      const min = Math.min(...recent.map((n) => n.pitch)),
        max = Math.max(...recent.map((n) => n.pitch))
      const step = Math.min(17, (top - 13) / Math.max(7, max - min + 1))
      const center = (max + min) / 2
      for (const n of recent) {
        const x = Math.max(0, edge + (n.start - beat) * px),
          width = Math.min(edge, edge + (n.start + n.duration - beat) * px) - x
        const y = top * 0.5 + (center - n.pitch) * step
        if (width <= 0) continue
        ctx.fillStyle = green
        ctx.globalAlpha = n === notes.at(-1) && pitch === n.pitch ? 1 : 0.75
        ctx.beginPath()
        ctx.roundRect(x, y - 5, Math.max(2, width - 1), 10, 2)
        ctx.fill()
        if (width > 28 && step >= 12) {
          ctx.fillStyle = '#111820'
          ctx.font = 'bold 10px "Segoe UI"'
          ctx.fillText(pitchName(n.pitch), x + 3, y)
        }
      }
    } else if (live) {
      ctx.fillStyle = dim
      ctx.globalAlpha = 0.8
      ctx.fillText('Sing or play a note…', 20, top * 0.5)
    }
    ctx.globalAlpha = 1
    const baseline = top + (h - top) / 2,
      dx = (((px * 2048) / rate) * bpm) / 60
    ctx.fillStyle = blue
    for (let j = 0; j < Math.min(levels.length, next); j++) {
      const x = edge - (j + 1) * dx
      if (x < 0) break
      const amp = Math.max(1, Math.sqrt(levels[(next - 1 - j) % levels.length]) * (h - top) * 0.46)
      ctx.fillRect(x, baseline - amp, Math.max(1, dx - 0.9), 2 * amp)
    }
    ctx.fillStyle = ink
    ctx.fillRect(edge, 1, 1, h)
  }
  function hide() {
    active = false
    tap.onPcm = null
    root.hidden = true
    root.replaceChildren()
  }
  return {
    tick,
    get frame() {
      return frame
    },
    cancel() {
      hide()
      tracker?.cancel()
    },
    stop() {
      hide()
      return tracker?.finish().catch(() => null) ?? Promise.resolve(null)
    },
  }
}
