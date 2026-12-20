import { Player, notes } from './player.js'
import { instruments } from '../palette.js'

export function midi(state) {
  const drum = state.index >= 18
  const events = []
  for (const { at, key, length, velocity } of notes(state)) {
    events.push([at, 144 + (drum ? 9 : 0), key, velocity], [at + length, 128 + (drum ? 9 : 0), key, 0])
  }
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const tempo = Math.round(60000000 / state.bpm)
  const body = [0, 255, 81, 3, tempo >>> 16, (tempo >>> 8) & 255, tempo & 255]
  let last = 0
  const delta = (tick) => {
    const d = tick - last
    if (d >= 128) body.push(128 | (d >> 7))
    body.push(d & 127)
    last = tick
  }
  for (const [tick, ...event] of events) {
    delta(tick)
    body.push(...event)
  }
  delta(1920)
  body.push(255, 47, 0)
  return new Uint8Array([
    77,
    84,
    104,
    100,
    0,
    0,
    0,
    6,
    0,
    0,
    0,
    1,
    1,
    224,
    77,
    84,
    114,
    107,
    0,
    0,
    body.length >> 8,
    body.length & 255,
    ...body,
  ])
}

export function bounce(module, state, rate = 44100) {
  const rack = new Player(module, rate)
  rack.update(state)
  rack.start(true)
  const frames = rack.frames + Math.round(2.25 * rate)
  const l = new Float32Array(frames),
    r = new Float32Array(frames)
  rack.pump(l, r)
  // Keep the complete bar, then trim only trailing silence.
  let n = frames
  while (n > rack.frames && Math.abs(l[n - 1]) + Math.abs(r[n - 1]) < 1 / 32768) n--
  const bytes = new Uint8Array(44 + 4 * n),
    view = new DataView(bytes.buffer)
  const str = (at, s) => bytes.set(new TextEncoder().encode(s), at)
  const u32 = (at, x) => view.setUint32(at, x, true)
  str(0, 'RIFF')
  u32(4, bytes.length - 8)
  str(8, 'WAVEfmt ')
  u32(16, 16)
  u32(20, 0x20001)
  u32(24, rate)
  u32(28, rate * 4)
  u32(32, 0x100004)
  str(36, 'data')
  u32(40, n * 4)
  for (let i = 0; i < n; i++) {
    const scale = 32767 * Math.min(1, (n - 1 - i) / 64)
    view.setInt16(44 + i * 4, Math.round(l[i] * scale), true)
    view.setInt16(46 + i * 4, Math.round(r[i] * scale), true)
  }
  return bytes
}

export async function session(state, bytes) {
  const audioId = crypto.randomUUID()
  const sound = instruments[state.index]
  const name = 'Atelier · ' + sound.name
  const fx = { attack: 1, release: 10, delay: 0, reverb: 0, cutoff: 20000, resonance: 0.707 }
  const duration = (((bytes.length - 44) / (44100 * 4)) * state.bpm) / 60
  const project = {
    version: 1,
    name,
    bpm: state.bpm,
    master: -1,
    root: (state.transpose + 120) % 12,
    scale: 'Minor',
    tracks: [
      {
        name,
        instrument: 'audio',
        color: sound.color,
        volume: 0,
        fx,
        clips: [{ name, start: 0, duration, audioId, notes: [] }],
      },
      {
        name: sound.name + ' · MIDI',
        instrument: state.index >= 18 ? 'drums' : 'piano',
        color: sound.color,
        mute: true,
        volume: -6,
        clips: [
          {
            name: 'Editable pattern',
            start: 0,
            duration: 4,
            notes: notes(state).map((n) => ({
              pitch: n.key,
              start: n.at / 480,
              duration: n.length / 480,
              velocity: n.velocity / 127,
            })),
          },
        ],
      },
    ],
  }
  const metadata = JSON.stringify({ project, assets: [[audioId, bytes.length]] })
  const compressed = await new Response(
    new Blob([metadata]).stream().pipeThrough(new CompressionStream('gzip')),
  ).blob()
  const size = new Uint8Array(4)
  new DataView(size.buffer).setUint32(0, compressed.size, true)
  return new Blob(['CURE8DAW', size, compressed, bytes])
}
