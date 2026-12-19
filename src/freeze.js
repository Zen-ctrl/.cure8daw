import { clip, instruments, trackUnits } from './music.js'
import { renderInstrument } from './sound.js'

export { thawTrack } from './music.js'

// Instrument polyphony can exceed unity before the channel fader. Preserve the
// mono bus as IEEE float WAV, including its headroom. No normalizing or limiting.
function floatWave(buffer) {
  const bytes = new Uint8Array(56 + buffer.length * 4)
  const view = new DataView(bytes.buffer)
  const tag = (at, s) => bytes.set(new TextEncoder().encode(s), at)
  tag(0, 'RIFF')
  view.setUint32(4, bytes.length - 8, true)
  tag(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 3, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, buffer.sampleRate, true)
  view.setUint32(28, buffer.sampleRate * 4, true)
  view.setUint16(32, 4, true)
  view.setUint16(34, 32, true)
  tag(36, 'fact')
  view.setUint32(40, 4, true)
  view.setUint32(44, buffer.length, true)
  tag(48, 'data')
  view.setUint32(52, buffer.length * 4, true)
  new Float32Array(bytes.buffer, 56).set(buffer.getChannelData(0))
  return bytes
}

// Caller owns the undoable track swap. Until the render and media write both
// succeed, the project and playing graph are untouched. Offline generation uses
// the instrument's envelopes but leaves mixer, filter and shared effects live.
export async function freezeTrack(p, index, stash, rate = 44100, OfflineContext) {
  const t = p.tracks[index]
  if (
    !t ||
    t.frozen ||
    t.instrument === 'audio' ||
    !Object.hasOwn(instruments, t.instrument) ||
    !t.clips.length ||
    t.clips.some((c) => c.audioId || c.offline || c.audioPath)
  )
    throw Error('Choose a MIDI instrument track without audio clips.')
  if (!Number.isInteger(rate) || rate < 8000 || rate > 192000 || !Number.isFinite(p.bpm) || p.bpm <= 0)
    throw Error('Unsupported freeze sample rate or tempo.')
  if (p.tracks.reduce((n, tr) => n + trackUnits(tr), 1) > 1500000)
    throw Error('Freezing would exceed the project size limit.')
  const start = t.clips.reduce((n, c) => Math.min(n, c.start), Infinity)
  const end = t.clips.reduce((n, c) => Math.max(n, c.start + c.duration), 0)
  const duration = end - start
  const release = t.instrument === 'drums' ? 0.36 : t.fx.release / 1000
  const seconds = (duration * 60) / p.bpm + release + 0.01
  const frames = Math.ceil(seconds * rate)
  if (
    !Number.isSafeInteger(frames) ||
    frames <= 0 ||
    duration < 0.01 ||
    duration > 1e6 ||
    seconds > 1800 ||
    56 + frames * 4 > 256 * 1024 * 1024
  )
    throw Error('Freeze a shorter track. The render must fit in 30 minutes and 256 MiB.')
  const frozen = { instrument: t.instrument, clips: t.clips.map((c) => ({ ...c })) }
  const track = { ...t, fx: { ...t.fx }, instrument: 'audio', frozen }
  const buffer = await renderInstrument(t, p.bpm, rate, start, frames, OfflineContext)
  const audioId = await stash(floatWave(buffer))
  if (typeof audioId !== 'string' || !audioId || audioId.length > 160)
    throw Error('Could not store the frozen recording.')
  const name = t.name.slice(0, 147) + ' · Frozen'
  track.clips = [
    { ...clip(name, start, duration), audioId, fileName: name + '.wav', offset: 0, offline: false },
  ]
  return { track, buffer }
}
