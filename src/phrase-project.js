import { clip, note, track, project } from './music.js'
import { render, encodeMix } from './sound.js'
import { defaultRender, encodeExport } from './render-options.js'
import { renderPhrase, renderPhraseBuffer } from './phrase-sound.js'
import { clipWindow } from './reverse-clip.js'

export function guideFromClip(ctx, buffer, clip, bpm) {
  const { start, end, reversed } = clipWindow(buffer, clip, (clip.duration * 60) / bpm)
  const frames = Math.min(end, buffer.length) - start
  if (
    start < 0 ||
    !Number.isSafeInteger(frames) ||
    frames < buffer.sampleRate * 0.15 ||
    frames > buffer.sampleRate * 30 ||
    ![1, 2].includes(buffer.numberOfChannels)
  )
    throw Error('Choose a voice clip between 150 ms and 30 seconds.')
  const out = ctx.createBuffer(buffer.numberOfChannels, frames, buffer.sampleRate)
  for (let i = 0; i < buffer.numberOfChannels; i++) {
    const copy = out.getChannelData(i)
    buffer.copyFromChannel(copy, i, start)
    if (reversed) copy.reverse()
  }
  return out
}

function span(notes) {
  return notes.reduce((end, n) => Math.max(end, n.start + n.duration), 0)
}
function backingLanes(phrase, start, index) {
  const tracks = []
  for (const instrument of ['drums', 'bass']) {
    const notes = phrase[instrument]
    if (!notes.length) continue
    const title = instrument === 'drums' ? 'Sampler · Drums' : 'Sampler · Bass'
    const t = track(title, instrument, index + tracks.length, [clip(title, start, span(notes), notes)])
    t.volume = -10
    tracks.push(t)
  }
  return tracks
}
function waveLane(title, start, index, buffer, bpm, mute) {
  const c = clip(title, start, (buffer.duration * bpm) / 60)
  c.fileName = title.replace(/\.(wav|mp3|flac|ogg|m4a|mp4|aiff?|caf)$/i, '') + '.wav'
  c.offset = 0
  const lane = track(title, 'audio', index, [c])
  lane.mute = mute
  return lane
}

// Only retain explicitly requested originals. The local guide is never
// sent to the assistant or passed to the downloadable stem pipeline.
async function preserve(buffer, bits) {
  if ([44100, 48000, 88200, 96000].includes(buffer.sampleRate)) {
    return encodeExport(buffer, {
      ...defaultRender,
      rate: buffer.sampleRate,
      bits,
      channels: buffer.numberOfChannels,
    })
  }
  return encodeMix(buffer)
}

export async function preparePhrase({
  source,
  points,
  settings,
  phrase,
  guide,
  keepSource,
  name,
  project,
  commit,
  active,
  signal,
  anchor,
}) {
  const { bpm, bits } = settings
  const print = await renderPhrase(source, points, phrase.events, settings, signal)
  const waves = []
  for (const [title, buffer] of [
    ['Sampler · Sound', keepSource && source],
    ['Sampler · Voice guide', guide],
  ]) {
    if (!buffer) continue
    waves.push({ title, buffer, bytes: await preserve(buffer, bits) })
    signal.throwIfAborted()
  }
  waves.push({ ...print, title: 'Sampler · ' + name })
  signal.throwIfAborted()
  return commit((playhead) => {
    const start = anchor ?? playhead
    const notes = phrase.events.map((n) => ({
      ...note(n.pitch, n.start, n.duration, n.velocity),
      slice: n.slice,
      reverse: !!n.reverse,
      unpitched: !!n.unpitched,
    }))
    const pattern = clip('Voice cuts · ' + name, start, span(notes), notes)
    pattern.voiceMap = { root: settings.root, edges: points.map((v) => v / source.duration) }
    const i = project.tracks.length
    const trigger = track(pattern.name, notes.every((n) => n.unpitched) ? 'drums' : 'piano', i, [pattern])
    trigger.mute = true
    const additions = [trigger, ...backingLanes(phrase, start, i + 1)]
    for (const w of waves)
      additions.push(waveLane(w.title, start, i + additions.length, w.buffer, bpm, w !== waves.at(-1)))
    return { additions, bytes: waves.map((w) => w.bytes), buffer: waves.map((w) => w.buffer) }
  }, active)
}

// Use the same stock synthesizers, gain staging and note lengths as the
// timeline, but never insert scratch audio in a project's media map.
export async function auditionPhrase(source, points, settings, phrase, signal) {
  const buffer = await renderPhraseBuffer(source, points, phrase.events, settings, signal)
  const p = project()
  p.master = 0
  p.bpm = settings.bpm
  p.tracks = backingLanes(phrase, 0, 0)
  if (!p.tracks.length) return buffer
  const lane = waveLane('Preview', 0, p.tracks.length, buffer, p.bpm, false)
  lane.clips[0].audioId = 'preview'
  p.tracks.push(lane)
  const duration = Math.max(
    buffer.duration,
    (Math.max(span(phrase.drums), span(phrase.bass)) * 60) / p.bpm + 0.4,
  )
  const out = await render(p, 44100, duration, { buffers: new Map([['preview', buffer]]) })
  signal.throwIfAborted()
  return out
}
