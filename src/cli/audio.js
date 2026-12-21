import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { AudioWorkletNode, OfflineAudioContext as NativeOfflineContext } from 'node-web-audio-api'
import { sidechainSources } from '../dynamics.js'
import { decodeAIFF, isAIFF } from '../aiff.js'
import { decodeCAF, isCAF } from '../caf.js'
import { freezeTrack } from '../freeze.js'
import { bars, instruments, normalize } from '../music.js'
import { audible, render, wav } from '../sound.js'
import { clipWindow, transcriptionSource } from '../reverse-clip.js'
import { receiver } from '../transcribe-worker.js'

const rate = 44100
const maxAsset = 256 * 1024 * 1024
const maxDecoded = 512 * 1024 * 1024

// Some N-API runtimes expose a snapshot from getChannelData when external
// typed arrays are unavailable. Probe once and explicitly commit generated
// audio in those runtimes. Browsers keep using their live channel views.
let needsCopy
class OfflineAudioContext extends NativeOfflineContext {
  workletNode = AudioWorkletNode
  async loadDynamics() {
    // The worklet loader accepts blob URLs across packaged and Windows paths.
    const code = await readFile(new URL('../dynamics-processor.js', import.meta.url))
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    try {
      await this.audioWorklet.addModule(url)
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  commitChannel(buffer, channel, data) {
    if (needsCopy === undefined) {
      const probe = this.createBuffer(1, 1, rate)
      probe.getChannelData(0)[0] = 1
      needsCopy = probe.getChannelData(0)[0] !== 1
    }
    if (needsCopy) buffer.copyToChannel(data, channel)
  }
}

function checkTempo(bpm) {
  if (!Number.isFinite(bpm) || bpm < 20 || bpm > 999) throw Error('Choose a tempo between 20 and 999 BPM.')
}

function snapshot(project, media) {
  if (!(media instanceof Map)) throw Error('Expected a map of embedded audio.')
  checkTempo(project?.bpm)
  if (!Array.isArray(project.tracks) || project.tracks.length > 1024)
    throw Error('Expected a project with up to 1,024 tracks.')
  for (const lane of project.tracks)
    if (!Object.hasOwn(instruments, lane?.instrument)) throw Error('Unsupported track instrument.')
  return normalize(project)
}

// A permissive decoder can silently play just the intact prefix of a truncated
// recording. Check the declared chunk bounds before handing a WAVE to it.
function checkWave(bytes, budget) {
  if (bytes.toString('ascii', 0, 4) !== 'RIFF') return
  if (bytes.toString('ascii', 8, 12) !== 'WAVE') throw Error('Expected RIFF WAVE audio.')
  const end = 8 + bytes.readUInt32LE(4)
  if (end > bytes.length) throw Error('Truncated WAV file.')
  let frames = 0,
    channels = 0,
    stride = 0,
    hz = 0
  for (let at = 12; at < end;) {
    if (at + 8 > end) throw Error('Truncated WAV chunk header.')
    const id = bytes.toString('ascii', at, at + 4)
    const length = bytes.readUInt32LE(at + 4)
    at += 8
    if (at + length > end) throw Error('Truncated WAV chunk.')
    if (id === 'fmt ') {
      if (length < 16 || channels) throw Error('Invalid WAV format.')
      const format = bytes.readUInt16LE(at)
      channels = bytes.readUInt16LE(at + 2)
      hz = bytes.readUInt32LE(at + 4)
      stride = bytes.readUInt16LE(at + 12)
      const bits = bytes.readUInt16LE(at + 14)
      if (
        ![1, 3, 65534].includes(format) ||
        !channels ||
        channels > 32 ||
        hz < 8000 ||
        hz > 192000 ||
        ![8, 16, 24, 32, 64].includes(bits) ||
        stride !== (bits / 8) * channels
      )
        throw Error('Unsupported WAV format. Use PCM or float audio.')
    } else if (id === 'data') {
      if (!stride || !length || frames || length % stride) throw Error('Invalid WAV sample data.')
      frames = length / stride
    }
    at += length + (length & 1)
  }
  if (!frames) throw Error('Missing WAV samples.')
  if (Math.ceil((frames * rate) / hz) * channels * 4 > budget)
    throw Error('Decoded project audio exceeds 512 MiB.')
}

async function decode(input, budget = maxDecoded) {
  if (input instanceof ArrayBuffer) input = new Uint8Array(input)
  if (!(input instanceof Uint8Array) || !input.byteLength || input.byteLength > maxAsset)
    throw Error('Expected audio bytes up to 256 MiB.')
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength)
  checkWave(bytes, budget)
  // Never pass a pooled Buffer's full backing store to a decoder. In an
  // unpacked project it also contains the other recordings and project data.
  const ctx = new OfflineAudioContext(2, 1, rate)
  let decoded
  try {
    if (isAIFF(bytes)) decoded = decodeAIFF(ctx, bytes)
    else if (isCAF(bytes)) decoded = decodeCAF(ctx, bytes)
    else decoded = await ctx.decodeAudioData(Uint8Array.from(bytes).buffer)
  } catch (cause) {
    throw Error('Unsupported or damaged audio. Try a PCM WAV file.', { cause })
  }
  if (!decoded.length || !Number.isFinite(decoded.duration) || decoded.duration <= 0)
    throw Error('No playable audio samples.')
  if (decoded.length * decoded.numberOfChannels * 4 > budget)
    throw Error('Decoded project audio exceeds 512 MiB.')
  for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
    const samples = decoded.getChannelData(ch)
    for (let i = 0; i < samples.length; i++)
      if (!Number.isFinite(samples[i])) throw Error('Invalid audio samples.')
  }
  return decoded
}

export async function audioDuration(bytes) {
  return (await decode(bytes)).duration
}

export async function renderWav(project, media = new Map(), { track, seconds } = {}) {
  const p = snapshot(project, media)
  if (track !== undefined) {
    if (!Number.isInteger(track) || track < 1 || track > p.tracks.length)
      throw Error('Choose an existing track, starting at 1.')
    for (const [i, lane] of p.tracks.entries()) {
      lane.solo = i === track - 1
      if (lane.solo) lane.mute = false
    }
  }
  if (seconds !== undefined && (!Number.isFinite(seconds) || seconds < 1 / rate || seconds > 1800))
    throw Error('Choose a render duration of at least one sample and up to 1,800 seconds.')
  const duration = Math.min((bars(p) * 240) / p.bpm + 2.5, seconds ?? Infinity)
  if (duration > 1800) throw Error('Render a selection up to 30 minutes.')

  // Limit the bank to audible clips in the requested time range. This also
  // keeps independent renders with identical media IDs isolated.
  const buffers = new Map()
  let used = 0
  const keys = sidechainSources(p)
  for (const [i, lane] of p.tracks.entries()) {
    if (!keys.has(i) && (!audible(p, lane) || lane.volume <= -60)) continue
    for (const c of lane.clips) {
      if (c.start >= (duration * p.bpm) / 60) continue
      const recording = c.audioId || (lane.instrument === 'audio' && !c.notes.length)
      if (c.offline || (recording && (!c.audioId || !media.has(c.audioId))))
        throw Error('Missing embedded audio for ' + c.name + '. Relink it in CURE8 first.')
      if (!c.audioId) continue
      if (!buffers.has(c.audioId)) {
        const buffer = await decode(media.get(c.audioId), maxDecoded - used)
        used += buffer.length * buffer.numberOfChannels * 4
        buffers.set(c.audioId, buffer)
      }
      if (c.offset >= buffers.get(c.audioId).duration) throw Error('Clip starts beyond its audio source.')
    }
  }
  const mix = await render(p, rate, duration, { OfflineContext: OfflineAudioContext, buffers })
  const bytes = wav(mix)
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

export async function freeze(project, index, media) {
  const p = snapshot(project, media)
  if (!Number.isInteger(index) || !p.tracks[index]) throw Error('Choose an existing track to freeze.')
  const id = randomUUID()
  const stash = (bytes) => {
    media.set(id, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))
    return id
  }
  const result = await freezeTrack(p, index, stash, rate, OfflineAudioContext)
  p.tracks[index] = result.track
  return p
}

// In the CLI there is no UI thread to protect. Feed the same bounded chunks
// directly into the desktop worker's detector, without installing Worker globals.
export async function transcribeAudio(bytes, { bpm, mode = 'melody', grid = 0, source } = {}) {
  checkTempo(bpm)
  if (!['melody', 'harmony', 'drums'].includes(mode)) throw Error('Choose melody, harmony or drums.')
  if (!Number.isFinite(grid) || grid < 0 || grid > 4) throw Error('Check the MIDI grid.')
  const audio = await decode(bytes)
  const seconds = source ? (source.duration * 60) / bpm : audio.duration
  const duration = source ? source.duration : (seconds * bpm) / 60
  if (audio.sampleRate < 8000 || audio.sampleRate > 192000)
    throw Error('Transcription supports audio between 8 and 192 kHz.')
  if (duration < 0.01 || seconds < 0.025 || seconds > 600)
    throw Error('Choose between 25 ms and 10 minutes of audio.')
  let result
  const receive = receiver((message) => {
    if (message.error) throw Error(message.error)
    if (message.result) result = message.result
  })
  const { sampleRate } = audio
  const { start, frames } = clipWindow(audio, source ?? {}, seconds)
  if (start >= audio.length) throw Error('Clip starts beyond its recording.')
  const { buffer } = transcriptionSource(audio, source ?? {}, seconds)
  receive({ data: { plan: { sampleRate, frames, duration, mode, bpm, grid } } })
  for (let pos = 0; pos < frames; pos += 262144) {
    const channels = Array.from({ length: Math.min(2, audio.numberOfChannels) }, (_, i) => {
      const block = new Float32Array(Math.min(262144, frames - pos))
      const offset = pos + (source?.reversed ? 0 : start)
      if (offset < buffer.length) buffer.copyFromChannel(block, i, offset)
      return block
    })
    receive({ data: { channels } })
  }
  if (!result?.notes.length) throw Error('No notes detected. Try another mode or a clearer recording.')
  return result
}
