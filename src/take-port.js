import { TakeInput } from './take-input.js'

// Web MIDI event timestamps and performance.now() use the same time origin.
// Convert delivery delay to audio time so a busy renderer does not quantize
// a burst of notes to the moment it becomes responsive again.
export function capturePort(port, bpm, ctx, start) {
  const input = new TakeInput(bpm)
  const elapsed = () => ctx.currentTime - start
  let closed = false,
    warning = '',
    cutoff
  function detach() {
    closed = true
    port.removeEventListener('midimessage', message)
    port.removeEventListener('statechange', state)
  }
  function stop(reason) {
    if (closed) return
    warning = reason
    detach()
    cutoff = Math.max(0, elapsed())
    // Close ringing notes before the signal disappears. Continue using
    // bounded snapshots until the audio take has finished.
    for (let channel = 0; channel < 16; channel++)
      input.push(new Uint8Array([0xb0 | channel, 120, 0]), cutoff)
  }
  function state() {
    if (port.state === 'disconnected') stop('MIDI input disconnected. Audio is still recording.')
  }
  function message(event) {
    if (closed) return
    const delay =
      Number.isFinite(event.timeStamp) && event.timeStamp > 0
        ? Math.max(0, performance.now() - event.timeStamp) / 1000
        : 0
    try {
      input.push(event.data, elapsed() - delay)
    } catch {
      stop('MIDI capture stopped. Audio is still recording.')
    }
  }
  if (port.state === 'disconnected') throw Error('MIDI input disconnected. Choose a different source.')
  try {
    port.addEventListener('statechange', state)
    port.addEventListener('midimessage', message)
  } catch (error) {
    detach()
    throw error
  }
  return {
    cancel: detach,
    get warning() {
      return warning
    },
    snapshot() {
      return input.snapshot(cutoff ?? Math.max(0, elapsed()))
    },
    finish(duration) {
      detach()
      const result = input.finish(Math.min(cutoff ?? duration, duration))
      return { ...result, external: true, warning }
    },
  }
}
