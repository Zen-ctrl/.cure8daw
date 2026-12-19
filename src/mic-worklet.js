// No monitoring. The output remains silent even if the graph is routed to speakers.
class MicTap extends AudioWorkletProcessor {
  constructor() {
    super()
    this.used = 0
    this.peak = 0
    this.ended = false
    this.received = false
    this.port.onmessage = ({ data }) => {
      if (this.ended) return
      if (data === 'stop') return this.stop()
      if (this.frames || !Number.isSafeInteger(data?.start)) return
      this.next = this.lastInput = data.start
      // Live analysis needs a shorter wait for each transfer. Keep the larger
      // batches for audio-only and deferred analysis to reduce message traffic.
      const quanta = data.live ? Math.min(16, Math.max(1, Math.round((sampleRate * 0.011) / 128))) : 16
      this.frames = new Int16Array(2 * 128 * quanta)
    }
  }
  stop(error) {
    this.ended = true
    this.flush()
    this.port.postMessage(error ? { done: true, error } : { done: true })
    return false
  }
  flush() {
    if (!this.used) return
    const { buffer, length } = this.frames
    this.port.postMessage({ buffer, used: this.used, peak: this.peak }, [buffer])
    this.frames = this.ended ? null : new Int16Array(length)
    this.used = 0
    this.peak = 0
  }
  process(inputs, outputs) {
    if (this.ended) return false
    if (!this.frames) return true
    const channels = inputs[0]
    const l = channels?.[0]
    const end = currentFrame + (l?.length || outputs?.[0]?.[0]?.length || 128)
    if (end <= this.next) return true
    // Preserve the timeline across late starts, missing channels and skipped
    // render quanta. Never create an empty take or fill an unbounded gap.
    const gapEnd = l?.length ? currentFrame : end
    if (gapEnd - this.lastInput > sampleRate / 4) return this.stop('Recording input disconnected.')
    if (!l?.length && !this.received) return true
    let missing = (gapEnd - this.next) * 2
    while (missing > 0) {
      const n = Math.min(missing, this.frames.length - this.used)
      this.frames.fill(0, this.used, this.used + n)
      this.used += n
      missing -= n
      if (this.used === this.frames.length) this.flush()
    }
    if (l?.length) {
      const r = channels[1] || l
      this.received = true
      this.lastInput = end
      for (let i = Math.max(0, this.next - currentFrame); i < l.length; i++) {
        this.peak = Math.max(this.peak, Math.abs(l[i]), Math.abs(r[i]))
        this.frames[this.used++] = Math.round(Math.min(1, Math.max(-1, l[i])) * 32767)
        this.frames[this.used++] = Math.round(Math.min(1, Math.max(-1, r[i])) * 32767)
        if (this.used === this.frames.length) this.flush()
      }
    }
    this.next = end
    return true
  }
}
registerProcessor('cure8-mic-tap', MicTap)
