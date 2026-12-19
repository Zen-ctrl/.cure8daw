import { pitchName } from './music.js'
import { inputParts } from './take-model.js'
import { liveAnalysis } from './take-analysis.js'
import { capturePort } from './take-port.js'
import { voicePlayer } from './take-player.js'

export function monitorTake(root, tap, rate, bpm, settings, icon) {
  const { mode, part, port } = settings,
    live = mode === 'live'
  let frame = null,
    active = true,
    tracker = null,
    source = null,
    player,
    failure = '',
    drawAt = 0
  const levels = new Float32Array(2500)
  const times = new Float64Array(levels.length)
  let next = 0
  root.hidden = false
  root.innerHTML = `<div class="takeTop row"><span class="takeDot"></span><strong>Recording</strong><span class="takeMode">Original WAV${mode === 'audio' ? '' : live ? ' + live MIDI' : ' + MIDI after stop'}</span><span class="push"></span><span id="takeClock">00:00.0</span><button data-do="record" class="takeStop">${icon('Square')}Stop &amp; save</button></div>
   <div class="takeDisplay"><div class="takeReadout"><small>${live ? 'CURRENT NOTE' : 'INPUT LEVEL'}</small><b id="takePitch">—</b><span id="takeCents">Listening…</span><div class="takeMeter"><i></i></div><span id="takeIdentity"></span></div><canvas aria-label="Rolling microphone waveform and detected notes"></canvas></div>
   <div class="takeFoot row"><span id="takeHint"></span><span class="push"></span><span>Space to finish</span></div>`
  if (settings.sketch) root.querySelector('.takeMode').textContent = 'Original WAV + Voice sketch after stop'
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
    if (msg?.error) {
      player?.dispose()
      frame = null
      failure = 'Live notes unavailable. MIDI will be analyzed after recording.'
    } else {
      frame = msg
      player?.update(frame, tap.peak)
    }
  }
  if (live && !port)
    try {
      tracker = liveAnalysis(rate, bpm, changed, settings.pitch)
    } catch {
      failure = 'Live notes unavailable. MIDI will be analyzed after recording.'
    }
  tap.onPcm = (block) => {
    times[next % levels.length] = tap.seconds - block.length / (2 * rate)
    levels[next++ % levels.length] = tap.peak
    tracker?.push(block)
  }
  function tick(ms) {
    if (!active || ms - drawAt < 42) return
    drawAt = ms
    if (source) {
      frame = source.snapshot()
      failure = source.warning
    }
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
    q('#takeCents').textContent = port
      ? (frame?.count || 0) + ' MIDI notes'
      : live
        ? Number.isFinite(pitch)
          ? (cents > 0 ? '+' : '') + cents + ' cents  ·  ' + (frame?.count || 0) + ' notes'
          : (frame?.count || 0) + ' notes'
        : 'dBFS · peak'
    q('.takeMeter i').style.width = Math.min(100, Math.sqrt(tap.peak) * 100) + '%'
    const guess = part !== 'auto' ? part : frame?.guess
    const played = player?.current
    q('#takeIdentity').textContent = played
      ? 'Playing ' + played.label
      : port
        ? port.name || 'MIDI input'
        : part === 'auto'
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
          player?.warning ||
          (played ? 'Output · ' + played.pitches.map(pitchName).join('   ') : '') ||
          (port ? 'Recording MIDI input and microphone on separate tracks.' : '') ||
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
      ctx.fillText(port ? 'Waiting for MIDI…' : 'Sing or play a note…', 20, top * 0.5)
    }
    ctx.globalAlpha = 1
    const baseline = top + (h - top) / 2
    let end = edge
    ctx.fillStyle = blue
    for (let j = 0; j < Math.min(levels.length, next); j++) {
      const index = (next - 1 - j) % levels.length
      const x = edge - (((secs - times[index]) * bpm) / 60) * px
      const amp = Math.max(1, Math.sqrt(levels[index]) * (h - top) * 0.46)
      ctx.fillRect(x, baseline - amp, Math.max(1, end - x - 0.9), 2 * amp)
      if (x < 0) break
      end = x
    }
    ctx.fillStyle = ink
    ctx.fillRect(edge, 1, 1, h)
  }
  function hide() {
    active = false
    player?.dispose()
    tap.onPcm = null
    root.hidden = true
    root.replaceChildren()
  }
  return {
    start(ctx, when) {
      if (port) source = capturePort(port, bpm, ctx, when)
      else if (live && settings.performance && !failure) player = voicePlayer(ctx, settings)
    },
    get played() {
      return player?.current
    },
    detachPort() {
      player?.dispose()
      source?.cancel()
    },
    tick,
    get frame() {
      return frame
    },
    cancel() {
      hide()
      source?.cancel()
      tracker?.cancel()
    },
    stop() {
      hide()
      if (source) return Promise.resolve(source.finish(tap.seconds))
      return tracker?.finish().catch(() => null) ?? Promise.resolve(null)
    },
  }
}
