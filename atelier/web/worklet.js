import { Player } from './player.js'

class Rack extends AudioWorkletProcessor {
  constructor({ processorOptions: { module, state } }) {
    super()
    this.player = new Player(module, sampleRate, (step) => this.port.postMessage({ step }))
    this.meterFrames = 0
    this.peak = 0
    this.last = 0
    this.player.update(state)
    this.port.onmessage = ({ data }) => {
      const { op, key, token, velocity, state } = data
      const player = this.player
      if (op === 'update') player.update(state)
      if (op === 'control') player.control(state)
      if (op === 'start') player.start()
      if (op === 'stop') player.stop()
      if (op === 'lift') player.dsp.lift(token)
      if (op === 'press') player.dsp.press(player.index, key, velocity, token)
      if (op === 'panic') {
        player.stop()
        player.dsp.lift(0)
      }
    }
    this.port.postMessage({ ready: true })
  }
  process(inputs, outputs) {
    const [l, r] = outputs[0]
    if (!this.player.playing && this.player.dsp.active() === 0 && this.last === 0 && this.peak === 0)
      return true
    this.player.pump(l, r)
    for (let i = 0; i < l.length; i += 4) this.peak = Math.max(this.peak, Math.abs(l[i]), Math.abs(r[i]))
    this.meterFrames += l.length
    if (this.meterFrames >= sampleRate / 20) {
      const level = Math.round(Math.sqrt(this.peak) * 100)
      if (level !== this.last) this.port.postMessage({ level })
      this.last = level
      this.meterFrames = 0
      this.peak = 0
    }
    return true
  }
}
registerProcessor('atelier', Rack)
