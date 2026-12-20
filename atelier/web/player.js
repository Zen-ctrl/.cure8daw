import { defaultGate } from '../palette.js'

// Ticks match the MIDI file, with one sixteenth note equal to 120 ticks.
export function notes(state) {
  const { steps, index, transpose } = state
  const result = []
  for (let i = 0; i < 16; i++)
    for (const key of steps[i]) {
      let length = Math.min(16 - i, index >= 18 ? 0.75 : defaultGate(index))
      for (let j = i + 1; j < i + length; j++) if (steps[j].includes(key)) length = j - i
      result.push({
        key: key + (index >= 18 ? 0 : transpose),
        at: i * 120,
        length: Math.round(length * 120),
        velocity: i % 4 === 0 ? 110 : i % 2 === 0 ? 93 : 78,
      })
    }
  return result
}

export class Player {
  constructor(module, rate, notify = () => {}) {
    this.dsp = new WebAssembly.Instance(module).exports
    this.rate = rate
    this.dsp.setup(rate)
    this.left = new Float32Array(this.dsp.memory.buffer, this.dsp.lbuf(), 256)
    this.right = new Float32Array(this.dsp.memory.buffer, this.dsp.rbuf(), 256)
    this.notify = notify
    this.playing = false
    this.position = 0
  }
  update(state) {
    if (this.playing) this.cut()
    const previous = this.frames
    this.index = state.index
    this.frames = Math.round((this.rate * 240) / state.bpm)
    this.control(state)
    this.events = []
    const add = (tick, key, velocity, step = -1) =>
      this.events.push({
        frame: Math.round((tick * this.frames) / 1920),
        key,
        velocity,
        step,
      })
    for (let i = 0; i < 16; i++) add(i * 120, 0, 0, i)
    for (const n of notes(state)) {
      add(n.at, n.key, n.velocity)
      add(n.at + n.length, n.key, 0)
    }
    this.events.sort((a, b) => a.frame - b.frame || a.velocity - b.velocity)
    this.next = 0
    if (this.playing) {
      this.position = Math.floor((this.position / previous) * this.frames)
      while (this.next < this.events.length && this.events[this.next].frame < this.position) this.next++
    }
  }
  control({ volume, tone, spread }) {
    this.dsp.control(volume * 0.01, tone * 0.01, spread * 0.01)
  }
  start(once = false) {
    this.cut()
    this.once = once
    this.playing = true
    this.next = 0
    this.position = 0
  }
  cut() {
    for (let k = 1; k <= 128; k++) this.dsp.lift(k)
  }
  stop() {
    this.playing = false
    this.cut()
    this.notify(-1)
  }
  pump(l, r) {
    let off = 0
    while (off < l.length) {
      let count = Math.min(256, l.length - off)
      if (this.playing) {
        const e = this.events[this.next]
        if (e && e.frame <= this.position) {
          if (e.step >= 0) this.notify(e.step)
          else if (e.velocity) this.dsp.press(this.index, e.key, e.velocity / 127, e.key + 1)
          else this.dsp.lift(e.key + 1)
          this.next++
          continue
        }
        if (this.position >= this.frames) {
          if (this.once) this.stop()
          this.next = 0
          this.position = 0
          continue
        }
        count = Math.min(count, (e?.frame ?? this.frames) - this.position)
        this.position += count
      }
      this.dsp.render(count)
      for (let i = 0; i < count; i++) {
        l[off + i] = this.left[i]
        r[off + i] = this.right[i]
      }
      off += count
    }
  }
}
