// Web MIDI supplies complete messages. The recorder converts their timestamps
// to seconds from the first captured sample, including any count-in offset.
const limit = 100000
const byStart = (a, b) => a.start - b.start || a.order - b.order

function frame(pitch, count, notes) {
  return {
    pitch,
    cents: 0,
    count,
    notes,
    guess: 'unknown',
    reason: 'Notes came from the selected MIDI input. Choose a score for the instrument.',
    confidence: 0,
  }
}

export class TakeInput {
  constructor(bpm) {
    if (!Number.isFinite(bpm) || bpm <= 0) throw Error('Invalid take tempo.')
    this.bpm = bpm
    this.held = new Map()
    this.pedal = new Set()
    this.closed = []
    this.attacks = 0
  }

  release(key, seconds) {
    const note = this.held.get(key)
    if (!note || seconds < note.start) return
    this.held.delete(key)
    if (seconds > note.start) {
      note.end = seconds
      this.closed.push(note)
    }
  }

  push(data, seconds) {
    if (this.end !== undefined) throw Error('MIDI take already finished.')
    if (!Number.isFinite(seconds) || seconds < 0 || !(data instanceof Uint8Array) || data.length !== 3) return
    const [status, pitch, value] = data
    if (pitch > 127 || value > 127) return
    const type = status & 0xf0
    const channel = status & 15
    const key = (channel << 7) | pitch
    const previous = this.held.get(key)
    if (type === 0x90 && value > 0) {
      if (previous && seconds < previous.start) return
      if (this.attacks >= limit) throw Error('MIDI take reached the 100,000 note limit.')
      // A repeated attack on the same input key ends the previous note even
      // when a controller omitted its release or the pedal is still down.
      this.release(key, seconds)
      this.held.set(key, { pitch, start: seconds, velocity: value / 127, order: this.attacks++ })
    } else if (type === 0x80 || type === 0x90) {
      if (!previous || seconds < previous.start) return
      if (this.pedal.has(channel)) previous.sustained = true
      else this.release(key, seconds)
    } else if (type === 0xb0) {
      if (pitch === 64 && value >= 64) {
        this.pedal.add(channel)
        return
      }
      const allOff = pitch === 120 || pitch === 123
      if (!allOff && pitch !== 64 && pitch !== 121) return
      this.pedal.delete(channel)
      for (const [id, note] of this.held)
        if (id >> 7 === channel && (allOff || note.sustained)) this.release(id, seconds)
    }
  }

  notes(events, seconds) {
    const notes = []
    for (const n of events.sort(byStart)) {
      const stop = Math.min(n.end ?? seconds, seconds)
      if (stop <= n.start) continue
      const start = (n.start * this.bpm) / 60
      notes.push({ pitch: n.pitch, start, duration: (stop * this.bpm) / 60 - start, velocity: n.velocity })
    }
    return notes
  }

  snapshot(seconds) {
    if (!Number.isFinite(seconds)) throw Error('Invalid MIDI take time.')
    // Keep sustained notes visible over a busy accompaniment. The map has at
    // most 16 channels × 128 keys. Never scan the full take on a UI refresh.
    const held = [...this.held.values()].slice(-32)
    const recent = this.closed.slice(Math.max(0, this.closed.length - (32 - held.length)))
    return frame(
      held.at(-1)?.pitch ?? null,
      this.closed.length + this.held.size,
      this.notes(recent.concat(held), this.end ?? seconds),
    )
  }

  finish(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) throw Error('Invalid MIDI take duration.')
    if (this.end === undefined) {
      this.end = seconds
      // Pending messages can be ahead of the last WAV block when input stops.
      this.closed = this.closed.concat([...this.held.values()]).filter((n) => n.start < seconds)
      this.held.clear()
      this.pedal.clear()
    }
    const notes = this.notes(this.closed, this.end)
    return frame(null, notes.length, notes)
  }
}
