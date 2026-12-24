import { PitchTracker } from './take-pitch.js'
import { cleanRecording } from './take-clean.js'

// Match the integer samples sent to the live worker when re-reading a
// recorded WAV. Web Audio decodes signed 16-bit samples by dividing by 32768.
function sample(x) {
  if (!Number.isFinite(x)) throw Error('Audio contains invalid PCM samples.')
  return Math.max(-32768, Math.min(32767, Math.round(x * 32768)))
}

function analyze(channels) {
  const [left, right = left] = channels
  const pair = new Int16Array(4096)
  for (let start = 0; start < left.length; start += 2048) {
    const n = Math.min(2048, left.length - start)
    for (let i = 0; i < n; i++) {
      pair[2 * i] = sample(left[start + i])
      pair[2 * i + 1] = sample(right[start + i])
    }
    tracker.push(pair.subarray(0, 2 * n))
  }
}

let plan,
  tracker,
  contour,
  working,
  position = 0
self.onmessage = async ({ data }) => {
  try {
    if (data.plan) {
      plan = data.plan
      if (plan.mode === 'clean' || plan.mode === 'sketch') {
        working = Array.from({ length: plan.count }, () => new Float32Array(plan.length))
      } else tracker = new PitchTracker(plan.rate, plan.bpm, plan.pitch)
      if (plan.mode === 'trace') {
        contour = new Float32Array(Math.ceil(plan.length / (tracker.hop * tracker.stride)))
        tracker.onPitch = (i, pitch) => { contour[i] = pitch }
      }
      if (plan.mode !== 'live') self.postMessage({ more: true })
      return
    }
    if (plan.mode === 'live') {
      if (data.finish) self.postMessage({ result: tracker.finish() })
      else self.postMessage({ frame: tracker.push(data.samples) })
      return
    }
    if (working) {
      for (let i = 0; i < working.length; i++) working[i].set(data.channels[i], position)
    } else analyze(data.channels)
    position += data.channels[0].length
    if (position < plan.length) return self.postMessage({ more: true })
    if (!working) {
      const result = tracker.finish()
      if (!contour) return self.postMessage({ result })
      result.contour = contour
      result.interval = tracker.hop * tracker.stride / plan.rate
      return self.postMessage({ result }, [contour.buffer])
    }
    if (plan.mode === 'sketch') {
      const { splitVoice } = await import('./voice-masks.js')
      const { detectBeats } = await import('./voice-beats.js')
      const { rate, bpm, sketch } = plan
      const { tonal, percussion } = sketch.beatsOnly
        ? { tonal: [], percussion: working }
        : splitVoice(working, rate, (progress) => self.postMessage({ progress: progress * 0.93 }))
      const attacks = []
      const params = { ...sketch, bpm, attacks, tonal: sketch.beatsOnly ? undefined : tonal }
      const hits = detectBeats(percussion, rate, params)
      if (sketch.beatsOnly) return self.postMessage({ result: { hits } })
      return self.postMessage(
        { result: { tonal, percussion, hits, attacks } },
        [...tonal, ...percussion].map((x) => x.buffer),
      )
    }
    const { channels, peak } = cleanRecording(working, plan.rate, { inPlace: true })
    self.postMessage(
      { result: { channels, peak } },
      channels.map((c) => c.buffer),
    )
  } catch (error) {
    self.postMessage({ error: error.message || 'Take analysis failed.' })
  }
}
