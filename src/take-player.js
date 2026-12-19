import { liveNote, midiVoice } from './take-performance.js'
import { createTakeSynth } from './take-synth.js'
import { captureMicrophone } from './microphone.js'
import { liveAnalysis } from './take-analysis.js'

export function voicePlayer(ctx, settings) {
  const { performance: plan, output } = settings
  let synth,
    midi,
    warning = '',
    disposed = false,
    current
  const warn = (text) => {
    warning = text
  }
  if (settings.monitor !== false) {
    try {
      synth = createTakeSynth(ctx, plan.patch)
    } catch {
      warn('Instrument unavailable. Pitch tracking continues.')
    }
  }
  if (output) {
    try {
      midi = midiVoice(output, plan, warn)
    } catch {
      warn('MIDI output unavailable. Local tracking continues.')
    }
  }
  function release() {
    current = null
    synth?.release()
    midi?.release()
  }
  return {
    get warning() {
      return warning
    },
    get current() {
      return current
    },
    update(frame, peak) {
      if (disposed) return
      const note = liveNote(frame, plan)
      if (!note) {
        if (current) release()
        return
      }
      current = note
      try {
        synth?.update(note)
      } catch {
        synth?.dispose()
        synth = null
        warn('Instrument unavailable. Pitch tracking continues.')
      }
      midi?.update(note, peak)
    },
    release,
    dispose() {
      if (disposed) return
      disposed = true
      current = null
      midi?.dispose()
      synth?.dispose()
    },
  }
}

// The preview never writes a recording, starts the transport or changes the
// project. A late permission response must not reopen an abandoned preview.
export function auditionVoice(ctx, device, bpm, settings, receive, sourceStream) {
  const cancel = new AbortController()
  let stopped = false,
    tap,
    tracker,
    player,
    timer
  function stop(reason) {
    if (stopped) return
    stopped = true
    cancel.abort()
    clearTimeout(timer)
    if (tap) tap.onPcm = null
    tap?.release()
    tracker?.cancel()
    player?.dispose()
    receive({ stopped: true, reason })
  }
  async function start() {
    try {
      tap = await captureMicrophone(ctx, device, () => stop('Input stopped.'), sourceStream, {
        audition: true,
        signal: cancel.signal,
      })
      if (stopped) return tap.release()
      player = voicePlayer(ctx, settings)
      tracker = liveAnalysis(
        ctx.sampleRate,
        bpm,
        (frame) => {
          if (stopped) return
          if (frame.error) return stop(frame.error)
          player.update(frame, tap.peak)
          receive({ pitch: frame.pitch, note: player.current, warning: player.warning })
        },
        settings.pitch,
      )
      tap.onPcm = (block) => tracker.push(block)
      tap.start(ctx.currentTime, true)
      timer = setTimeout(() => stop('Preview ended. Start again to keep playing.'), 90000)
    } catch (error) {
      stop(error.message || 'Could not preview this input.')
    }
  }
  start()
  return { stop }
}
