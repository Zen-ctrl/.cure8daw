import { clamp, db, label, number, session, track } from './common.js'

function unwrapRIFF(b) {
  if (b.toString('ascii', 0, 4) !== 'RIFF') return b
  if (b.toString('ascii', 8, 12) !== 'RMID') throw new Error('Expected a RIFF MIDI container.')
  for (let pos = 12; pos + 8 <= b.length;) {
    const len = b.readUInt32LE(pos + 4)
    if (len > b.length - pos - 8) break
    if (b.toString('ascii', pos, pos + 4) === 'data') return b.subarray(pos + 8, pos + 8 + len)
    pos += 8 + len + (len & 1)
  }
  throw new Error('Missing RIFF MIDI data.')
}

function channelVoice(channel, p) {
  if (channel === 9) return 'drums'
  if (p >= 32 && p < 40) return 'bass'
  if ((p >= 8 && p < 16) || (p >= 24 && p < 32) || (p >= 104 && p < 112)) return 'pluck'
  if ((p >= 16 && p < 24) || (p >= 40 && p < 56) || (p >= 88 && p < 104)) return 'pad'
  if (p >= 56 && p < 88) return 'lead'
  return 'piano'
}

function sequence(ctx, b) {
  let pos = 0,
    tick = 0,
    running,
    title = '',
    key
  const channels = new Map(),
    tempos = []
  function take() {
    if (pos >= b.length) throw new Error('Truncated MIDI track.')
    return b[pos++]
  }
  function variable() {
    let n = 0
    for (let i = 0; i < 4; i++) {
      const v = take()
      n = n * 128 + (v & 127)
      if (v < 128) return n
    }
    throw new Error('Invalid MIDI variable-length number.')
  }
  function release(c, n) {
    if (n && tick > n.start) {
      n.duration = tick - n.start
      c.notes.push(n)
    }
  }
  function sustainOff(c) {
    c.sustain = false
    for (const n of c.held) release(c, n)
    c.held = []
  }
  function allOff(c) {
    sustainOff(c)
    for (const pending of c.down.values()) for (const n of pending) release(c, n)
    c.down.clear()
  }
  while (pos < b.length) {
    ctx.guard()
    tick += variable()
    let status = take()
    if (status < 128) {
      if (!running) throw new Error('Missing MIDI running status.')
      status = running
      pos--
    }
    if (status >= 240) {
      running = null
      if (status !== 255 && status !== 240 && status !== 247)
        throw new Error('Unsupported MIDI system event.')
      const type = status === 255 ? take() : -1
      const size = variable()
      if (size > b.length - pos) throw new Error('Truncated MIDI meta event.')
      if (type === 47) break
      if (type === 3) {
        const bytes = b.subarray(pos, Math.min(pos + size, pos + 640))
        const text = bytes.toString('utf8')
        title = label(text.includes('\ufffd') ? new TextDecoder('windows-1252').decode(bytes) : text)
      }
      if (type === 81 && size === 3) {
        const micros = b.readUIntBE(pos, 3)
        if (micros) tempos.push({ tick, bpm: 60e6 / micros })
      }
      if (type === 89 && size === 2 && !key) {
        const fifths = b.readInt8(pos),
          minor = b[pos + 1]
        if (Math.abs(fifths) <= 7 && minor <= 1)
          key = { tick, root: (60 + 7 * fifths + 9 * minor) % 12, scale: minor ? 'Minor' : 'Major' }
      }
      pos += size
      continue
    }
    running = status
    const ch = status & 15,
      mode = status >> 4
    const a = take(),
      v = mode === 12 || mode === 13 ? 0 : take()
    if (a > 127 || v > 127) throw new Error('Invalid MIDI data byte.')
    if (!channels.has(ch))
      channels.set(ch, { ch, down: new Map(), held: [], notes: [], pan: 0, volume: -6, program: 0 })
    const c = channels.get(ch)
    if (mode === 9 && v > 0) {
      if (!c.down.has(a)) c.down.set(a, [])
      const pending = c.down.get(a)
      if (pending.length >= 512) throw new Error('Too many overlapping MIDI voices on a single pitch.')
      pending.push({ pitch: a, start: tick, velocity: v / 127 })
    } else if (mode === 8 || mode === 9) {
      const n = c.down.get(a)?.shift()
      if (n && c.sustain) c.held.push(n)
      else release(c, n)
    } else if (mode === 11) {
      if (a === 64 && v >= 64) c.sustain = true
      if (a === 64 && v < 64) sustainOff(c)
      if (a === 121) sustainOff(c)
      if (a === 120 || a === 123) allOff(c)
      if (a === 7 && !c.notes.length) c.volume = db(v / 100)
      if (a === 10 && !c.notes.length) c.pan = (v - 64) / (v >= 64 ? 63 : 64)
    } else if (mode === 12 && !c.notes.length) c.program = a
  }
  for (const c of channels.values()) allOff(c)
  return { title, channels: [...channels.values()].filter((c) => c.notes.length), tempos, tick, key }
}

export function midi(buffer, name) {
  const b = unwrapRIFF(buffer)
  if (b.length < 14 || b.toString('ascii', 0, 4) !== 'MThd' || b.readUInt32BE(4) < 6)
    throw new Error('Missing MIDI header.')
  const format = b.readUInt16BE(8),
    count = b.readUInt16BE(10),
    division = b.readUInt16BE(12)
  if (format > 2 || !count || count > 4096 || !division)
    throw new Error('Invalid MIDI format, track count or timebase.')
  const ctx = session(name),
    sequences = []
  let pos = 8 + b.readUInt32BE(4)
  while (pos + 8 <= b.length && sequences.length < count) {
    const len = b.readUInt32BE(pos + 4)
    if (len > b.length - pos - 8) throw new Error('MIDI chunk extends beyond end of file.')
    if (b.toString('ascii', pos, pos + 4) === 'MTrk')
      sequences.push(sequence(ctx, b.subarray(pos + 8, pos + 8 + len)))
    pos += 8 + len
  }
  if (sequences.length !== count) throw new Error('Missing MIDI track data.')
  const tempos = sequences.flatMap((s) => s.tempos).sort((a, b) => a.tick - b.tick)
  const key = sequences
    .map((s) => s.key)
    .filter(Boolean)
    .sort((a, b) => a.tick - b.tick)[0]
  if (key) {
    ctx.project.root = key.root
    ctx.project.scale = key.scale
  }
  if (tempos[0]?.tick === 0) ctx.project.bpm = Math.round(tempos[0].bpm * 1000) / 1000
  if (tempos.some((t) => Math.abs(t.bpm - ctx.project.bpm) > 0.001))
    ctx.warn('MIDI tempo changes were omitted. Musical beat positions were retained.')
  let ppq = division
  if (division & 32768) {
    const fps = -b.readInt8(12)
    if (![24, 25, 29, 30].includes(fps) || !b[13]) throw new Error('Invalid MIDI SMPTE timebase.')
    ppq = ((fps === 29 ? 30000 / 1001 : fps) * b[13] * 60) / ctx.project.bpm
  }
  let cursor = 0
  for (const s of sequences) {
    for (const c of s.channels) {
      const title = (s.title || name) + (s.channels.length > 1 ? ' · Ch ' + (c.ch + 1) : '')
      const t = track(title, channelVoice(c.ch, c.program), c.volume, c.pan)
      let first = Infinity,
        last = 0
      for (const n of c.notes) {
        first = Math.min(first, n.start)
        last = Math.max(last, n.start + n.duration)
      }
      // As in LMMS's MIDI import, anchor the clip to the measure containing
      // its first note rather than inserting empty measures before every part.
      const origin = Math.floor(first / ppq / 4) * 4
      for (const n of c.notes) {
        n.start = n.start / ppq - origin
        n.duration /= ppq
      }
      ctx.emit(t, {
        name: title,
        start: cursor + origin,
        duration: Math.ceil(last / ppq) - origin,
        notes: c.notes,
      })
      ctx.project.tracks.push(t)
    }
    if (format === 2) cursor += s.tick / ppq
  }
  if (format === 2) ctx.warn('Independent type 2 MIDI sequences were placed consecutively.')
  return ctx.finish()
}

function variable(n) {
  if (!(n >= 0) || n > 0x0fffffff) throw new Error('Note is too far from the previous event for MIDI export.')
  const bytes = [n & 127]
  for (n >>>= 7; n; n >>>= 7) bytes.unshift((n & 127) | 128)
  return bytes
}

function chunk(tag, payload) {
  const header = Buffer.alloc(8)
  header.write(tag, 'ascii')
  header.writeUInt32BE(payload.length, 4)
  return Buffer.concat([header, payload])
}

const programs = { piano: 0, pad: 89, bass: 33, lead: 81, pluck: 11, drums: 0 }
const PPQ = 960

export function exportMidi(project) {
  const bpm = clamp(number(project.bpm, 120), 4, 999)
  const micros = Math.round(60e6 / bpm)
  const meta = [0, 255, 81, 3, micros >>> 16, (micros >>> 8) & 255, micros & 255, 0, 255, 88, 4, 4, 2, 24, 8]
  if (Number.isInteger(project.root) && ['Major', 'Minor'].includes(project.scale)) {
    const minor = Number(project.scale === 'Minor')
    const relativeMajor = (project.root + 3 * minor) % 12
    const fifths = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5][relativeMajor]
    meta.push(0, 255, 89, 2, fifths & 255, minor)
  }
  const chunks = [chunk('MTrk', Buffer.from([...meta, 0, 255, 47, 0]))]
  let melodic = 0
  for (const lane of project.tracks) {
    // Keep the musical part and its instrument in MIDI exports of frozen tracks.
    const t = lane.frozen ? { ...lane, ...lane.frozen } : lane
    const events = []
    for (const c of t.clips)
      for (const n of c.notes || []) {
        const a = number(c.start) + number(n.start)
        const b = Math.min(a + number(n.duration), number(c.start) + number(c.duration, Infinity))
        if (!(b > a && a >= 0 && n.pitch >= 0 && n.pitch < 128 && n.velocity > 0)) continue
        const start = Math.round(a * PPQ),
          end = Math.max(start + 1, Math.round(b * PPQ))
        // Store tick, velocity and pitch in one exact integer. Keep tick
        // arithmetic out of JS bitwise operations (which truncate to 32 bits).
        if (end > Math.floor(Number.MAX_SAFE_INTEGER / 16384)) throw new Error('MIDI position out of range.')
        const key = Math.floor(n.pitch)
        const velocity = clamp(Math.round(n.velocity * 127), 1, 127)
        events.push(start * 16384 + velocity * 128 + key, end * 16384 + key)
      }
    if (!events.length) continue
    // At equal positions send note-offs first. Preserve input order among
    // notes of the same velocity, as the original event-list writer did.
    events.sort((a, b) => Math.floor(a / 128) - Math.floor(b / 128))
    const ch = t.instrument === 'drums' ? 9 : melodic++ % 15
    const channel = t.instrument !== 'drums' && ch >= 9 ? ch + 1 : ch
    const name = Buffer.from(label(t.name), 'utf8')
    const volume = clamp(Math.round(100 * 10 ** (number(t.volume, -6) / 20)), 0, 127)
    const pan = clamp(Math.round(64 + number(t.pan) * 64), 0, 127)
    const header = [
      0,
      255,
      3,
      ...variable(name.length),
      ...name,
      0,
      192 | channel,
      programs[t.instrument] ?? 0,
      0,
      176 | channel,
      7,
      volume,
      0,
      176 | channel,
      10,
      pan,
    ]
    // At most four delta bytes and three event bytes. Write directly to
    // the output buffer instead of allocating a temporary array per note.
    const data = Buffer.allocUnsafe(header.length + events.length * 7 + 4)
    data.set(header)
    let tick = 0,
      pos = header.length
    for (const event of events) {
      const at = Math.floor(event / 16384)
      const v = (event >>> 7) & 127
      const delta = at - tick
      if (delta > 0x0fffffff) throw new Error('Note is too far from the previous event for MIDI export.')
      if (delta >= 0x200000) data[pos++] = 128 | (delta >>> 21)
      if (delta >= 0x4000) data[pos++] = 128 | ((delta >>> 14) & 127)
      if (delta >= 0x80) data[pos++] = 128 | ((delta >>> 7) & 127)
      data[pos++] = delta & 127
      data[pos++] = (v ? 144 : 128) | channel
      data[pos++] = event & 127
      data[pos++] = v
      tick = at
    }
    data.set([0, 255, 47, 0], pos)
    chunks.push(chunk('MTrk', data.subarray(0, pos + 4)))
  }
  if (chunks.length === 1) throw new Error('No MIDI notes to export. Use WAV for audio tracks.')
  const head = Buffer.alloc(6)
  head.writeUInt16BE(1)
  head.writeUInt16BE(chunks.length, 2)
  head.writeUInt16BE(PPQ, 4)
  return Buffer.concat([chunk('MThd', head), ...chunks])
}
