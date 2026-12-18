import { keys, scales, spell } from '../music.js'

// Analyze no more than 40 windows of each front channel. Folding the channels
// after measuring pitch avoids cancelling stereo samples with opposite phase.
const n = 2048
const windowLimit = 40
const reverse = new Uint16Array(n)
const cosine = new Float64Array(n / 2)
const sine = new Float64Array(n / 2)
for (let i = 0; i < n; i++) {
  reverse[i] = (reverse[i >> 1] >> 1) | ((i & 1) * (n >> 1))
  if (i < n / 2) {
    cosine[i] = Math.cos((2 * Math.PI * i) / n)
    sine[i] = -Math.sin((2 * Math.PI * i) / n)
  }
}
// In-place radix-2 FFT. Input already uses bit-reversed indices.
function spectrum(re, im) {
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2
    const step = n / size
    for (let start = 0; start < n; start += size) {
      for (let i = start, k = 0; i < start + half; i++, k += step) {
        const j = i + half
        const a = cosine[k] * re[j] - sine[k] * im[j]
        const b = cosine[k] * im[j] + sine[k] * re[j]
        re[j] = re[i] - a
        im[j] = im[i] - b
        re[i] += a
        im[i] += b
      }
    }
  }
}
function measure(channels, sampleRate) {
  const stride = Math.max(1, Math.round(sampleRate / 8000))
  const hz = sampleRate / (stride * n)
  const length = channels[0].length
  const width = Math.min(n, Math.floor(length / stride))
  const span = width * stride
  const chroma = Array(12).fill(0)
  if (length < sampleRate * 0.1 || width < 32) return chroma
  const count = Math.min(windowLimit, Math.ceil((length - span) / (span / 2)) + 1)
  const low = Math.max(2, Math.round(35 / hz))
  const high = Math.min(n / 2 - 2, Math.round(1800 / hz))
  const hann = Float64Array.from(
    { length: width },
    (_, i) => (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / width)) / stride,
  )
  const re = new Float64Array(n)
  const im = new Float64Array(n)
  for (const data of channels.slice(0, 2)) {
    for (let frame = 0; frame < count; frame++) {
      let pos = Math.round(((length - span) * frame) / Math.max(1, count - 1))
      if (width < n) re.fill(0)
      im.fill(0)
      for (let i = 0; i < width; i++) {
        let sum = 0
        for (let j = 0; j < stride; j++) sum += data[pos++]
        re[reverse[i]] = sum * hann[i]
      }
      spectrum(re, im)
      let total = 0
      let peak = 0
      for (let k = low - 1; k <= high + 1; k++) {
        const power = re[k] * re[k] + im[k] * im[k]
        re[k] = power
        total += power
        peak = Math.max(peak, power)
      }
      // Silence and broadband transients provide little pitch information.
      if (!Number.isFinite(peak) || peak < (width * 0.00002) ** 2 || peak < total * 0.04) continue
      for (let k = low; k <= high; k++) {
        const power = re[k]
        if (power < 0.0025 * peak || power < re[k - 1] || power <= re[k + 1]) continue
        // Interpolate local maxima in log power to resolve lower pitches
        // that are nearer together than one FFT bin.
        const left = Math.log(Math.max(1e-30, re[k - 1]) / power)
        const right = Math.log(Math.max(1e-30, re[k + 1]) / power)
        const delta = (0.5 * (left - right)) / (left + right)
        const note = 69 + 12 * Math.log2(((k + delta) * hz) / 440)
        const pitch = Math.round(note)
        const weight = 0.75 + 0.25 * Math.cos(2 * Math.PI * (note - pitch))
        chroma[pitch % 12] += weight * Math.sqrt(power)
      }
    }
  }
  const total = chroma.reduce((a, b) => a + b)
  return total > 0 ? chroma.map((x) => x / total) : chroma
}

// Major and minor Krumhansl-Kessler pitch-class profiles. Relative keys
// share a scale, so their ordering can be uncertain even with a good fit.
const profiles = [
  [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
  [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
]
const signature = (root, minor) => ({ root, scale: minor ? 'Minor' : 'Major' })
const keyName = (root, minor) => spell(signature(root, minor), root) + (minor ? ' minor' : ' major')
const unit = (x) => Math.min(1, Math.max(0, x))
function profile(chroma, root, minor) {
  const shape = profiles[Number(minor)]
  const mean = shape.reduce((a, b) => a + b) / 12
  let xy = 0,
    xx = 0,
    yy = 0
  for (let i = 0; i < 12; i++) {
    const x = shape[i] - mean
    const y = chroma[(i + root) % 12] - 1 / 12
    xy += x * y
    xx += x * x
    yy += y * y
  }
  const scale = minor ? scales.Minor : scales.Major
  const fit = unit(scale.reduce((sum, i) => sum + chroma[(i + root) % 12], 0))
  return { root, minor, fit, score: yy > 1e-9 ? xy / Math.sqrt(xx * yy) : 0 }
}

// BPM here is a duration check against a proposed 4/4 grid. It assumes a
// one-bar or even-bar loop, and does not detect beat onsets or verify metadata.
export function analyzeLoop(channels, sampleRate, bpm, root, minor) {
  if (
    !Array.isArray(channels) ||
    !channels[0]?.length ||
    channels.some((v) => !(v instanceof Float32Array) || v.length !== channels[0].length)
  )
    throw Error('Expected equal, nonempty Float32 PCM channels.')
  if (
    !Number.isFinite(sampleRate) ||
    sampleRate < 4000 ||
    sampleRate > 384000 ||
    !Number.isFinite(bpm) ||
    bpm < 1 ||
    bpm > 999
  )
    throw Error('Expected a valid sample rate and project BPM.')
  if (!Number.isInteger(root) || root < 0 || root > 11 || typeof minor !== 'boolean')
    throw Error('Expected a pitch class from 0 to 11 and a minor flag.')
  const durationSeconds = channels[0].length / sampleRate
  const projected = (durationSeconds * bpm) / 240
  const bars = projected < 1.5 ? 1 : Math.max(2, 2 * Math.ceil((projected - 1) / 2))
  const estimatedBpm = (240 * bars) / durationSeconds
  const bpmError = Math.abs(estimatedBpm - bpm)
  const tempoFits = bpmError <= 0.015 * bpm && Math.abs(durationSeconds - (bars * 240) / bpm) <= 0.06
  const chroma = measure(channels, sampleRate)
  const ranked = [false, true]
    .flatMap((mode) => keys.map((_, i) => profile(chroma, i, mode)))
    .sort((a, b) => b.score - a.score)
  const best = ranked[0]
  const margin = best.score - ranked[1].score
  const prominent = keys
    .map((_, i) => i)
    .filter((i) => chroma[i] >= 0.05)
    .sort((a, b) => chroma[b] - chroma[a])
  const scale = minor ? scales.Minor : scales.Major
  const key = signature(root, minor)
  const fits = (i) => scale.includes((i + 12 - root) % 12)
  // Single pitches and dyads lack enough evidence to name a key. Confidence
  // is a heuristic combining profile correlation, separation and scale fit.
  const enough = prominent.length >= 3 && best.score >= 0.42 && best.fit >= 0.73
  const confidence = enough
    ? unit(best.score * (0.45 + 0.55 * unit(margin / 0.16)) * unit((best.fit - 0.6) / 0.24))
    : 0
  const target = profile(chroma, root, minor)
  // Fit to the target scale is primary. Prefer its tonic/triad for near
  // ties, then keep the smallest possible adjustment.
  // A chromatic passing note, e.g. a raised sixth in a minor key,
  // must not cause a stronger exact tonic/mode match to be transposed.
  const exact = enough && best.root === root && best.minor === minor
  const shifts = [-1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -6]
  let suggestion = 0
  let match = target
  if (enough && !exact)
    for (const shift of shifts) {
      const entry = profile(chroma, (root + 12 - shift) % 12, minor)
      if (entry.fit + 0.04 * entry.score > match.fit + 0.04 * match.score + 1e-8) {
        match = entry
        suggestion = shift
      }
    }
  return {
    durationSeconds,
    bars,
    estimatedBpm,
    bpmError,
    tempoFits,
    detectedKey: enough ? keyName(best.root, best.minor) : null,
    confidence,
    targetKey: keyName(root, minor),
    scaleFit: target.fit,
    inScaleNotes: prominent.filter(fits).map((i) => spell(key, i)),
    outOfScaleNotes: prominent.filter((i) => !fits(i)).map((i) => spell(key, i)),
    compatible: exact || (enough && target.fit >= 0.8 && target.fit >= match.fit - 0.07),
    suggestedSemitones: enough ? suggestion : null,
    shiftedScaleFit: match.fit,
    chroma,
  }
}
