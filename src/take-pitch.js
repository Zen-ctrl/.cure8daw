// A mono melody estimate from stereo PCM. The worker owns up to seven 10 ms
// hops per channel. All timing comes from captured samples, never a wall clock.
// Confirmation and release times in analysis hops. Narrower thresholds
// suit fast runs, wider ones tolerate more movement on held vowels.
const responses = {
  balanced: [4, 5, 0.76],
  fast: [3, 4, 0.7],
  steady: [6, 6, 0.87],
}
export function pitchOptions(options = {}) {
  const response =
    typeof options.response === 'string' && Object.hasOwn(responses, options.response)
      ? options.response
      : 'balanced'
  const gateDb = Number.isFinite(options.gateDb) ? Math.max(-72, Math.min(-18, options.gateDb)) : -55
  const voice = options.voice === true
  return { response, gateDb, voice }
}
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
function period(x, rate, scores, voice) {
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
    // Very short periods have larger interpolation error. Insist on
    // stronger evidence before moving a high note down an octave.
    let margin = cycle < 6 ? 0.1 : cycle < 12 ? 0.065 : 0.04
    // Weak odd harmonics can distinguish successive half cycles of
    // a clear vowel. Relax only for near-perfect matches and keep a
    // larger margin on sharp peaks where interpolation is less reliable.
    if (voice && peak > 0.99) margin = Math.min(margin, Math.max(0.012, 0.11 * (2 * b - a - c) ** 2))
    if (peak > best + margin) {
      best = peak
      cycle = i + d
    }
  }
  return best >= 0.71 ? cycle : 0
}

export class PitchTracker {
  constructor(rate, bpm, options) {
    if (!Number.isFinite(rate) || rate < 8000 || rate > 192000) throw Error('Invalid take sample rate.')
    if (!Number.isFinite(bpm) || bpm <= 0) throw Error('Invalid take tempo.')
    const { response, gateDb, voice } = pitchOptions(options)
    const [shortest, hold, hysteresis] = responses[response]
    this.shortest = shortest
    this.hold = hold
    this.hysteresis = hysteresis
    this.gate = 10 ** (gateDb / 20)
    this.voice = voice
    this.stride = Math.max(1, Math.round(rate / (voice ? 12800 : 9000)))
    this.rate = rate / this.stride
    this.hop = Math.round(this.rate / 100)
    this.beats = bpm / (60 * rate)
    // The vocal lag is at most 16 ms. With the 24 ms comparison window
    // this fits in five hops, saving one hop of live look-ahead.
    this.ahead = voice ? 2 : 3
    this.left = new Float32Array(this.hop * (2 * this.ahead + 1))
    this.right = new Float32Array(this.left.length)
    this.scores = new Float32Array(Math.ceil(this.rate / (voice ? 65 : 30)) + 2)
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
    const index = this.left.length - this.hop + this.offset
    this.left[index] = l
    this.right[index] = r
    if (++this.offset < this.hop) return
    this.offset = 0
    if (this.step >= this.ahead) this.analyze(this.step - this.ahead)
    this.left.copyWithin(0, this.hop)
    this.right.copyWithin(0, this.hop)
    this.step++
  }

  analyze(k) {
    const { gate, shortest, hold, hysteresis } = this
    const h = this.hop
    const start = this.ahead * h
    // Follow the stronger channel. Interfaces may have a mic plugged into
    // only one side, or two inputs wired with opposite polarity.
    const a = energy(this.left, start, h),
      b = energy(this.right, start, h)
    const x = a >= b ? this.left : this.right
    const rms = Math.sqrt(Math.max(a, b))
    // A 10 ms slice near a low bass wave's extrema has very little variance.
    // Compare against both previous slices to avoid spurious repeated attacks.
    let attack = rms > Math.max(gate * 3, Math.max(this.level, this.previousLevel) * 2.8)
    // Syllables can separate without ever dropping below the gate. Look
    // for a pronounced dip followed by a recovery in the next 40 ms.
    // Skip low bass, where a 10 ms hop can cover less than half a cycle.
    const held = this.active
    if (held?.pitch > 44 && k - held.first > 8) {
      if (this.valley?.note !== held || k - this.valley.at > 4) this.valley = null
      if (rms < held.peak * 0.34 && (!this.valley || rms <= this.valley.rms))
        this.valley = { note: held, at: k, rms }
    }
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
    const cycle = rms >= gate ? period(x, this.rate, this.scores, this.voice) : 0
    const midi = cycle ? 69 + 12 * Math.log2(this.rate / (cycle * 440)) : 0
    const inRange = !this.voice || (midi >= 37.5 && midi < 84.5)
    // Trace alone subscribes to the raw contour, before note hysteresis.
    this.onPitch?.(k, cycle && inRange ? midi : 0)
    if (
      cycle &&
      inRange &&
      held &&
      this.valley?.note === held &&
      rms > Math.max(this.valley.rms * 2, held.peak * 0.42, gate * 3)
    ) {
      attack = true
      this.valley = null
    }
    if (!cycle || !inRange) {
      this.pending = null
      if (this.active && k - this.active.last >= hold) this.close(this.releaseAt())
      return
    }
    // A rapid slide may produce many different valid periods without settling
    // on a replacement note. Do not leave the last confirmed pitch lit.
    if (this.active && k - this.active.last > hold + shortest) this.close(this.releaseAt())
    const active = this.active
    const diff = active ? midi - active.pitch : 0
    const repeat = attack && !!active && k - active.first > 8
    if (active && !this.pending?.repeat && !repeat && Math.abs(diff) < hysteresis) {
      this.pending = null
      active.last = k
      active.latest = midi
      active.peak = Math.max(active.peak, rms)
      active.total += midi
      active.seen++
    } else {
      if (!this.pending || Math.abs(midi - this.pending.pitch) >= hysteresis)
        this.pending = {
          pitch: Math.round(midi),
          initial: midi,
          first: k,
          last: k,
          peak: rms,
          repeat,
          total: 0,
          seen: 0,
        }
      const next = this.pending
      next.last = k
      next.latest = midi
      next.peak = Math.max(next.peak, rms)
      next.total += midi
      // An exposed harmonic at the tail of a sung vowel can briefly win
      // over its fundamental. Require another two hops for that jump.
      const leap = active && Math.abs(next.pitch - active.pitch)
      const overtone = shortest >= 4 && (leap === 12 || leap === 19 || leap === 24)
      next.seen++
      if (this.voice && active && Math.abs(diff) < 1.5) this.cents = Math.round(diff * 100)
      // A vibrato crest can touch the next semitone for several hops.
      // Keep displaying the bend while waiting for a convincing step.
      const possibleVibrato =
        this.voice &&
        shortest >= 4 &&
        leap === 1 &&
        !next.repeat &&
        Math.abs(next.total / next.seen - active.pitch) < 0.9 &&
        next.seen < 7
      if (next.seen >= shortest + (overtone ? 2 : 0) && !possibleVibrato) {
        if (active) {
          // A sung attack can straddle a semitone boundary before settling.
          // Correct that short, off-center attack instead of notating a trill.
          const step = next.pitch - active.pitch
          const bias = active.total / active.seen - active.pitch
          // Count movement within the two notes, excluding the jump
          // between them so a clean chromatic run stays articulated.
          const drift = active.latest - active.initial + (midi - next.initial)
          const drifting = this.voice && shortest >= 4 && step * drift > 0.8 && step * bias > 0.2
          if (!next.repeat && Math.abs(step) === 1 && active.seen <= 10 && (step * bias > 0.34 || drifting)) {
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
    for (let i = start; i < start + h; i++) roughness += (x[i] - x[i - 1]) ** 2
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
    this.valley = null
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
      for (let i = 0; i < this.ahead * this.hop; i++) this.sample(0, 0)
      if (this.active) this.close(this.releaseAt())
      this.done = true
    }
    return this.snapshot()
  }
}
