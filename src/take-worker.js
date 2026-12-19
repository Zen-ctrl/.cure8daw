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
  working,
  position = 0
self.onmessage = ({ data }) => {
  try {
    if (data.plan) {
      plan = data.plan
      if (plan.mode === 'clean') {
        working = Array.from({ length: plan.count }, () => new Float32Array(plan.length))
      } else tracker = new PitchTracker(plan.rate, plan.bpm, plan.pitch)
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
    if (!working) return self.postMessage({ result: tracker.finish() })
    const { channels, peak } = cleanRecording(working, plan.rate, { inPlace: true })
    self.postMessage(
      { result: { channels, peak } },
      channels.map((c) => c.buffer),
    )
  } catch (error) {
    self.postMessage({ error: error.message || 'Take analysis failed.' })
  }
}
