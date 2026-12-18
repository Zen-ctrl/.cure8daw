// Offline processing only. The worker may opt in to recycling its own copies.
// A forward/backward Butterworth high-pass removes DC and subsonic rumble
// without a group delay. Mirror the edges to keep filter startup off the take.
function highpass(src, dest, rate, reverse) {
  const w = Math.tan((Math.PI * 17) / rate)
  const inv = 1 / (1 + Math.SQRT2 * w + w * w)
  const a = 2 * (1 - w * w) * inv
  const b = (1 - Math.SQRT2 * w + w * w) * inv
  const size = src.length
  const pad = Math.min(size - 1, Math.round(rate * 0.09))
  let x1 = src[reverse ? size - 1 - pad : pad],
    x2 = x1,
    y1 = 0,
    y2 = 0
  for (let i = -pad; i < size; i++) {
    const pos = reverse ? size - 1 - Math.abs(i) : Math.abs(i)
    const x = src[pos]
    if (!Number.isFinite(x)) throw Error('Invalid microphone sample.')
    const y = inv * (x - 2 * x1 + x2) + a * y1 - b * y2
    if (i >= 0) dest[pos] = y
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
  }
}

// Estimate the room level from the quieter blocks. A sustained performance
// may contain no gaps, so limit the estimate relative to its peak as well.
function gainCurve(levels, peak) {
  const sorted = levels.slice().sort()
  const noise = Math.min(0.012, peak * 0.06, Math.max(peak * 0.001, sorted[Math.floor(sorted.length * 0.15)]))
  if (!noise) return levels.fill(1)
  const release = Math.exp(-0.01 / 0.075)
  for (let i = 0; i < levels.length; i++) {
    const x = Math.max(0, Math.min(1, (levels[i] / noise - 1.15) / 2.1))
    levels[i] = 0.28 + 0.72 * x * x * (3 - 2 * x)
  }
  // Open one block before the attack. Release slowly, always leaving some
  // room tone. Shared gains preserve the stereo image even for opposite phases.
  let last = levels[0]
  for (let i = 0; i < levels.length; i++) {
    const target = Math.max(levels[i], levels[i + 1] ?? 0)
    last = target + Math.max(0, last - target) * release
    levels[i] = last
  }
  return levels
}

export function cleanRecording(channels, rate, { inPlace = false } = {}) {
  if (!Number.isFinite(rate) || rate < 8000 || rate > 192000)
    throw Error('Use a microphone sample rate from 8 to 192 kHz.')
  const frames = channels?.[0]?.length
  if (
    !Array.isArray(channels) ||
    !frames ||
    channels.length > 2 ||
    channels.some((ch) => !(ch instanceof Float32Array) || ch.length !== frames)
  )
    throw Error('Choose a mono or stereo take with aligned channels.')
  // A mono decoder may present the same PCM storage twice for stereo.
  // Use fresh channels in that case, even if the caller relinquished the input.
  const reusable = inPlace && (channels.length === 1 || channels[0].buffer !== channels[1].buffer)
  const block = Math.round(rate * 0.01)
  const levels = new Float32Array(Math.ceil(frames / block))
  const output = []
  let peak = 0
  for (const source of channels) {
    const channel = reusable ? source : new Float32Array(frames)
    highpass(source, channel, rate, false)
    highpass(channel, channel, rate, true)
    output.push(channel)
    for (let j = 0, start = 0; start < frames; j++, start += block) {
      const end = Math.min(frames, start + block)
      let power = 0
      for (let i = start; i < end; i++) {
        const x = channel[i]
        power += x * x
        peak = Math.max(peak, Math.abs(x))
      }
      levels[j] = Math.max(levels[j], Math.sqrt(power / (end - start)))
    }
  }
  const gains = gainCurve(levels, peak)
  // At most ~2.6 dB of make-up gain. Do not boost near-silent captures.
  const trim = peak < 0.04 ? 1 : Math.min(1.35, 0.89 / peak)
  peak = 0
  for (const channel of output) {
    for (let j = 0, start = 0; start < frames; j++, start += block) {
      const end = Math.min(frames, start + block)
      const from = gains[j] * trim
      const delta = ((gains[j + 1] ?? gains[j]) * trim - from) / block
      for (let i = start; i < end; i++) {
        channel[i] *= from + (i - start) * delta
        peak = Math.max(peak, Math.abs(channel[i]))
      }
    }
  }
  return { channels: output, peak }
}

// Shift only the boundaries already close to the grid. Use the same monotone
// mapping for attacks and releases so legato stays connected and chords align.
function nudge(at, grid, beatsPerSecond) {
  if (!grid) return at
  const delta = Math.round(at / grid) * grid - at
  const distance = Math.abs(delta) / Math.min(grid * 0.45, beatsPerSecond * 0.07)
  return distance >= 1 ? at : at + 0.65 * delta * (1 - distance * distance) ** 2
}

// Regular repeated notes can be separated by only a few milliseconds.
// Preserve a pulse train even when every attack has the same velocity.
function repeatedAttacks(notes, rate) {
  const keep = new Set()
  const latest = []
  for (const n of notes) {
    const [b, a] = latest[n.pitch] ?? []
    if (a && b.start > a.start && Math.abs(n.start - b.start - (b.start - a.start)) < rate * 0.012) {
      keep.add(b)
      keep.add(n)
    }
    latest[n.pitch] = [n, b]
  }
  return keep
}

export function cleanNotes(notes, { bpm, grid = 0.25, duration = Infinity, mode } = {}) {
  if (!Number.isFinite(bpm) || bpm < 20 || bpm > 999) throw Error('Check the project tempo.')
  if (!Number.isFinite(grid) || grid < 0 || grid > 4) throw Error('Check the MIDI grid.')
  if (typeof duration !== 'number' || !(duration >= 0)) throw Error('Check the take duration.')
  const rate = bpm / 60
  const drums = mode === 'drums'
  const minimum = drums ? 0.005 : Math.min(0.09, rate * 0.025)
  const dropout = Math.min(0.07, rate * 0.032)
  const last = new Map()
  const result = []
  // Filter before sorting. A bogus onset must never disturb the chronology
  // of two valid voices, and discarded glitches do not count as reattacks.
  const sorted = []
  for (const n of notes) {
    if (
      !Number.isInteger(n?.pitch) ||
      n.pitch < 0 ||
      n.pitch > 127 ||
      !Number.isFinite(n.start) ||
      !Number.isFinite(n.duration) ||
      !Number.isFinite(n.velocity) ||
      n.velocity <= 0
    )
      continue
    const start = Math.max(0, n.start)
    const end = Math.min(duration, n.start + n.duration)
    if (end - start + 1e-9 < minimum) continue
    sorted.push({ pitch: n.pitch, start, end, velocity: Math.min(1, n.velocity) })
  }
  sorted.sort((a, b) => a.start - b.start || a.pitch - b.pitch)
  const repeats = drums ? null : repeatedAttacks(sorted, rate)
  for (const n of sorted) {
    const { start, end, velocity } = n
    const previous = last.get(n.pitch)
    if (previous) {
      const gap = start - previous.end
      // Preserve deliberate repeated attacks, including adjacent notes
      // with no rest. Join only short breaks with no new velocity accent.
      if (
        start - previous.start < 0.005 ||
        (!drums && !repeats.has(n) && gap > 1e-8 && gap <= dropout && velocity <= previous.velocity + 0.08)
      ) {
        previous.end = Math.max(previous.end, end)
        previous.velocity = Math.max(previous.velocity, velocity)
        continue
      }
      if (gap < 0) previous.end = start
    }
    last.set(n.pitch, n)
    result.push(n)
  }
  const cleaned = []
  for (const n of result) {
    const start = nudge(n.start, grid, rate)
    const end = Math.min(duration, nudge(n.end, grid, rate))
    if (end - start >= 0.005)
      cleaned.push({ pitch: n.pitch, start, duration: end - start, velocity: n.velocity })
  }
  return cleaned
}
