import { defaultRender, encodeExport } from './render-options.js'

const rate = 44100
const within = (x, lo, hi) => Number.isFinite(x) && x >= lo && x <= hi
const midi = (x) => Number.isInteger(x) && within(x, 0, 127)
const cache = new WeakMap()

// Sampler supplies a private, immutable copy of the trimmed sound. Keep only
// the current cuts, so re-slicing a long recording doesn't accumulate buffers.
function source(buffer) {
  if (cache.has(buffer)) return cache.get(buffer)
  if (
    !buffer ||
    ![1, 2].includes(buffer.numberOfChannels) ||
    !within(buffer.sampleRate, 3000, 384000) ||
    !Number.isInteger(buffer.length) ||
    !within(buffer.length, 1, buffer.sampleRate * 15) ||
    !within(buffer.duration, 0, 15 + 1e-6) ||
    Math.round(buffer.duration * buffer.sampleRate) !== buffer.length
  )
    throw Error('Choose a mono or stereo sample up to 15 seconds long.')

  // 2 ms energy bins. Include high-frequency changes to pick up consonants
  // and hats over a sustained bass. Combine powers so stereo cannot cancel.
  const step = Math.round(buffer.sampleRate * 0.002)
  const levels = new Float64Array(Math.ceil(buffer.length / step))
  let peak = 0
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c)
    if (!(data instanceof Float32Array) || data.length !== buffer.length) throw Error('Invalid sample data.')
    let last = data[0]
    for (let i = 0; i < levels.length; i++) {
      let sum = 0
      const end = Math.min((i + 1) * step, data.length)
      for (let j = i * step; j < end; j++) {
        const x = data[j]
        peak = Math.max(peak, Math.abs(x))
        sum += x * x + 4 * (x - last) ** 2
        last = x
      }
      levels[i] += sum
    }
  }
  if (!Number.isFinite(peak) || peak < 1 / 32767) throw Error('The selected sample is silent or unreadable.')
  const entry = { step, levels, pieces: new Map() }
  cache.set(buffer, entry)
  return entry
}

// Look near each division for an attack stronger than its preceding 20 ms.
// Leave even divisions in place where there is no convincing transient.
export function slicePoints(buffer, count, smart = true) {
  const { step, levels } = source(buffer)
  if (!Number.isInteger(count) || !within(count, 1, Math.min(16, buffer.length)))
    throw Error('Choose 1 to 16 slices with at least one frame each.')
  const width = buffer.length / count
  const points = [0]
  const threshold = Math.sqrt(Math.max(...levels)) * 0.025
  for (let n = 1; n < count; n++) {
    const center = width * n
    let frame = Math.round(center),
      best = threshold
    if (smart && width >= 20 * step) {
      const end = Math.min(levels.length - 6, (center + width * 0.46) / step)
      for (let i = Math.ceil((center - width * 0.46) / step); i < end; i++) {
        let before = 0,
          after = 0
        for (let j = i - 10; j < i; j++) before += levels[j]
        for (let j = i; j < i + 6; j++) after += levels[j]
        const rise = Math.sqrt((after + 2 * levels[i]) / 8) - 1.5 * Math.sqrt(before / 10)
        const score = rise * (1 - Math.abs(i * step - center) / width)
        if (score > best) {
          best = score
          frame = (i - 1) * step // short lead-in keeps the hit out of the fade-in
        }
      }
    }
    points.push(frame / buffer.sampleRate)
  }
  points.push(buffer.duration)
  return points
}

function setup(buffer, points, settings = {}) {
  const entry = source(buffer)
  if (!Array.isArray(points) || !within(points.length, 2, 17) || points[0] !== 0)
    throw Error('Choose a valid set of slice points.')
  const frames = []
  for (const point of points) {
    const frame = Math.round(point * buffer.sampleRate)
    if (!within(point, 0, buffer.duration + 1e-6) || frame <= frames.at(-1))
      throw Error('Slice points must be in order and at least one frame apart.')
    frames.push(frame)
  }
  if (frames.at(-1) !== buffer.length) throw Error('The last slice must end at the sample boundary.')
  const {
    root = 60,
    bpm = 120,
    mode = 'gate',
    bits = 24,
    attackMs = settings.attack ?? 2,
    releaseMs = settings.release ?? 35,
  } = settings
  if (
    !midi(root) ||
    !within(bpm, 20, 999) ||
    !['gate', 'loop', 'shot'].includes(mode) ||
    ![16, 24].includes(bits) ||
    !within(attackMs, 0, 1000) ||
    !within(releaseMs, 0, 3000)
  )
    throw Error('Check the sampler pitch, tempo, playback and render settings.')
  const key = frames.join(',') + (mode === 'loop' ? 'L' : '')
  if (entry.key !== key) {
    entry.key = key
    entry.pieces.clear()
  }
  return {
    buffer,
    frames,
    pieces: entry.pieces,
    root,
    beat: 60 / bpm,
    mode,
    bits,
    attack: attackMs / 1000,
    release: releaseMs / 1000,
  }
}

function plan({ buffer, frames, root, beat, mode, attack, release }, event) {
  if (
    !event ||
    !midi(event.pitch) ||
    !Number.isInteger(event.slice) ||
    !within(event.slice, 0, frames.length - 2) ||
    !within(event.velocity, 0, 1) ||
    ![undefined, true, false].includes(event.reverse) ||
    ![undefined, true, false].includes(event.unpitched) ||
    !within(event.start, 0, 90 / beat) ||
    !within(event.duration, 0.000001, 90 / beat) ||
    (event.start + event.duration) * beat > 90 + 1e-6
  )
    throw Error('Check the slice, pitch, velocity and timing of each note. Use a phrase up to 90 seconds.')
  const ratio = event.unpitched ? 1 : 2 ** ((event.pitch - root) / 12)
  const natural = (frames[event.slice + 1] - frames[event.slice]) / buffer.sampleRate / ratio
  const gate = event.duration * beat
  const length = mode === 'shot' ? natural : Math.min(mode === 'loop' ? Infinity : natural, gate + release)
  const start = event.start * beat
  if (start + length > 90 + 1e-6)
    throw Error('The phrase exceeds 90 seconds including tails. Try shorter slices or Follow note length.')
  const rise = Math.min(Math.max(attack, 0.001), length / 2, mode === 'shot' ? length : gate)
  const fade =
    mode === 'shot'
      ? Math.min(Math.max(release, 0.002), length / 2)
      : Math.min(length - rise, Math.max(length - gate, Math.min(0.004, length / 4)))
  return { ...event, start, ratio, length, rise, fade }
}

// Isolate exact frames before resampling. Neither reverse nor interpolation
// at the cut can pull samples from an adjacent chop. Fade abrupt loop seams.
function cut(ctx, { buffer, pieces, frames, mode }, { slice, reverse }) {
  const key = reverse ? -slice - 1 : slice
  if (pieces.has(key)) return pieces.get(key)
  const from = frames[slice],
    length = frames[slice + 1] - from
  const out = ctx.createBuffer(buffer.numberOfChannels, length, buffer.sampleRate)
  const fade = Math.min(Math.floor(length / 8), Math.round(buffer.sampleRate * 0.001))
  let seam = false
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const samples = out.getChannelData(c)
    samples.set(buffer.getChannelData(c).subarray(from, from + length))
    if (reverse) samples.reverse()
    if (Math.abs(samples[0] - samples[length - 1]) > 0.02) seam = true
  }
  if (mode === 'loop' && seam) {
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const samples = out.getChannelData(c)
      for (let i = 0; i < fade; i++) {
        samples[i] *= i / fade
        samples[length - i - 1] *= i / fade
      }
    }
  }
  pieces.set(key, out)
  return out
}

function schedule(ctx, destination, params, hit, when, live = false) {
  const src = ctx.createBufferSource()
  const env = ctx.createGain()
  src.buffer = cut(ctx, params, hit)
  src.loop = params.mode === 'loop'
  src.playbackRate.value = hit.ratio
  src.connect(env).connect(destination)
  const start = live ? Math.max(ctx.currentTime, when) : when
  const end = start + hit.length
  const gain = env.gain
  gain.setValueAtTime(0, start)
  gain.linearRampToValueAtTime(hit.velocity, start + hit.rise)
  gain.setValueAtTime(hit.velocity, end - hit.fade)
  gain.linearRampToValueAtTime(0, end)
  src.start(start)
  src.stop(end)
  if (!live) return
  let stopped = false
  src.onended = () => {
    src.disconnect()
    env.disconnect()
  }
  return () => {
    const now = ctx.currentTime
    if (stopped || now >= end) return
    stopped = true
    if (now > start) {
      const level = hit.velocity * Math.min(1, (now - start) / hit.rise, (end - now) / hit.fade)
      gain.cancelScheduledValues(now)
      gain.setValueAtTime(level, now)
      gain.linearRampToValueAtTime(0, Math.min(end, now + 0.004))
    }
    src.stop(now > start ? Math.min(end, now + 0.004) : now)
  }
}

// Live timing comes from the input clock. The event's beat offset applies
// only when printing the complete phrase.
export function playSlice(ctx, destination, buffer, points, event, settings, when = ctx.currentTime) {
  if (!Number.isFinite(when) || when < 0) throw Error('Invalid preview time.')
  const params = setup(buffer, points, settings)
  return schedule(ctx, destination, params, plan(params, event), when, true)
}

export async function renderPhraseBuffer(buffer, points, events, settings, signal) {
  signal?.throwIfAborted()
  if (!Array.isArray(events) || !within(events.length, 1, 1024))
    throw Error('Choose a phrase with 1 to 1024 notes.')
  const params = setup(buffer, points, settings)
  const hits = Array.from(events, (e) => plan(params, e)).filter(
    (e) => e.velocity > 0 && e.length >= 1 / rate,
  )
  if (!hits.length) throw Error('Choose at least one audible slice.')
  const duration = Math.max(...hits.map((e) => e.start + e.length))
  const ctx = new OfflineAudioContext(2, Math.ceil(duration * rate), rate)
  for (const hit of hits) schedule(ctx, ctx.destination, params, hit, hit.start)
  const output = await ctx.startRendering()
  signal?.throwIfAborted()

  // One linked gain protects against clipping without flattening dynamics.
  const channels = [output.getChannelData(0), output.getChannelData(1)]
  let peak = 0
  for (const data of channels) for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]))
  if (!Number.isFinite(peak) || peak < 1 / 32767)
    throw Error('This phrase is silent. Choose a different slice or adjust the notes.')
  if (peak > 1) {
    const scale = 0.98 / peak
    for (const data of channels) for (let i = 0; i < data.length; i++) data[i] *= scale
  }
  return output
}

export async function renderPhrase(source, points, events, settings, signal) {
  const bits = settings?.bits ?? 24
  const buffer = await renderPhraseBuffer(source, points, events, settings, signal)
  signal?.throwIfAborted()
  const bytes = await encodeExport(buffer, { ...defaultRender, bits })
  signal?.throwIfAborted()
  return { bytes, buffer }
}
