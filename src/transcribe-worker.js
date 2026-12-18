// Lightweight offline transcription for a selected clip. The worker only
// receives PCM and timing, never a file path, model, or network endpoint.
import { note, quant } from './music.js'

const tau = Math.PI * 2
const limit = 50000
function push(hits, pitch, start, end, level) {
  if (hits.length >= limit) throw Error('More than 50,000 notes detected. Choose a shorter section.')
  hits.push({ pitch, start, end, level })
}

function finish(hits, plan) {
  const { duration, bpm, mode, grid } = plan
  const notes = []
  const last = new Map()
  const beats = (seconds) => (grid ? quant((seconds * bpm) / 60, grid) : (seconds * bpm) / 60)
  let loudest = 1e-8
  for (const hit of hits) loudest = Math.max(loudest, hit.level)
  hits.sort((a, b) => a.start - b.start || a.pitch - b.pitch)
  for (const hit of hits) {
    const start = beats(hit.start)
    const length =
      mode === 'drums' ? (hit.pitch === 42 ? 0.11 : 0.24) : Math.max(grid, beats(hit.end) - start)
    const end = Math.min(duration, start + length)
    if (end - start < 0.005) continue
    const next = note(hit.pitch, start, end - start, 0.16 + 0.78 * Math.sqrt(hit.level / loudest))
    const key = mode === 'melody' ? 0 : hit.pitch
    const prev = last.get(key)
    if (prev && prev.start === start) {
      if (next.velocity > prev.velocity) {
        prev.pitch = next.pitch
        prev.velocity = next.velocity
      }
      prev.duration = Math.max(prev.duration, next.duration)
      continue
    }
    if (prev && prev.start + prev.duration > start) prev.duration = start - prev.start
    last.set(key, next)
    notes.push(next)
  }
  notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch)
  return { notes, duration, mode }
}

// A 5 ms envelope detects transients. Low-frequency energy *after* the attack
// distinguishes a kick from its click. A high zero-crossing rate distinguishes
// a bright hat from a lower or broadband snare. Use the original sample rate.
function drumDetector({ sampleRate, frames }) {
  const step = Math.round(sampleRate * 0.005)
  const size = Math.ceil(frames / step)
  const energy = new Float64Array(size)
  const bass = new Float64Array(size)
  const crossings = new Uint32Array(size)
  const alpha = 1 - Math.exp((-tau * 140) / sampleRate)
  let low = 0,
    previous = 0
  return {
    sample(x, pos) {
      const i = Math.floor(pos / step)
      low += alpha * (x - low)
      energy[i] += x * x
      bass[i] += low * low
      if (previous < 0 !== x < 0) crossings[i]++
      previous = x
    },
    analyze(progress) {
      const hits = []
      let peak = 0,
        prior = -10
      for (const e of energy) peak = Math.max(peak, e)
      const floor = Math.max(step * 1e-8, peak * 0.0008)
      for (let i = 0; i < size; i++) {
        if (i % 1000 === 0) progress(i / size)
        if (i - prior < 9 || energy[i] < floor) continue
        const prev = Math.max(energy[i - 1] || 0, energy[i - 2] || 0, energy[i - 3] || 0)
        const attack = Math.max(energy[i], energy[i + 1] || 0, energy[i + 2] || 0)
        if (attack < prev * 2.2 || energy[i] < prev * 1.3) continue
        let total = 0,
          body = 0,
          bright = 0,
          weight = 0
        for (let j = i; j < Math.min(size, i + 14); j++) {
          if (j > i + 1) {
            total += energy[j]
            body += bass[j]
          }
          if (j < i + 6) {
            bright += crossings[j] * energy[j]
            weight += step * energy[j]
          }
        }
        const high = bright / weight
        const kick = body > 0.44 * total && total > floor
        const hat = high > 0.44
        push(hits, hat ? 42 : kick ? 36 : 38, (i * step) / sampleRate, 0, Math.sqrt(attack / step))
        prior = i
      }
      return hits
    },
  }
}

// A Hann window and zero-padded FFT, with a parabolic peak estimate in log
// power. Reuse the transform buffers, twiddles and bit reversal for each hop.
function pitchReader(pcm, rate, poly) {
  const size = 2048,
    half = size / 2
  const width = Math.min(size, Math.round(rate * (poly ? 0.12 : 0.09)))
  const window = Float64Array.from({ length: width }, (_, i) => 0.5 - 0.5 * Math.cos((tau * i) / width))
  const cos = Float64Array.from({ length: half }, (_, i) => Math.cos((tau * i) / size))
  const sin = Float64Array.from({ length: half }, (_, i) => -Math.sin((tau * i) / size))
  const rev = new Uint16Array(size)
  for (let i = 1; i < size; i++) rev[i] = (rev[i >> 1] >> 1) | ((i & 1) * half)
  const re = new Float64Array(size),
    im = new Float64Array(size)
  const lo = Math.max(2, Math.round((35 * size) / rate))
  const hi = Math.min(half - 2, Math.ceil((2250 * size) / rate))
  return (center) => {
    const base = center - Math.floor(width / 2)
    re.fill(0)
    im.fill(0)
    for (let i = Math.max(0, -base); i < Math.min(width, pcm.length - base); i++)
      re[rev[i]] = pcm[base + i] * window[i]
    for (let span = 2; span <= size; span *= 2) {
      const step = size / span
      for (let from = 0; from < size; from += span) {
        for (let j = from, k = 0; j < from + span / 2; j++, k += step) {
          const b = j + span / 2
          const x = re[b] * cos[k] - im[b] * sin[k]
          const y = re[b] * sin[k] + im[b] * cos[k]
          re[b] = re[j] - x
          im[b] = im[j] - y
          re[j] += x
          im[j] += y
        }
      }
    }
    let peak = 0,
      total = 0
    for (let j = lo - 1; j <= hi + 1; j++) {
      const power = re[j] * re[j] + im[j] * im[j]
      re[j] = power
      peak = Math.max(peak, power)
      total += power
    }
    if (!peak || peak < total * 0.028) return []
    const candidates = []
    for (let j = lo; j <= hi; j++) {
      const power = re[j]
      if (power < peak * 0.04 || power < total * 0.006 || power < re[j - 1] || power <= re[j + 1]) continue
      const a = Math.log(Math.max(1e-24, re[j - 1]) / power)
      const b = Math.log(Math.max(1e-24, re[j + 1]) / power)
      const freq = ((j + (0.5 * (a - b)) / (a + b)) * rate) / size
      const midi = 69 + 12 * Math.log2(freq / 440)
      const pitch = Math.round(midi)
      if (pitch < 25 || pitch > 108) continue
      const level = Math.sqrt(power)
      // Keep strong octave doublings in harmony mode. Weaker integer
      // multiples strengthen the fundamental rather than making extra notes.
      const fundamental = candidates.find((p) => {
        const ratio = freq / p.freq
        const harmonic = Math.round(ratio)
        return (
          harmonic >= 2 &&
          harmonic <= 10 &&
          Math.abs(ratio / harmonic - 1) < 0.022 &&
          (level < p.level * 0.83 || (!poly && level < p.level * 2.2))
        )
      })
      if (fundamental) fundamental.score += level * 0.5
      else candidates.push({ pitch, midi, freq, level, score: level })
    }
    candidates.sort((a, b) => b.score - a.score)
    return candidates.slice(0, poly ? 6 : 1)
  }
}

function pitchDetector({ frames, sampleRate, mode }) {
  const poly = mode === 'harmony'
  // Integrate before downsampling. Retained PCM remains bounded even for a
  // 192 kHz ten-minute clip. Work and pitch resolution depend on this rate.
  const stride = Math.max(1, Math.round(sampleRate / 11025))
  const rate = sampleRate / stride
  const pcm = new Float32Array(Math.ceil(frames / stride))
  const step = Math.round(rate * 0.01)
  const count = Math.ceil(pcm.length / step)
  const rms = new Float32Array(count)
  return {
    sample(x, pos) {
      pcm[Math.floor(pos / stride)] += x / stride
    },
    analyze(progress) {
      let peak = 0
      for (let i = 0; i < pcm.length; i++) rms[Math.floor(i / step)] += pcm[i] * pcm[i]
      for (let i = 0; i < count; i++) {
        rms[i] = Math.sqrt(rms[i] / step)
        peak = Math.max(peak, rms[i])
      }
      const floor = Math.max(1e-4, peak * 0.018)
      const read = pitchReader(pcm, rate, poly)
      const active = new Map(),
        hits = []
      const flush = (p, x) => {
        active.delete(p)
        if (x.seen < (poly ? 6 : 4)) return
        push(
          hits,
          p,
          (x.first * step) / rate,
          Math.min(frames / sampleRate, ((x.last + 1) * step) / rate),
          x.level,
        )
      }
      for (let i = 0; i < count; i++) {
        if (!(i % 100)) progress(i / count)
        for (const [p, x] of active) if (i - x.last > 3) flush(p, x)
        if (rms[i] < floor) continue
        const peaks = read(i * step + Math.floor(step / 2))
        const attack = rms[i] > 2.2 * Math.max(floor, rms[i - 1] || 0, rms[i - 2] || 0)
        for (const candidate of peaks) {
          let p = candidate.pitch
          // A small hysteresis prevents vibrato at a semitone boundary from
          // triggering extra notes. Harmony pitches are tracked independently.
          if (!poly && active.size) {
            const old = [...active.values()].sort((a, b) => b.last - a.last)[0]
            if (Math.abs(old.pitch - candidate.midi) < 0.64) p = old.pitch
          }
          const old = active.get(p)
          if (attack && old && i - old.first > 6) flush(p, old)
          if (!active.has(p)) active.set(p, { pitch: p, first: i, seen: 0, level: 0 })
          const x = active.get(p)
          if (x.last === i) continue
          x.last = i
          x.seen++
          x.level = Math.max(x.level, candidate.level)
        }
      }
      for (const [p, x] of active) flush(p, x)
      return hits
    },
  }
}

// Chunk boundaries are independent of note, envelope and FFT boundaries.
// Combining correlated channels with the proper polarity avoids erasing
// sources recorded with a reversed stereo channel.
export function receiver(send) {
  let plan,
    detector,
    pos = 0
  return ({ data }) => {
    try {
      if (data.plan) {
        plan = data.plan
        detector = plan.mode === 'drums' ? drumDetector(plan) : pitchDetector(plan)
        send({ more: true, progress: 0 })
        return
      }
      const [l, r] = data.channels
      let corr = 0
      if (r) for (let i = 0; i < l.length; i += 8) corr += l[i] * r[i]
      const sign = corr < 0 ? -1 : 1
      for (let i = 0; i < l.length; i++) {
        const x = r ? (l[i] + sign * r[i]) * 0.5 : l[i]
        if (!Number.isFinite(x)) throw Error('Audio contains invalid PCM samples.')
        detector.sample(x, pos++)
      }
      if (pos < plan.frames) return send({ more: true, progress: (0.2 * pos) / plan.frames })
      const hits = detector.analyze((ratio) => send({ progress: 0.2 + 0.8 * ratio }))
      send({ result: finish(hits, plan) })
    } catch (err) {
      send({ error: err.message })
    }
  }
}
if (typeof WorkerGlobalScope !== 'undefined') self.onmessage = receiver((value) => self.postMessage(value))
