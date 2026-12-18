import { clamp, spell } from './music.js'
import { analyzeChord } from './harmony.js'
import { fadeGain } from './fade-audio.js'

const unit = (n) => Math.min(1, Math.max(0, n))
const gain = (db) => (db <= -60 ? 0 : 10 ** (db / 20))
const binCount = 96

// Read the same post-fader channel or post-limiter master heard in playback.
// This is a leaf connection. It never routes another copy to the speakers or
// changes the existing meter's window, smoothing, or output connections.
function tap(source) {
  const rate = source.context.sampleRate
  const node = source.context.createAnalyser()
  node.fftSize = clamp(2 ** Math.round(Math.log2(rate * 0.093)), 2048, 8192)
  node.smoothingTimeConstant = 0
  const hz = rate / node.fftSize
  const frequency = new Float32Array(node.frequencyBinCount)
  const samples = new Float32Array(node.fftSize)
  const edges = new Uint16Array(binCount + 1)
  const maxHz = Math.min(18000, rate / 2)
  for (let i = 0; i <= binCount; i++) {
    const frequencyHz = 32 * (maxHz / 32) ** (i / binCount)
    edges[i] = Math.max(1, Math.min(frequency.length - 1, Math.round(frequencyHz / hz)))
  }
  source.connect(node)
  return {
    source,
    node,
    hz,
    frequency,
    samples,
    edges,
    span: Math.min(samples.length, Math.max(256, Math.round(rate * 0.021))),
  }
}

// Blackman-window peaks bend smoothly across adjacent bins in dB space.
// Interpolate their centers before converting to semitones. Suppress likely
// overtones of a lower peak, and abstain on diffuse/noisy spectra. This is a
// pitch-class estimate for audio-only passages, not a chord transcription.
function spectralChroma({ frequency, hz }, chroma, brightness) {
  if (brightness < 0.045) return false
  const first = Math.max(2, Math.round(42 / hz))
  const last = Math.min(frequency.length - 2, Math.floor(2000 / hz))
  let peak = -Infinity
  for (let k = first; k <= last; k++) peak = Math.max(peak, frequency[k])
  if (peak < -77) return false
  let total = 0
  const tones = []
  for (let k = first; k <= last; k++) {
    const center = frequency[k]
    total += 10 ** ((center - peak) / 10)
    const left = frequency[k - 1],
      right = frequency[k + 1]
    if (center < peak - 15 || center <= left || center < right) continue
    const shift = Number.isFinite(left + right) ? (0.5 * (left - right)) / (left - 2 * center + right) : 0
    const f = (k + shift) * hz
    if (f < 39) continue
    let harmonic = false
    for (const prior of tones) {
      const multiple = f / prior
      if (multiple > 1.8 && multiple < 10.1 && Math.abs(multiple - Math.round(multiple)) < 0.04) {
        harmonic = true
        break
      }
    }
    if (harmonic) continue
    tones.push(f)
    const pc = Math.round(69 + 12 * Math.log2(f / 440)) % 12
    chroma[pc] = Math.max(chroma[pc], brightness * 10 ** ((center - peak) / 30))
  }
  if (total > 12 || tones.length > 6) {
    chroma.fill(0)
    return false
  }
  return tones.length > 0
}

function measure(tap, frame, sensitivity, rise, fall) {
  const { node, frequency, samples, span, edges, hz } = tap
  node.getFloatFrequencyData(frequency)
  node.getFloatTimeDomainData(samples)
  // The FFT needs a long window to distinguish pitches, but using only its
  // newest 21 ms for the oscilloscope and onsets keeps drum attacks prompt.
  const begin = samples.length - span
  let power = 0
  for (let i = begin; i < samples.length; i++) power += samples[i] * samples[i]
  const rms = Math.sqrt(power / span) * sensitivity
  const level = unit(Math.sqrt(Math.max(0, rms - 0.00012) * 3.5))
  for (let i = 0; i < frame.wave.length; i++) {
    frame.wave[i] = clamp(
      samples[begin + Math.floor((i * span) / frame.wave.length)] * sensitivity * 2,
      -1,
      1,
    )
  }
  frame.rms += (level - frame.rms) * (level > frame.rms ? rise : fall)
  let low = 0,
    mid = 0,
    high = 0
  const trim = 20 * Math.log10(sensitivity)
  for (let i = 0; i < binCount; i++) {
    const start = edges[i],
      end = Math.max(start + 1, edges[i + 1])
    let peak = -Infinity
    for (let j = start; j < end; j++) peak = Math.max(peak, frequency[j])
    const value = unit((peak + trim + 80) / 62) ** 2
    const prev = frame.bins[i]
    const band = (frame.bins[i] = prev + (value - prev) * (value > prev ? rise : fall))
    const center = (start + end - 1) * 0.5 * hz
    if (center < 180) low = Math.max(low, band)
    else if (center < 2500) mid = Math.max(mid, band)
    else high = Math.max(high, band)
  }
  frame.bass = low
  frame.mid = mid
  frame.high = high
  return level
}

export class VisualSignal {
  constructor() {
    this.frame = {
      playing: false,
      bins: new Float32Array(binCount),
      wave: new Float32Array(256),
      chroma: new Float32Array(12),
      chord: '',
      root: 0,
      key: '',
      pitchSource: '',
    }
    this.active = []
    this.notes = []
    this.lowest = new Uint8Array(12)
    this.strength = new Float32Array(12)
    this.release()
  }

  release() {
    this.all = null
    this.active.length = 0
    this.lastAt = -Infinity
    this.disconnect()
  }

  disconnect() {
    if (this.tap) {
      // A disposed audio graph may already have disconnected this branch.
      try {
        this.tap.source.disconnect(this.tap.node)
      } catch {}
      this.tap = null
    }
    this.previousTime = null
    this.level = 0
    const f = this.frame
    f.playing = false
    f.chord = f.pitchSource = ''
    f.rms = f.bass = f.mid = f.high = f.hit = 0
    f.chroma.fill(0)
    f.wave.fill(0)
    f.bins.fill(0)
  }

  // Playback supplies a time-sorted array, shared across animation frames.
  // Walk starts once and compact only the voices still sounding. The array
  // identity also changes when a new track is added during playback.
  sounding(all, at) {
    const list = this.active
    if (this.all !== all || at < this.lastAt) {
      this.all = all
      this.cursor = 0
      list.length = 0
    }
    this.lastAt = at
    let keep = 0
    for (const event of list) if (event.start + event.duration > at) list[keep++] = event
    list.length = keep
    while (this.cursor < all.length && all[this.cursor].start <= at) {
      const e = all[this.cursor++]
      if (e.start + e.duration > at) list.push(e)
    }
    return list
  }

  // Returned arrays belong to this reader. Consume them in the current
  // frame, or copy them when keeping a history.
  read(audio, s, at, ms, config = {}, held) {
    const p = audio.project || s.p
    const f = this.frame
    const only = config.source === 'track'
    const selected = p !== s.p && p.tracks.length === 1 ? 0 : s.t
    const meter = only ? audio.graph?.nodes?.[selected]?.meter : audio.graph?.meter
    const source = audio.playing && meter?.context?.createAnalyser ? meter : undefined
    if (!audio.playing && (this.tap || this.all)) this.release()
    else if (source !== this.tap?.source) {
      // Switching the monitored track should not rescan a long arrangement.
      this.disconnect()
      if (source) this.tap = tap(source)
    }

    f.root = p.root
    f.key = spell(p, p.root) + ' ' + p.scale.toLowerCase()
    f.playing = !!audio.playing
    f.chord = f.pitchSource = ''
    const sGain = clamp(config.sensitivity, 0.25, 3, 1)
    const smoothing = clamp(config.smoothing, 0, 1, 0.45)
    const dt = this.previousTime == null ? 1000 : clamp(ms - this.previousTime, 1, 250)
    this.previousTime = ms
    const rise = smoothing ? 1 - Math.exp(-dt / (smoothing * 36)) : 1
    const fall = smoothing ? 1 - Math.exp(-dt / (smoothing * 265)) : 1
    if (this.tap) {
      const level = measure(this.tap, f, sGain, rise, fall)
      f.hit = Math.max(
        unit((level - this.level - 0.025) * 3.3),
        f.hit * Math.exp(-dt / (85 + 95 * smoothing)),
      )
      this.level = level
    }

    const strength = this.strength
    strength.fill(0)
    const notes = this.notes
    notes.length = 0
    const lowest = this.lowest
    lowest.fill(128)
    let recording = false
    const add = (pitch, volume) => {
      if (!(volume >= 0.001)) return
      const pc = pitch % 12
      lowest[pc] = Math.min(lowest[pc], pitch)
      strength[pc] = Math.max(strength[pc], unit(Math.sqrt(volume * sGain * 2)))
    }
    if (f.playing && audio.all) {
      const solo = p.tracks.some((t) => t.solo)
      const master = only ? 1 : gain(p.master)
      for (const e of this.sounding(audio.all, at)) {
        if (only && e.index !== selected) continue
        const t = p.tracks[e.index]
        if (!t || t.mute || (solo && !t.solo) || t.instrument === 'drums' || t.frozen?.instrument === 'drums')
          continue
        const envelope = e.fade ? fadeGain(e.fade, at * (audio.sec ?? 60 / p.bpm) - e.fade.start) : 1
        const volume = gain(t.volume) * master * envelope
        if (e.n) add(e.n.pitch, e.n.velocity * volume)
        else if (e.c && volume > 0.001) recording = true
      }
    }
    const live = s.arm >= 0 ? s.arm : s.t
    if ((!only || selected === live) && s.p.tracks[live]?.instrument !== 'drums') {
      if (held) for (const [pitch, n] of held) add(n.pitch ?? pitch, n.v)
      else if (f.playing && s.liveTake) {
        const offset = at - s.liveTake.start
        for (const n of s.liveTake.notes)
          if (n.start <= offset && n.start + n.duration >= offset) add(n.pitch, n.velocity)
      }
    }
    for (const pitch of lowest) if (pitch < 128) notes.push(pitch)
    if (notes.length) {
      f.pitchSource = 'midi'
      if (notes.length >= 3) f.chord = analyzeChord(p, notes)?.label || ''
    } else if (recording && this.tap && spectralChroma(this.tap, strength, this.level)) {
      f.pitchSource = 'audio'
    }
    for (let i = 0; i < 12; i++) {
      const change = strength[i] - f.chroma[i]
      f.chroma[i] += change * (!f.playing ? 1 : change > 0 ? rise : fall)
      if (f.chroma[i] < 0.001) f.chroma[i] = 0
    }
    return f
  }
}
