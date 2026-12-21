import { encodeExport, defaultRender } from '../render-options.js'
import { isAIFF, decodeAIFF } from '../aiff.js'
import { isCAF, decodeCAF } from '../caf.js'

const rate = 44100
const maxBytes = 10 * 1024 * 1024
const midi = (n) => Number.isInteger(n) && n >= 0 && n <= 127
const within = (n, lo, hi) => Number.isFinite(n) && n >= lo && n <= hi

function inspect(buffer) {
  if (
    !buffer ||
    typeof buffer.getChannelData !== 'function' ||
    (globalThis.AudioBuffer && !(buffer instanceof globalThis.AudioBuffer)) ||
    ![1, 2].includes(buffer.numberOfChannels) ||
    !within(buffer.sampleRate, 3000, 384000) ||
    !Number.isInteger(buffer.length) ||
    !within(buffer.length, 1, buffer.sampleRate * 15) ||
    !within(buffer.duration, 0, 15 + 1e-6)
  )
    throw Error('Choose a mono or stereo recording up to 15 seconds long.')
  let peak = 0
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const channel = buffer.getChannelData(c)
    if (!(channel instanceof Float32Array) || channel.length !== buffer.length)
      throw Error('Invalid sample data.')
    for (let i = 0; i < channel.length; i++) peak = Math.max(peak, Math.abs(channel[i]))
  }
  if (!Number.isFinite(peak)) throw Error('Invalid sample data.')
  if (peak < 1 / 32767) throw Error('The recording is silent. Choose an audible single note.')
  return buffer
}

// Decode only a file explicitly chosen by the user. No paths, redirects,
// plug-in code or network requests are involved.
export async function readSample(file, ctx) {
  if (!(file instanceof Blob) || !within(file.size, 1, maxBytes))
    throw Error('Choose a nonempty local recording up to 10 MB.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.length !== file.size || bytes.length > maxBytes) throw Error('Could not read the recording.')
  let audio
  try {
    if (isAIFF(bytes)) audio = decodeAIFF(ctx, bytes)
    else if (isCAF(bytes)) audio = decodeCAF(ctx, bytes)
    else audio = await ctx.decodeAudioData(bytes.buffer)
  } catch {
    throw Error('Could not decode this recording. Try a mono or stereo WAV file.')
  }
  return inspect(audio)
}

// Apply a shared attenuation only when overlapping voices would clip,
// preserving stereo balance and dynamics without touching the recording.
async function encode(buffer, bits) {
  const channels = [buffer.getChannelData(0), buffer.getChannelData(1)]
  let peak = 0
  for (const data of channels) {
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]))
  }
  if (!Number.isFinite(peak) || peak < 1 / 32767)
    throw Error('The rendered notes are silent. Check the recording, root note and MIDI velocities.')
  if (peak > 1) {
    const trim = 0.98 / peak
    for (const data of channels) {
      for (let i = 0; i < data.length; i++) data[i] *= trim
    }
  }
  return encodeExport(
    {
      length: buffer.length,
      sampleRate: rate,
      numberOfChannels: 2,
      getChannelData: (index) => channels[index],
    },
    { ...defaultRender, bits },
  )
}

// The outer duration is in seconds including the tail. Each MIDI event is
// in project beats. Play natural one-shots, never retrigger at the sample end.
export async function sampleWav(buffer, rootNote = 60, opts) {
  const { bpm, notes, duration, bits = 16, mode = 'gate', attackMs = 2, releaseMs = 35 } = opts ?? {}
  if (!['gate', 'loop', 'shot'].includes(mode) || !within(attackMs, 0, 1000) || !within(releaseMs, 0, 3000))
    throw Error('Invalid sample playback settings.')
  if (![16, 24].includes(bits)) throw Error('Choose 16-bit or 24-bit PCM.')
  if (!midi(rootNote)) throw Error('Choose a root MIDI note from 0 to 127.')
  if (!within(bpm, 20, 999)) throw Error('Choose a tempo between 20 and 999 BPM.')
  if (!within(duration, 1 / rate, 180))
    throw Error('Render a selection up to 180 seconds including the tail.')
  if (!Array.isArray(notes) || !notes.length || notes.length > 8192)
    throw Error('Choose a MIDI track with 1 to 8192 notes.')
  inspect(buffer)
  const beat = 60 / bpm
  const events = []
  for (const n of notes) {
    if (
      !n ||
      !midi(n.pitch) ||
      !within(n.velocity, 0, 1) ||
      !within(n.start, 0, duration / beat) ||
      !Number.isFinite(n.duration) ||
      n.duration <= 0 ||
      (n.start + n.duration) * beat > duration + 1e-6
    )
      throw Error('A MIDI note falls outside the render window or valid note range.')
    if (!n.velocity) continue
    const start = n.start * beat
    const ratio = 2 ** ((n.pitch - rootNote) / 12)
    const gate = n.duration * beat
    const length = Math.min(
      mode === 'loop' ? Infinity : buffer.duration / ratio,
      duration - start,
      mode === 'shot' ? Infinity : gate + releaseMs / 1000,
    )
    if (length >= 1 / rate) events.push({ start, ratio, length, gate, velocity: n.velocity })
  }
  if (!events.length) throw Error('Choose a track with audible MIDI notes.')
  const context = new OfflineAudioContext(2, Math.ceil(duration * rate), rate)
  for (const { start, ratio, length, gate, velocity } of events) {
    const src = context.createBufferSource()
    const env = context.createGain()
    src.buffer = buffer
    if (mode === 'loop') src.loop = true
    src.playbackRate.value = ratio
    src.connect(env)
    env.connect(context.destination)
    const end = start + length
    const attack = start + Math.min(attackMs / 1000, length / 2, mode === 'shot' ? length : gate)
    const release = Math.max(
      attack,
      mode === 'shot'
        ? end - Math.min(releaseMs / 1000, length / 2)
        : Math.min(start + gate, end - Math.min(0.006, length / 4)),
    )
    env.gain.setValueAtTime(0, start)
    env.gain.linearRampToValueAtTime(velocity, attack)
    env.gain.setValueAtTime(velocity, release)
    env.gain.linearRampToValueAtTime(0, end)
    src.start(start)
    src.stop(end)
  }
  return encode(await context.startRendering(), bits)
}
