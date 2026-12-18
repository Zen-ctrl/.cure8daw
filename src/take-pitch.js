// A mono melody estimate from stereo PCM. The worker owns only seven 10 ms
// hops per channel. All timing comes from captured samples, never a wall clock.
const gate = 0.0018
const shortest = 4
const hold = 5
const hysteresis = 0.76
const unknown = (reason) => ({ guess: 'unknown', reason, confidence: 0 })

// These are deliberately weak suggestions for choosing notation. The same
// range or envelope can be played by several different acoustic instruments.
function suggest(s) {
  const n = s.tonal
  if (s.attacks >= 3 && n < 0.18 * s.sounding && s.sounding < 0.65 * s.hops)
    return { guess: 'kit', reason: 'Short, separated attacks with little stable pitch.', confidence: 0.54 }
  if (n < 28) return unknown('Waiting for a longer pitched phrase.')
  if (s.low > n * 0.7)
    return {
      guess: 'bassTab',
      reason: 'Most of the line is below the low E of a standard guitar.',
      confidence: 0.68,
    }
  if (s.moving > n * 0.25 && s.held > n * 0.38)
    return { guess: 'voice', reason: 'Sustained notes with expressive pitch movement.', confidence: 0.52 }
  if (s.decaying > n * 0.31 && s.attacks >= 2) {
    if (s.rangeLow < 40 || s.rangeHigh > 88 || s.rangeHigh - s.rangeLow > 30)
      return { guess: 'piano', reason: 'Fading attacks across a wide keyboard range.', confidence: 0.46 }
    return {
      guess: 'guitar',
      reason: 'Plucked-sounding decays within the guitar register.',
      confidence: 0.43,
    }
  }
  if (s.held > n * 0.58 && s.bright > n * 0.62 && s.rangeLow >= 49 && s.rangeHigh <= 81)
    return { guess: 'altoSax', reason: 'Bright, sustained tone in the alto sax register.', confidence: 0.36 }
  return unknown('Stable pitch, but the instrument is ambiguous.')
}

function energy(x, start, length) {
  let sum = 0,
    power = 0
  for (let i = start; i < start + length; i++) {
    const v = x[i]
    power += v * v
    sum += v
  }
  return Math.max(0, (power - (sum * sum) / length) / length)
}

// Compare two 24 ms excerpts spaced symmetrically about the target hop.
// Normalized covariance cancels DC offset and penalizes large level changes.
// Pick the earliest credible period to avoid selecting multiples of a cycle.
function period(x, rate, scores) {
  const width = Math.round(rate * 0.024)
  const first = Math.round(rate / 2200)
  for (let lag = first - 1; lag < scores.length; lag++) {
    const start = (x.length - width - lag) >> 1
    let left = 0,
      right = 0,
      product = 0,
      power = 0
    for (let i = start; i < start + width; i++) {
      const a = x[i],
        b = x[i + lag]
      left += a
      right += b
      product += a * b
      power += a * a + b * b
    }
    const norm = power - (left * left + right * right) / width
    scores[lag] = norm > 1e-8 ? (2 * (product - (left * right) / width)) / norm : 0
  }
  let best = 0,
    cycle = 0
  for (let i = first; i < scores.length - 1; i++) {
    const a = scores[i - 1],
      b = scores[i],
      c = scores[i + 1]
    if (b < 0.6 || b <= a || b < c) continue
    const d = (a - c) / (2 * (a + c - 2 * b))
    const peak = b - ((a - c) * d) / 4
    if (peak > best + (cycle < 6 ? 0.1 : 0.065)) {
      best = peak
      cycle = i + d
    }
  }
  return best >= 0.71 ? cycle : 0
}

export class PitchTracker {
  constructor(rate, bpm) {
    if (!Number.isFinite(rate) || rate < 8000 || rate > 192000) throw Error('Invalid take sample rate.')
    if (!Number.isFinite(bpm) || bpm <= 0) throw Error('Invalid take tempo.')
    this.stride = Math.max(1, Math.round(rate / 9000))
    this.rate = rate / this.stride
    this.hop = Math.round(this.rate / 100)
    this.beats = bpm / (60 * rate)
    this.left = new Float32Array(this.hop * 7)
    this.right = new Float32Array(this.hop * 7)
    this.scores = new Float32Array(Math.ceil(this.rate / 30) + 2)
    this.frames = this.offset = this.step = 0
    this.l = this.r = this.partial = 0
    this.cents = 0
    this.level = this.previousLevel = 0
    this.notes = []
    this.stats = {
      hops: 0,
      sounding: 0,
      attacks: 0,
      tonal: 0,
      low: 0,
      moving: 0,
      held: 0,
      decaying: 0,
      bright: 0,
      rangeLow: 128,
      rangeHigh: 0,
    }
  }

  push(input) {
    if (this.done) throw Error('Take analysis already finished.')
    if (!(input instanceof Int16Array) || input.length % 2) throw Error('Expected stereo 16-bit PCM.')
    const divisor = this.stride * 32768
    for (let i = 0; i < input.length; i += 2) {
      this.l += input[i]
      this.r += input[i + 1]
      this.frames++
      if (++this.partial === this.stride) {
        this.sample(this.l / divisor, this.r / divisor)
        this.l = this.r = this.partial = 0
      }
    }
    return this.snapshot()
  }

  sample(l, r) {
    const index = 6 * this.hop + this.offset
    this.left[index] = l
    this.right[index] = r
    if (++this.offset < this.hop) return
    this.offset = 0
    if (this.step >= 3) this.analyze(this.step - 3)
    this.left.copyWithin(0, this.hop)
    this.right.copyWithin(0, this.hop)
    this.step++
  }

  analyze(k) {
    const h = this.hop
    // Follow the stronger channel. Interfaces may have a mic plugged into
    // only one side, or two inputs wired with opposite polarity.
    const a = energy(this.left, h * 3, h),
      b = energy(this.right, h * 3, h)
    const x = a >= b ? this.left : this.right
    const rms = Math.sqrt(Math.max(a, b))
    // A 10 ms slice near a low bass wave's extrema has very little variance.
    // Compare against both previous slices to avoid spurious repeated attacks.
    const attack = rms > Math.max(gate * 3, Math.max(this.level, this.previousLevel) * 2.8)
    this.previousLevel = this.level
    this.level = rms
    const s = this.stats
    s.hops++
    if (attack) s.attacks++
    if (rms >= gate) {
      s.sounding++
      this.attackAt ??= k
      this.lastSound = k
    } else this.attackAt = null
    const cycle = rms >= gate ? period(x, this.rate, this.scores) : 0
    if (!cycle) {
      this.pending = null
      if (this.active && k - this.active.last >= hold) this.close(this.releaseAt())
      return
    }
    // A rapid slide may produce many different valid periods without settling
    // on a replacement note. Do not leave the last confirmed pitch lit.
    if (this.active && k - this.active.last > hold + shortest) this.close(this.releaseAt())
    const midi = 69 + 12 * Math.log2(this.rate / (cycle * 440))
    const active = this.active
    const diff = active ? midi - active.pitch : 0
    const repeat = attack && !!active && k - active.first > 8
    if (active && !this.pending?.repeat && !repeat && Math.abs(diff) < hysteresis) {
      this.pending = null
      active.last = k
      active.peak = Math.max(active.peak, rms)
      active.total += midi
      active.seen++
    } else {
      if (!this.pending || Math.abs(midi - this.pending.pitch) >= hysteresis)
        this.pending = { pitch: Math.round(midi), first: k, last: k, peak: rms, repeat, total: 0, seen: 0 }
      const next = this.pending
      next.last = k
      next.peak = Math.max(next.peak, rms)
      next.total += midi
      if (++next.seen >= shortest) {
        if (active) {
          // A sung attack can straddle a semitone boundary before settling.
          // Correct that short, off-center attack instead of notating a trill.
          const step = next.pitch - active.pitch
          const bias = active.total / active.seen - active.pitch
          if (!next.repeat && Math.abs(step) === 1 && active.seen <= 10 && step * bias > 0.34) {
            next.first = active.first
            next.peak = Math.max(active.peak, next.peak)
          } else this.close(Math.min(next.first, active.last + hold))
        } else if (next.first - this.attackAt <= 3) next.first = this.attackAt
        this.active = next
        this.pending = null
      }
    }
    if (!this.active || this.pending) return
    const note = this.active
    this.cents = Math.round((midi - note.pitch) * 100)
    s.tonal++
    s.rangeLow = Math.min(s.rangeLow, note.pitch)
    s.rangeHigh = Math.max(s.rangeHigh, note.pitch)
    if (note.pitch < 40) s.low++
    // Relative to this note's mean, so static detuning is not vibrato.
    if (Math.abs(midi - note.total / note.seen) > 0.14) s.moving++
    if (k - note.first >= 14 && rms > note.peak * 0.57) s.held++
    if (rms < note.peak * 0.42) s.decaying++
    let roughness = 0
    for (let i = 3 * h; i < 4 * h; i++) roughness += (x[i] - x[i - 1]) ** 2
    const fundamental = 2 * Math.sin(Math.PI / cycle)
    if (roughness > h * rms * rms * fundamental * fundamental * 3.8) s.bright++
  }

  releaseAt() {
    return Math.min(this.lastSound + 1, this.active.last + 3)
  }

  note(end) {
    const active = this.active
    const perHop = this.hop * this.stride
    const start = active.first * perHop
    const stop = Math.min(this.frames, end * perHop)
    return {
      pitch: active.pitch,
      start: start * this.beats,
      duration: (stop - start) * this.beats,
      velocity: Math.min(1, 0.17 + Math.sqrt(active.peak)),
    }
  }

  close(end) {
    this.notes.push(this.note(end))
    this.active = null
    this.cents = 0
  }

  snapshot() {
    const pitch = this.active?.pitch ?? null
    const count = this.notes.length + Number(!!this.active)
    const notes = this.notes.slice(this.done ? 0 : Math.max(0, count - 32)).map((note) => ({ ...note }))
    if (this.active) notes.push(this.note(this.active.last + 1))
    return { pitch, cents: this.cents, notes, count, ...suggest(this.stats) }
  }

  finish() {
    if (!this.done) {
      // Supply the detector's look-ahead without lengthening the take.
      if (this.partial) this.sample(this.l / (this.partial * 32768), this.r / (this.partial * 32768))
      while (this.offset) this.sample(0, 0)
      for (let i = 0; i < 3 * this.hop; i++) this.sample(0, 0)
      if (this.active) this.close(this.releaseAt())
      this.done = true
    }
    return this.snapshot()
  }
}
