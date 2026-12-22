import { decodeAIFF, isAIFF } from './aiff.js'
import { decodeCAF, isCAF } from './caf.js'
import { captureMicrophone } from './microphone.js'
import { analyzeTake, cleanTake, liveAnalysis, sketchTake } from './take-analysis.js'
import { transcribe } from './transcribe.js'
import { detectBeats } from './voice-beats.js'

const limit = 30
const maxBytes = 24 * 1024 * 1024

function checkRate(rate) {
  if (!Number.isFinite(rate) || rate < 8000 || rate > 96000)
    throw Error('Choose a guide between 8 and 96 kHz.')
}

function checkTempo(bpm) {
  if (!Number.isFinite(bpm) || bpm < 20 || bpm > 999) throw Error('Check the project tempo.')
}

function guide(buffer) {
  const { numberOfChannels, length, sampleRate } = buffer ?? {}
  checkRate(sampleRate)
  if (
    ![1, 2].includes(numberOfChannels) ||
    !Number.isInteger(length) ||
    length < sampleRate * 0.15 ||
    length > sampleRate * limit
  )
    throw Error('Choose a mono or stereo guide between 150 ms and 30 seconds.')
  return buffer
}

export async function readGuide(file, ctx, signal) {
  signal?.throwIfAborted()
  if (!(file instanceof Blob) || file.size < 1 || file.size > maxBytes)
    throw Error('Choose a nonempty local guide up to 24 MB.')
  const data = new Uint8Array(await file.arrayBuffer())
  signal?.throwIfAborted()
  if (data.length !== file.size) throw Error('Could not read the guide.')
  let audio
  try {
    if (isAIFF(data)) audio = decodeAIFF(ctx, data)
    else if (isCAF(data)) audio = decodeCAF(ctx, data)
    else audio = await ctx.decodeAudioData(data.buffer)
  } catch {
    signal?.throwIfAborted()
    throw Error('Could not decode this guide. Try a mono or stereo WAV file.')
  }
  signal?.throwIfAborted()
  return guide(audio)
}

// Rolling, fixed-size lookback for live drum previews. Wait for enough of the
// decay to distinguish pops from vowels. A detected pitch is emitted once per
// attack, even when two successive syllables have the same pitch.
function liveNotes(rate, bpm, emit, warn) {
  const beats = bpm / 60
  const length = Math.ceil(rate * 0.13)
  const channels = [new Float32Array(length), new Float32Array(length)]
  let count = 0,
    lastPitch = -Infinity,
    lastHit = -Infinity,
    level = 0
  const pitch = liveAnalysis(
    rate,
    bpm,
    (frame) => {
      if (frame.error) return warn('Live pitch stopped. Finish the take to analyze it.')
      if (frame.count <= count) return
      const n = frame.notes.at(-1)
      // Give a sung note that starts under a drum time to outlast its ring.
      if (frame.pitch != null && Math.abs(n.start - lastHit) < 0.09 * beats && n.duration < 0.14 * beats)
        return
      count = frame.count
      if (frame.pitch == null || (Math.abs(n.start - lastHit) < 0.24 * beats && level < 0.05)) return
      lastPitch = n.start
      // A note's actual length is not known until release.
      emit({ ...n, duration: 0.25 * beats })
    },
    { voice: true, response: 'fast' },
  )
  return {
    cancel: pitch.cancel,
    push(pcm, seconds, peak) {
      level = peak
      pitch.push(pcm)
      const frames = pcm.length / 2
      for (const [c, channel] of channels.entries()) {
        channel.copyWithin(0, frames)
        for (let i = 0; i < frames; i++) channel[length - frames + i] = pcm[2 * i + c] / 32768
      }
      const hits = detectBeats(channels, rate, { bpm, duration: (length / rate) * beats })
      for (const hit of hits) {
        const age = length / rate - hit.start / beats
        const start = Math.max(0, (seconds - age) * beats)
        if (
          age < (hit.pitch === 36 ? 0.072 : 0.04) ||
          age > 0.095 ||
          start - lastHit < 0.075 * beats ||
          Math.abs(start - lastPitch) < 0.06 * beats
        )
          continue
        lastHit = start
        emit({ pitch: hit.pitch, start, duration: hit.duration, velocity: hit.velocity, unpitched: true })
      }
    },
  }
}

// Permission can remain unanswered indefinitely. Stop waiting on cancel.
// captureMicrophone also checks the signal on a late grant and closes the
// stream before starting its processor.
async function openTap(ctx, deviceId, stop, signal) {
  const pending = captureMicrophone(ctx, deviceId, stop, undefined, { signal })
  if (!signal) return pending
  let abort
  const cancelled = new Promise((_, reject) => {
    abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
  })
  try {
    return await Promise.race([pending, cancelled])
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

export async function listenGuide(ctx, { bpm, signal, deviceId, onNote, onTime, onWarning }) {
  signal?.throwIfAborted()
  checkRate(ctx.sampleRate)
  checkTempo(bpm)
  let tap,
    timer,
    live,
    complete,
    stopping = false,
    nextTime = 0
  const done = new Promise((resolve) => {
    complete = resolve
  })
  done.catch(() => {})
  const warn = (message) => {
    try {
      onWarning?.(message)
    } catch {}
  }
  const cancel = () => {
    tap.release()
    stop()
  }
  async function finish() {
    try {
      signal?.throwIfAborted()
      const bytes = await tap.finish()
      signal?.throwIfAborted()
      const raw = await ctx.decodeAudioData(bytes.buffer)
      signal?.throwIfAborted()
      if (tap.interrupted) warn('The input stopped early. Using the part captured so far.')
      // The last worklet quantum may straddle the limit.
      const size = limit * raw.sampleRate
      if (raw.length <= size) return guide(raw)
      const cut = ctx.createBuffer(raw.numberOfChannels, size, raw.sampleRate)
      for (let i = 0; i < raw.numberOfChannels; i++)
        cut.copyToChannel(raw.getChannelData(i).subarray(0, size), i)
      return guide(cut)
    } finally {
      signal?.removeEventListener('abort', cancel)
      tap.release()
    }
  }
  function stop() {
    if (stopping) return
    stopping = true
    clearTimeout(timer)
    live?.cancel()
    tap.onPcm = null
    complete(finish())
  }

  tap = await openTap(ctx, deviceId, stop, signal)
  try {
    signal?.throwIfAborted()
    signal?.addEventListener('abort', cancel, { once: true })
    if (onNote)
      live = liveNotes(
        ctx.sampleRate,
        bpm,
        (note) => {
          if (!stopping) onNote(note)
        },
        warn,
      )
    tap.onPcm = (pcm) => {
      const seconds = tap.seconds
      if (seconds >= limit) return stop()
      if (seconds >= nextTime) {
        nextTime = seconds + 0.035
        try {
          onTime?.(seconds, Math.min(1, tap.peak))
        } catch {
          onTime = null
        }
      }
      try {
        live?.push(pcm, seconds, tap.peak)
      } catch {
        live?.cancel()
        live = null
        warn('Live preview stopped. Your voice is still recording.')
      }
    }
    // Bound mic access even if the audio clock stalls.
    timer = setTimeout(stop, (limit + 0.5) * 1000)
    tap.start(ctx.currentTime, !!onNote)
    return { stop, done }
  } catch (error) {
    signal?.removeEventListener('abort', cancel)
    clearTimeout(timer)
    live?.cancel()
    tap.release()
    throw error
  }
}

// Workers only need read access to PCM slices. Avoid allocating a second
// AudioBuffer for each intermediate while keeping the user's guide untouched.
function view(channels, sampleRate) {
  return {
    sampleRate,
    numberOfChannels: channels.length,
    length: channels[0].length,
    copyFromChannel(out, index, start) {
      out.set(channels[index].subarray(start, start + out.length))
    },
  }
}

// A resonant pop or snare can ring at a detectable pitch. Check the share
// of sustained energy over each candidate using the two aligned masks.
function voiced(note, tonal, percussion, sampleRate, bpm) {
  if (note.pitch < 38 || note.pitch > 84) return false
  const scale = (sampleRate * 60) / bpm
  const start = Math.round(note.start * scale)
  const end = Math.min(tonal[0].length, Math.round((note.start + note.duration) * scale))
  let voice = 0,
    hit = 0
  for (let c = 0; c < tonal.length; c++)
    for (let i = start; i < end; i++) {
      voice += tonal[c][i] ** 2
      hit += percussion[c][i] ** 2
    }
  return voice > hit * 0.14
}

export async function analyzeGuide(buffer, { bpm, signal, clean = false, onProgress }) {
  signal?.throwIfAborted()
  const { length, sampleRate } = guide(buffer)
  checkTempo(bpm)
  const duration = (length / sampleRate) * (bpm / 60)
  const step = (from, to) => ({ signal, onProgress: (f) => onProgress?.(from + (to - from) * f) })
  let input = buffer
  if (clean) input = view((await cleanTake(input, step(0, 0.15))).channels, sampleRate)
  const { hits, tonal, percussion } = await sketchTake(input, bpm, {
    ...step(clean ? 0.15 : 0, 0.75),
    sketch: { duration },
  })
  // Unmasked pitch keeps fast syllables intact when no drums were detected.
  const options = step(0.75, 1)
  const { notes } = hits.length
    ? await transcribe(view(tonal, sampleRate), { ...options, bpm, mode: 'melody' })
    : await analyzeTake(input, bpm, { ...options, pitch: { voice: true } })
  signal?.throwIfAborted()
  const event = ({ pitch, start, velocity, duration: len }) => ({
    pitch,
    start,
    velocity,
    duration: Math.min(duration - start, len),
  })
  const melody = notes
    .map(event)
    .filter((n) => n.duration > 0 && (!hits.length || voiced(n, tonal, percussion, sampleRate, bpm)))
  const drums = hits.map((n) => ({ ...event(n), unpitched: true }))
  if (!melody.length && !drums.length)
    throw Error('No clear notes or hits. Try singing or beatboxing closer to the mic.')
  return { melody, drums }
}
