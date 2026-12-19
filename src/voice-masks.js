import { sketchSeconds } from './voice-limits.js'

// A linked stereo mask for vocal arrangements. Sustained spectral ridges
// belong to the pitched part. Broad bursts and short pops remain in the beat.
// No oscillator, pitch correction or model output is mixed into either stem.
function transform(size) {
  const flip = new Uint16Array(size)
  const cos = new Float64Array(size / 2)
  const sin = new Float64Array(size / 2)
  for (let i = 0; i < size; i++) {
    flip[i] = (flip[i >> 1] >> 1) | ((i & 1) * (size >> 1))
    if (i < size / 2) {
      cos[i] = Math.cos((2 * Math.PI * i) / size)
      sin[i] = Math.sin((2 * Math.PI * i) / size)
    }
  }
  return (re, im, inverse) => {
    for (let i = 1; i < size; i++) {
      const j = flip[i]
      if (i >= j) continue
      const x = re[i],
        y = im[i]
      re[i] = re[j]
      im[i] = im[j]
      re[j] = x
      im[j] = y
    }
    for (let half = 1; half < size; half *= 2) {
      const stride = size / (2 * half)
      for (let base = 0; base < size; base += 2 * half) {
        for (let j = base, b = 0; j < base + half; j++, b += stride) {
          const i = j + half
          const c = cos[b],
            s = inverse ? sin[b] : -sin[b]
          const x = c * re[i] - s * im[i],
            y = s * re[i] + c * im[i]
          re[i] = re[j] - x
          im[i] = im[j] - y
          re[j] += x
          im[j] += y
        }
      }
    }
  }
}

// The spectral floor excludes the three main Hann bins on each side.
// Prefix sums keep the work per bin independent of the neighborhood.
function evidence(frame, sum) {
  const { re, im, power, ridge } = frame
  const bins = power.length
  sum[0] = 0
  for (let k = 0; k < bins; k++) {
    const j = (re.length - k) % re.length
    sum[k + 1] = sum[k] + re[k] ** 2 + im[k] ** 2 + re[j] ** 2 + im[j] ** 2
  }
  for (let k = 0; k < bins; k++) {
    const a = Math.max(0, k - 9),
      b = Math.max(0, k - 6)
    const c = Math.min(bins, k + 4),
      d = Math.min(bins, k + 7)
    const peak = sum[Math.min(k + 2, bins)] - sum[Math.max(k - 1, 0)]
    // The adjacent harmonic of a low note can land inside a side band.
    // Favor the quieter side so the fundamental cannot erase its overtones.
    const low = Math.min(sum[b] - sum[a], sum[Math.max(0, k - 3)] - sum[b])
    const high = Math.min(sum[d] - sum[c], sum[Math.min(bins, k + 10)] - sum[d])
    const floor = k < 9 ? high : k > bins - 10 ? low : Math.min(low, high)
    power[k] = peak
    // Require a spectral peak to persist over time. Noise may briefly form
    // peaks too, but seldom at one frequency for multiple consecutive frames.
    ridge[k] = Math.max(0, peak - 3.2 * floor)
  }
}

export function splitVoice(channels, rate, onProgress = () => {}) {
  if (!Number.isFinite(rate) || rate < 8000 || rate > 96000)
    throw Error('Use a voice recording between 8 and 96 kHz.')
  const length = channels?.[0]?.length
  if (
    !Array.isArray(channels) ||
    !length ||
    channels.length > 2 ||
    [...channels].some((c) => !(c instanceof Float32Array) || c.length !== length)
  )
    throw Error('Choose a mono or stereo take with aligned channels.')
  if (length < 0.15 * rate || length > sketchSeconds(rate) * rate)
    throw Error('Choose between 150 ms and ' + sketchSeconds(rate) + ' seconds of audio.')
  const size = 2 ** Math.round(Math.log2(0.046 * rate))
  const hop = size / 4
  const bins = size / 2 + 1
  const window = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size))
  const fft = transform(size)
  const near = Math.max(2, Math.round((0.044 * rate) / hop))
  const far = Math.round((0.095 * rate) / hop)
  const sum = new Float64Array(bins + 1)
  // Only hold a sliding slice of spectra, even for a full-length stereo take.
  const frames = Array.from({ length: 2 * far + 1 }, () => ({
    re: new Float64Array(size),
    im: new Float64Array(size),
    power: new Float64Array(bins),
    ridge: new Float64Array(bins),
  }))
  const frameAt = (index) => frames[(index + frames.length) % frames.length]
  const [left, right] = channels
  const tonal = channels.map(() => new Float32Array(length))
  const end = Math.ceil(length / hop) + 3
  const scale = 2 / (3 * size) // quarter-hop squared Hann windows sum to 1.5
  onProgress(0)
  for (let step = 0; step < end + far; step++) {
    const fresh = frameAt(step)
    if (step < end) {
      const start = (step - 3) * hop
      // Pack both real signals into one complex FFT. Applying the same real
      // gain at +k and -k leaves their phases and stereo separation intact.
      for (let j = 0; j < size; j++) {
        const i = start + j
        const x = left[i] ?? 0
        const y = right?.[i] ?? 0
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw Error('Invalid microphone sample.')
        fresh.re[j] = x * window[j]
        fresh.im[j] = y * window[j]
      }
      fft(fresh.re, fresh.im, false)
      evidence(fresh, sum)
    } else fresh.ridge.fill(0)
    if (step < far) continue
    const pos = step - far
    const { re, im, power, ridge } = frameAt(pos)
    const before = frameAt(pos - near).ridge
    const after = frameAt(pos + near).ridge
    const earlier = frameAt(pos - far).ridge
    const later = fresh.ridge
    for (let k = 0; k < bins; k++) {
      // A ridge may extend forward at a note attack, backward at its end,
      // or in both directions in the middle of a short note.
      const support = Math.max(
        Math.min(earlier[k], before[k]),
        Math.min(before[k], after[k]),
        Math.min(after[k], later[k]),
      )
      const p = power[k] + 1e-18
      const gain = Math.min(1, (3 * support) / p) * Math.min(1, (ridge[k] + 0.45 * support) / p)
      re[k] *= gain
      im[k] *= gain
      if (k && k < bins - 1) {
        re[size - k] *= gain
        im[size - k] *= gain
      }
    }
    fft(re, im, true)
    const start = (pos - 3) * hop
    const stop = Math.min(length, start + size)
    for (let i = Math.max(0, start); i < stop; i++) {
      const j = i - start
      const w = window[j] * scale
      tonal[0][i] += re[j] * w
      if (right) tonal[1][i] += im[j] * w
    }
    if ((pos & 31) === 31) onProgress(pos / end)
  }
  // The complementary mask is subtraction in the time domain. This also
  // avoids a second inverse FFT and keeps the original sample positions.
  const percussion = channels.map((src, c) => {
    const out = new Float32Array(length)
    for (let i = 0; i < length; i++) {
      // Constrain both parts together so independent WAV clipping doesn't
      // change the sum when processing a recording close to full scale.
      const sample = src[i]
      const held = Math.max(-1, sample - 1, Math.min(1, sample + 1, tonal[c][i]))
      tonal[c][i] = held
      out[i] = sample - held
      if (!Number.isFinite(out[i])) throw Error('Invalid microphone sample.')
    }
    return out
  })
  onProgress(1)
  return { tonal, percussion }
}
