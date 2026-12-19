import { note, quant } from './music.js'
import { sketchSeconds } from './voice-limits.js'

// Estimate the repeatability of a short, pitched attack. Ignore the first
// few milliseconds of a mouth pop, which can include an unvoiced click.
// Stride bounds the cost even at 96 kHz. No samples leave this worker.
function periodicity(samples, start, rate) {
  const stride = Math.max(1, Math.floor(rate / 8000))
  const end = Math.min(samples.length, start + Math.round(rate * 0.034))
  const first = Math.max(2, Math.floor(rate / (1000 * stride)))
  const last = Math.min(Math.floor(rate / (65 * stride)), Math.floor((end - start) / (2 * stride)))
  let best = 0
  for (let lag = first; lag <= last; lag++) {
    let left = 0,
      right = 0,
      both = 0
    for (let i = start, j = i + stride * lag; j < end; i += stride, j += stride) {
      const a = samples[i],
        b = samples[j]
      left += a * a
      right += b * b
      both += a * b
    }
    const similarity = both / Math.sqrt(left * right + 1e-30)
    if (lag > first && similarity > best) best = similarity
  }
  return best
}

function sum(power, from, count) {
  let total = 0
  for (let i = Math.max(0, from), end = Math.min(from + count, power.length); i < end; i++) total += power[i]
  return total
}

// Transients in a voice recording can include voiced consonants and changes
// of pitch. Detect short rises in energy, then check the tail, periodicity
// and spectral balance before assigning a single General MIDI drum per hit.
export function detectBeats(percussion, rate, { bpm, grid = 0, duration, sensitivity = 1, tonal, attacks }) {
  if (
    !Array.isArray(percussion) ||
    ![1, 2].includes(percussion.length) ||
    !percussion.every((c) => c instanceof Float32Array && c.length === percussion[0].length) ||
    !Number.isFinite(rate) ||
    rate < 8000 ||
    rate > 96000 ||
    percussion[0].length > rate * sketchSeconds(rate)
  )
    throw Error('Choose mono or stereo audio between 8 and 96 kHz within the Voice sketch limit.')
  if (
    !Number.isFinite(bpm) ||
    bpm < 20 ||
    bpm > 999 ||
    !Number.isFinite(grid) ||
    grid < 0 ||
    grid > 4 ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    !Number.isFinite(sensitivity) ||
    sensitivity <= 0
  )
    throw Error('Check beat timing and sensitivity.')
  sensitivity = Math.max(0.5, Math.min(2, sensitivity))
  const step = Math.round(rate / 400) // approximately 2.5 ms
  const size = Math.ceil(percussion[0].length / step)
  const power = new Float64Array(size),
    low = new Float64Array(size),
    mid = new Float64Array(size)
  const first = new Float64Array(size),
    sung = new Float64Array(size)
  // Steep note boundaries can leak into a short-time percussion mask.
  // Compare each candidate to the local pitched stem when it is available.
  if (tonal) {
    if (
      !Array.isArray(tonal) ||
      tonal.length !== percussion.length ||
      !tonal.every((c) => c instanceof Float32Array && c.length === percussion[0].length)
    )
      throw Error('Use aligned vocal and percussion stems.')
    for (const samples of tonal) {
      for (let block = 0; block < size; block++) {
        let energy = 0
        const end = Math.min((block + 1) * step, samples.length)
        for (let j = block * step; j < end; j++) energy += samples[j] * samples[j]
        if (!Number.isFinite(energy)) throw Error('Invalid vocal samples.')
        sung[block] += energy
      }
    }
  }
  const bass = 1 - Math.exp((-2 * Math.PI * 150) / rate)
  const body = 1 - Math.exp((-2 * Math.PI * Math.min(2400, rate / 10)) / rate)
  // The expected energy ratio through a one-pole filter for white noise.
  // This lets the hiss test adapt to recordings at different sample rates.
  const white = body / (2 - body)
  let peak = 0
  for (const samples of percussion) {
    let a = 0,
      b = 0
    for (let block = 0; block < size; block++) {
      let p = 0,
        l = 0,
        m = 0
      const end = Math.min((block + 1) * step, samples.length)
      for (let i = block * step; i < end; i++) {
        const x = samples[i]
        a += bass * (x - a)
        b += body * (x - b)
        p += x * x
        l += a * a
        m += b * b
      }
      if (!Number.isFinite(p)) throw Error('Invalid percussion samples.')
      if (samples === percussion[0]) first[block] = p
      power[block] += p
      low[block] += l
      mid[block] += m
      peak = Math.max(peak, power[block])
    }
  }
  const floor = Math.max(step * 2e-6, peak * 0.0008) / (sensitivity * sensitivity)
  const hits = []
  let loudest = 0
  for (let i = 0; i < size; i++) {
    if (power[i] < floor) continue
    const previous = sum(power, i - 7, 7) / 7
    const attack = sum(power, i, 3) / 3
    if (attack < floor || attack < previous * (1 + 2 / sensitivity)) continue
    const initial = sum(power, i, 15)
    const tail = sum(power, i + 21, 15)
    const level = Math.max(attack, sum(power, i + 3, 3) / 3, sum(power, i + 6, 3) / 3)
    // Reject tiny clicks. Mouth pops and aspirated consonants can keep gaining
    // energy through 90 ms. Look for a later decay before rejecting these hits.
    if (initial < 3.2 * level || power[i] < initial * 0.006) continue
    if (tail > initial * 0.78) {
      if (tail > 5 * initial || sum(power, i + 49, 15) > 0.78 * Math.max(initial, tail)) continue
    }
    const after = sum(power, i + 2, 20)
    const bassRatio = sum(low, i + 2, 20) / (after + 1e-20)
    const bodyRatio = sum(mid, i, 15) / initial
    // Vocalized kicks can start with a sharp noisy click. Compare the following
    // 25–75 ms of bass and midrange energy against the full signal.
    const ring = sum(power, i + 10, 20)
    const ringingBass = sum(low, i + 10, 20) / (ring + 1e-20)
    const ringingBody = sum(mid, i + 10, 20) / (ring + 1e-20)
    const kick = bassRatio > 0.53 && after > 0.24 * initial
    const background = (sum(sung, i - 20, 56) / 56) * 15
    if (initial < (background * (bodyRatio > 0.6 ? 0.11 : 0.009)) / sensitivity) continue
    const pop = ringingBass > 0.1 && ringingBody > 0.86 && bodyRatio > 0.45
    const plosive = pop && bodyRatio < 0.986
    if (!kick && !plosive && bodyRatio > 0.96) continue
    if (bodyRatio > white * 1.4) {
      const index = sum(first, i, 15) >= initial / 2 ? 0 : 1
      const repeat = periodicity(percussion[index], (i + 1) * step, rate)
      if (repeat > (plosive ? 0.975 : 0.76) && (!kick || tail > initial * 0.48)) continue
    }
    // A masked snare can lose the low resonance of its body. Require a much
    // cleaner hiss for mixed recordings before treating it as a hi-hat.
    const hat =
      bodyRatio < white * 0.64 ||
      (bodyRatio < 0.32 && ringingBody < 0.3 && (!tonal || bassRatio < 0.0025))
    const pitch = kick || pop ? 36 : hat ? 42 : 38
    const time = (i * step * bpm) / (rate * 60)
    attacks?.push({ start: time })
    const start = grid ? quant(time, grid) : time
    if (duration - start < 0.005) break
    hits.push({ pitch, start, level })
    loudest = Math.max(loudest, level)
    i += 31 // Hold off for about 80 ms so the noise and body of a /pf/ stay together.
  }
  const notes = [],
    prior = new Map()
  for (const { pitch, start, level } of hits) {
    const velocity = 0.15 + 0.81 * (level / loudest) ** 0.25
    const last = prior.get(pitch)
    if (last && start - last.start < 0.005) {
      last.velocity = Math.max(last.velocity, velocity)
      continue
    }
    if (last && last.start + last.duration > start) last.duration = start - last.start
    const hit = note(pitch, start, Math.min(pitch === 42 ? 0.11 : 0.24, duration - start), velocity)
    notes.push(hit)
    prior.set(pitch, hit)
  }
  return notes
}
