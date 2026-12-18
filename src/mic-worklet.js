// No monitoring. The output remains silent even if the graph is routed to speakers.
class MicTap extends AudioWorkletProcessor {
  constructor() {
    super()
    this.frames = new Int16Array(4096)
    this.used = 0
    this.peak = 0
    this.running = false
    this.port.onmessage = ({ data }) => {
      if (Number.isFinite(data.start)) {
        this.begin = data.start
        this.running = true
      }
      if (data === 'stop') {
        this.running = false
        this.flush()
        this.port.postMessage({ done: true })
      }
    }
  }
  flush() {
    if (!this.used) return
    const buffer = this.frames.buffer
    this.port.postMessage({ buffer, used: this.used, peak: this.peak }, [buffer])
    this.frames = new Int16Array(4096)
    this.used = 0
    this.peak = 0
  }
  process(inputs) {
    const channels = inputs[0]
    if (this.running && channels?.length) {
      const l = channels[0],
        r = channels[1] || l
      for (let i = Math.max(0, this.begin - currentFrame); i < l.length; i++) {
        this.peak = Math.max(this.peak, Math.abs(l[i]), Math.abs(r[i]))
        this.frames[this.used++] = Math.round(Math.min(1, Math.max(-1, l[i])) * 32767)
        this.frames[this.used++] = Math.round(Math.min(1, Math.max(-1, r[i])) * 32767)
        if (this.used === this.frames.length) this.flush()
      }
    }
    return true
  }
}
registerProcessor('cure8-mic-tap', MicTap)
