// Self-contained module for the browser, desktop and offline CLI worklets.
// Instant peak limiting, without a look-ahead delay or independent L/R drift.
// Compressor timing is smoothed in linear gain. Both inputs are stereo-linked.
export class DynamicsEnvelope {
  gain = 1
  peak = 0
  configure(rate, threshold, ratio, attack, release, makeup, mix, limiter) {
    this.limiter = limiter
    this.threshold = 10 ** (threshold / 20)
    this.slope = 1 - 1 / ratio
    this.attack = limiter ? 1 : -Math.expm1(-1000 / (rate * attack))
    this.release = -Math.expm1(-1000 / (rate * release))
    this.hold = Math.exp(-1000 / (rate * 3))
    this.dry = limiter ? 0 : 1 - mix
    this.wet = limiter ? 1 : mix * 10 ** (makeup / 20)
  }
  sample(peak) {
    if (!Number.isFinite(peak)) peak = 0
    this.peak = this.limiter ? peak : Math.max(peak, this.peak * this.hold)
    if (this.peak < 1e-18) this.peak = 0
    const target =
      this.peak <= this.threshold
        ? 1
        : this.limiter
          ? this.threshold / this.peak
          : (this.threshold / this.peak) ** this.slope
    if (target < this.gain) this.gain = this.limiter ? target : this.gain + this.attack * (target - this.gain)
    else this.gain += this.release * (target - this.gain)
    return this.dry + this.wet * this.gain
  }
}

if (typeof registerProcessor === 'function') {
  const param = (name, defaultValue, minValue, maxValue) => ({
    name,
    defaultValue,
    minValue,
    maxValue,
    automationRate: 'k-rate',
  })
  class Dynamics extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return [
        param('threshold', -20, -60, 0),
        param('ratio', 4, 1, 20),
        param('attack', 10, 0.1, 200),
        param('release', 160, 10, 2000),
        param('makeup', 0, -12, 24),
        param('mix', 1, 0, 1),
        param('external', 0, 0, 1),
        param('limiter', 0, 0, 1),
        param('meter', 0, 0, 1),
      ]
    }
    constructor() {
      super()
      this.env = new DynamicsEnvelope()
      this.low = 1
      this.count = 0
      this.port.onmessage = (event) => {
        if (event.data === 'stop') this.done = true
      }
    }
    process(inputs, outputs, p) {
      if (this.done) return false
      const env = this.env,
        signal = inputs[0],
        key = p.external[0] ? inputs[1] : signal
      const l = signal[0],
        r = signal[1] || l,
        a = key?.[0],
        b = key?.[1] || a
      const left = outputs[0][0],
        right = outputs[0][1]
      env.configure(
        sampleRate,
        p.threshold[0],
        p.ratio[0],
        p.attack[0],
        p.release[0],
        p.makeup[0],
        p.mix[0],
        p.limiter[0] > 0,
      )
      for (let i = 0; i < left.length; i++) {
        const gain = env.sample(a ? Math.max(Math.abs(a[i]), Math.abs(b[i])) : 0)
        left[i] = l ? l[i] * gain : 0
        right[i] = r ? r[i] * gain : 0
      }
      // Only active inspector panels request metering.
      if (p.meter[0]) {
        this.low = Math.min(this.low, env.gain)
        this.count += left.length
        if (this.count >= sampleRate / 15) {
          this.port.postMessage(this.low)
          this.low = 1
          this.count = 0
        }
      }
      return true
    }
  }
  registerProcessor('cure8-dynamics', Dynamics)
}
