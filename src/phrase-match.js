// For matching only. Never resample, reverse or normalize the actual sound.
const bins = 24,
  lead = 10

function pcm(buffer, seconds) {
  const { numberOfChannels: count, sampleRate: hz, length } = buffer ?? {}
  if (
    ![1, 2].includes(count) ||
    !Number.isFinite(hz) ||
    hz < 3000 ||
    hz > 384000 ||
    !Number.isInteger(length) ||
    length < 1 ||
    length > seconds * hz
  )
    throw Error('Choose a mono or stereo sound and a short voice guide.')
  const channels = Array.from({ length: count }, (_, i) => buffer.getChannelData(i))
  if (!channels.every((c) => c instanceof Float32Array && c.length === length))
    throw Error('Invalid audio for matching.')
  return { channels, hz, length }
}

// Bound each comparison to 120 ms plus up to 50 ms of leading silence.
// Adjust the frequency bands and envelope times to the source's root pitch.
// Compare channel powers independently to retain opposite stereo polarity.
function fingerprint({ channels, hz }, from, to, speed = 1, reverse = false) {
  const rate = hz * speed
  const stride = Math.max(1, Math.ceil(rate / 96000))
  const width = rate * 0.005
  const n = Math.min(bins + lead, Math.ceil((to - from) / width))
  if (n < 1) return
  const filter = (hz) => 1 - Math.exp((-2 * Math.PI * hz * stride) / rate)
  const low = filter(170),
    mid = filter(650),
    high = filter(2400)
  const energy = new Float64Array(bins + lead)
  const bands = Array.from({ length: 4 }, () => new Float64Array(bins + lead))
  for (const channel of channels) {
    let a = 0,
      b = 0,
      c = 0,
      previous = 0,
      pos = 0
    for (let j = 0; j < n; j++) {
      const end = Math.min(to - from, Math.round((j + 1) * width))
      for (; pos < end; pos += stride) {
        const x = channel[reverse ? to - 1 - pos : from + pos]
        if (!Number.isFinite(x)) throw Error('Invalid samples in the sound or guide.')
        a += low * (x - a)
        b += mid * (x - b)
        c += high * (x - c)
        energy[j] += x * x
        bands[0][j] += a * a
        bands[1][j] += b * b
        bands[2][j] += (x - c) ** 2
        bands[3][j] += (x - previous) ** 2 / 4
        previous = x
      }
    }
  }
  const peak = Math.max(...energy)
  if (peak < (1e-8 * width) / stride) return
  const onset = energy.findIndex((power) => power >= peak * 0.02)
  if (onset > lead) return
  const sum = (data) => data.subarray(onset, onset + bins).reduce((total, v) => total + v, 0)
  const power = sum(energy)
  const tone = bands.map((data) => Math.sqrt(sum(data) / power))
  // The high-pass residual of broadband noise depends on sample rate.
  // Correct for the expected power through the one-pole filter.
  tone[2] /= Math.max(0.01, 1 - high) * Math.sqrt(2 / (2 - high))
  const contour = energy.slice(onset, onset + bins).map((v) => Math.sqrt(v / power))
  return { tone: tone.map((x) => Math.log1p(4 * x)), contour }
}

function distance(a, b) {
  let score = 0
  for (let i = 0; i < a.tone.length; i++) score += (a.tone[i] - b.tone[i]) ** 2
  // Leave the strongest vote to timbre. Vowels and drum imitations are
  // often held longer than the actual source recording.
  for (let i = 0; i < bins; i++) score += 0.18 * (a.contour[i] - b.contour[i]) ** 2
  return score
}

export async function matchSlices(phrase, guide, source, points, { root, bpm }, signal) {
  signal?.throwIfAborted()
  const voice = pcm(guide, 30)
  const sound = pcm(source, 15)
  if (
    !Number.isInteger(root) ||
    root < 0 ||
    root > 127 ||
    !Number.isFinite(bpm) ||
    bpm < 20 ||
    bpm > 999 ||
    !Array.isArray(phrase?.events) ||
    phrase.events.length > 1024
  )
    throw Error('Check the note pattern, root and tempo.')
  if (!Array.isArray(points) || points.length < 2 || points.length > 17) throw Error('Choose 1 to 16 slices.')
  const frames = Array.from(points, (t) => (Number.isFinite(t) ? Math.round(t * sound.hz) : NaN))
  if (
    frames[0] !== 0 ||
    frames.at(-1) !== sound.length ||
    frames.some((x, i) => !Number.isInteger(x) || (i > 0 && x <= frames[i - 1]))
  )
    throw Error('Check the slice boundaries.')

  const events = []
  const cuts = new Map()
  const step = (voice.hz * 60) / bpm
  let deadline = 0
  for (const note of phrase.events) {
    if (events.length % 32 === 0 || performance.now() >= deadline) {
      // Let the UI paint, close the panel or cancel between batches.
      await new Promise((resolve) => setTimeout(resolve, 0))
      signal?.throwIfAborted()
      deadline = performance.now() + 5
    }
    const { start, duration, pitch, slice, reverse, unpitched } = note
    if (
      !Number.isFinite(start) ||
      start < 0 ||
      !Number.isFinite(duration) ||
      duration <= 0 ||
      ((start + duration) * 60) / bpm > 30 + 1e-6 ||
      !Number.isInteger(pitch) ||
      pitch < 0 ||
      pitch > 127 ||
      !Number.isInteger(slice) ||
      slice < 0 ||
      slice >= frames.length - 1
    )
      throw Error('Check the timing, pitch and slice of each note.')
    const from = Math.round(start * step),
      to = Math.min(voice.length, Math.round((start + duration) * step))
    const speed = unpitched ? 1 : 2 ** ((root - pitch) / 12)
    const target = fingerprint(voice, from, to, speed)
    const matched = { ...note }
    events.push(matched)
    // Keep the user's choice in rests or copied regions beyond the take.
    if (!target) continue
    let best = Infinity
    for (let offset = 0; offset < frames.length - 1; offset++) {
      const i = (slice + offset) % (frames.length - 1)
      const key = reverse ? -1 - i : i
      if (!cuts.has(key)) cuts.set(key, fingerprint(sound, frames[i], frames[i + 1], 1, reverse))
      const candidate = cuts.get(key)
      if (!candidate) continue
      const score = distance(target, candidate)
      if (score < best - 1e-8) {
        matched.slice = i
        best = score
      }
    }
  }
  return { ...phrase, events }
}
