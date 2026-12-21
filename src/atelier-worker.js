// The offline worker receives only the hash-pinned, bundled Atelier 0.1.0 engine.
// Source and reproducible compiler flags live in atelier/web and atelier/build.mjs.
import { encodeExport, defaultRender } from './render-options.js'

const rate = 44100
export const engineDigest = '6c4a89d99232b5066a7aed56a420b9192862fa780ea9440e79127ad3e2cae0f4'
export async function printAtelier(
  engine,
  { index, bpm, notes, duration, tone = 1, width = 0.32, bits = 16 },
) {
  if (![16, 24].includes(bits)) throw Error('Choose 16-bit or 24-bit PCM.')
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= 20 ||
    ![duration, bpm, tone, width].every(Number.isFinite) ||
    duration <= 0 ||
    duration > 180 ||
    bpm < 20 ||
    bpm > 999 ||
    tone < 0 ||
    tone > 1 ||
    width < 0 ||
    width > 1 ||
    !Array.isArray(notes) ||
    !notes.length ||
    notes.length > 8192
  )
    throw Error('Choose a MIDI part up to 3 minutes and 8,192 notes.')
  const digest = await crypto.subtle.digest('SHA-256', engine)
  if (Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('') !== engineDigest)
    throw Error('The Atelier engine does not match the release. Reinstall CURE8.')
  const { instance } = await WebAssembly.instantiate(engine)
  const dsp = instance.exports
  dsp.setup(rate)
  dsp.control(0.8, tone, width)
  const left = new Float32Array(dsp.memory.buffer, dsp.lbuf(), 256)
  const right = new Float32Array(dsp.memory.buffer, dsp.rbuf(), 256)
  const length = Math.ceil(rate * duration)
  const channels = [new Float32Array(length), new Float32Array(length)]
  const frame = (beat) => Math.round((beat * 60 * rate) / bpm)
  const events = []
  for (const [i, n] of notes.entries()) {
    if (
      ![n.start, n.pitch, n.velocity, n.duration].every(Number.isFinite) ||
      n.pitch < 0 ||
      n.pitch > 127 ||
      !Number.isInteger(n.pitch) ||
      n.velocity < 0 ||
      n.velocity > 1 ||
      n.start < 0 ||
      n.duration <= 0 ||
      frame(n.start) >= length
    )
      throw Error('Invalid MIDI for Atelier.')
    if (!n.velocity) continue
    events.push(
      { at: frame(n.start), n, token: i + 1 },
      { at: Math.max(frame(n.start) + 1, frame(n.start + n.duration)), token: i + 1 },
    )
  }
  events.sort((a, b) => a.at - b.at || Number(!!a.n) - Number(!!b.n))
  let next = 0
  for (let at = 0; at < length;) {
    while (events[next]?.at === at) {
      const { n, token } = events[next++]
      if (n) dsp.press(index, n.pitch, n.velocity, token)
      else dsp.lift(token)
    }
    const block = Math.min(256, length - at, (events[next]?.at ?? length) - at)
    dsp.render(block)
    channels[0].set(left.subarray(0, block), at)
    channels[1].set(right.subarray(0, block), at)
    at += block
  }
  const out = await encodeExport(
    { length, numberOfChannels: 2, sampleRate: rate, getChannelData: (i) => channels[i] },
    { ...defaultRender, bits },
  )
  if (!out.subarray(44).some(Boolean)) throw Error('No audible output. Check the selected notes.')
  return out
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope)
  self.onmessage = async ({ data }) => {
    try {
      const bytes = await printAtelier(data.engine, data.options)
      self.postMessage({ bytes }, [bytes.buffer])
    } catch (err) {
      self.postMessage({ error: err.message })
    }
  }
