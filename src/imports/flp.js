import { db, drumPitch, instrument, label, session, sliceNotes, track } from './common.js'

const ppqs = new Set([16, 24, 48, 72, 96, 120, 144, 168, 192, 384, 768, 960])
const legacyText = new TextDecoder('windows-1252')

function* events(b) {
  let pos = 22
  while (pos < b.length) {
    let id = b[pos++],
      sizeClass = id >>> 6
    if (id === 172) {
      if (pos + 4 > b.length) throw new Error('Incomplete extended FL event.')
      id = b.readUInt32LE(pos)
      pos += 4
      if (id < 256 || (id >>> 28) % 4) throw new Error('Invalid extended FL event class.')
      sizeClass = id >>> 30
    }
    let length = 0
    if (sizeClass < 3) length = 1 << sizeClass
    else {
      for (let shift = 0; ; shift += 7) {
        if (pos >= b.length || shift > 28) throw new Error('Invalid FL event length.')
        const next = b[pos++]
        if (shift === 28 && next > 15) throw new Error('Invalid FL event length.')
        length += (next & 127) * 2 ** shift
        if (!(next & 128)) break
      }
    }
    if (pos + length > b.length) throw new Error('Truncated FL event.')
    yield [id, sizeClass === 3 ? b.subarray(pos, pos + length) : b.readUIntLE(pos, length)]
    pos += length
  }
}

// Read layout hints separately. A delayed version / flags event must not
// change how earlier text, notes and playlist events have been interpreted.
function layout(b, ppq, ctx) {
  let version,
    flags,
    hasPatterns = false,
    oldNotes = false,
    newNotes = false,
    steps = false,
    count = 0
  for (const [id, v] of events(b)) {
    if (++count > 3000000) throw new Error('Too many FL events.')
    if (id === 199) {
      const value = v.toString('latin1', 0, 64).split('\0')[0].trim()
      const match = /^(\d{1,4})(?:\.(\d{1,3}))?(?:\.(\d{1,3}))?(?:\.\d+)?$/.exec(value)
      if (match && +match[1])
        version = Number(match[1]) * 1e6 + Number(match[2] || 0) * 1000 + Number(match[3] || 0)
    }
    if (id === 169) flags = v
    if (id === 65) hasPatterns = true
    if (id === 91 || id === 1) steps = true
    if (id === 224) {
      oldNotes ||= !(v.length % 20) && !!(v.length % 24)
      newNotes ||= !(v.length % 24) && !!(v.length % 20)
    }
  }
  const inferred = !version
  if (inferred) {
    if (ppq === 16) version = 1000000
    else if (oldNotes && !newNotes) version = 7000000
    else version = steps ? 9000000 : 20000000
    ctx.warn('No readable FL version. Checked item layouts directly. Verify channel names and timing.')
  } else if (version >= 27000000) {
    ctx.warn(
      'Newer FL Studio project. Only recognized layouts were imported. Check notes and playlist timing.',
    )
  }
  return { version, flags, hasPatterns, inferred }
}

// The same byte count can describe 5 modern notes or 6 early notes. Check
// field alignment throughout the record set before accepting a width. Do not
// scan for a new boundary inside an unknown payload.
function noteWidth(data, version, ppq) {
  for (const width of version < 8001000 ? [20, 24] : [24, 20]) {
    if (data.length % width) continue
    let ok = true
    for (let p = 0; p < data.length; p += width) {
      const pitch = width === 24 ? data.readUInt16LE(p + 12) : data[p + 12]
      if (
        pitch > 127 ||
        data.readUInt16LE(p + 6) >= 20480 ||
        data[p + width - 3] > 128 ||
        data.readUInt32LE(p) > 262144 * ppq ||
        data.readUInt32LE(p + 8) > 262144 * ppq
      ) {
        ok = false
        break
      }
    }
    if (ok) return width
  }
}

// FL 8.1 widened note records. Playlist item layouts changed independently.
// Prefer the feature flags to divisibility, which is ambiguous for many sets.
function playlistWidth(version, flags, b, ctx) {
  let width
  if (flags != null) width = !(flags & 2) ? 60 : flags & 8 ? 88 : 80
  else if (version < 8001000) width = 28
  else if (version < 20099001) width = 32
  else width = version >= 26000000 ? 88 : version >= 24000000 ? 80 : 60
  for (const size of new Set([width, 32, 60, 80, 88, 28])) {
    if (b.length % size) continue
    let ok = true
    for (let p = 0; p < b.length; p += size) {
      const base = b.readUInt16LE(p + 4)
      if (base === 20480) continue
      if (size === 28 && base === 0 && b.readUInt16LE(p + 6) === 20480) continue
      // Legacy pattern blocks in FL 9 precede the flexible playlist.
      if (size === 32 && b.readUInt16LE(p + 4) === 0 && b.readUInt16LE(p + 6) === 24576) continue
      ok = false
      break
    }
    if (ok) {
      if (size !== width)
        ctx.warn('FL playlist layout differs from the version hint. Used matching item boundaries.')
      return size
    }
  }
}

function playlist(b, version, step, ppq) {
  const items = []
  if (b.length / step > 40000) throw new Error('Too many playlist items.')
  for (let p = 0; p < b.length; p += step) {
    const base = b.readUInt16LE(p + 4),
      id = b.readUInt16LE(p + 6)
    const oldPat = base === 0
    const blockId = step === 28 ? 2279 : 999
    const pattern = oldPat ? blockId - (b.readUInt16LE(p + 12) & 4095) : id > base ? id - base : null
    const trackNumber = (version >= 12009001 ? 500 : 199) - b.readUInt16LE(p + 12)
    const off = p + (step === 28 ? 20 : 24)
    const origin = (pattern != null && !oldPat) || step >= 88 ? b.readInt32LE(off) / ppq : b.readFloatLE(off)
    const muted = step >= 32 && !!(b.readUInt16LE(p + 18) & 0x2000)
    const duration = b.readUInt32LE(p + 8) / ppq
    if (duration > 0)
      items.push({
        start: b.readUInt32LE(p) / ppq,
        duration,
        pattern,
        channel: id,
        muted,
        trackNumber,
        from: Number.isFinite(origin) && origin > 0 && origin < 262144 ? origin : 0,
      })
  }
  return items
}

export function flStudio(b, name) {
  if (
    b.length < 22 ||
    b.toString('latin1', 0, 4) !== 'FLhd' ||
    b.readUInt32LE(4) !== 6 ||
    b.toString('latin1', 14, 18) !== 'FLdt' ||
    b.readUInt32LE(18) !== b.length - 22
  )
    throw new Error('Invalid or incomplete FL Studio project header.')
  const format = b.readUInt16LE(8),
    ppq = b.readUInt16LE(12)
  if (format !== 0 && format !== 16) throw new Error('Expected an FL Studio project or piano roll score.')
  if (!ppqs.has(ppq)) throw new Error('Unsupported FL Studio timebase.')
  const ctx = session(name),
    { version, flags, hasPatterns, inferred } = layout(b, ppq, ctx),
    channels = new Map(),
    patterns = new Map(),
    arrangements = new Map(),
    stepData = new Map()
  let bpm,
    coarse = 120,
    fine = 0,
    active = 0,
    channel,
    current,
    pat,
    beatsPerBar = 4,
    unsupported = false,
    placements = 0,
    count = 0
  const text = (data, n = 320) => {
    const part = data.subarray(0, n)
    const wide = inferred
      ? !(data.length % 2) && data.length >= 4 && data[data.length - 1] === 0 && data[data.length - 2] === 0
      : version >= 11005000
    return (wide ? part.toString('utf16le') : legacyText.decode(part)).split('\0')[0]
  }
  const pattern = (id) => {
    if (!patterns.has(id)) patterns.set(id, { id, events: new Map(), length: 0, end: 0 })
    return patterns.get(id)
  }
  const arrangement = (id) => {
    if (!arrangements.has(id)) arrangements.set(id, { id, items: [], disabled: new Set() })
    return arrangements.get(id)
  }
  for (const [id, v] of events(b)) {
    ctx.guard()
    switch (id) {
      case 17:
        if (version < 3006003 && v > 0) beatsPerBar = v / 4
        break
      case 156:
        bpm = v / 1000
        break
      case 66:
        coarse = v
        break
      case 93:
        fine = v / 1000
        break
      case 194:
        ctx.project.name = label(text(v)) || ctx.project.name
        break
      case 64:
        channel = { id: v, vol: 1, pan: 0, mute: false }
        channels.set(v, channel)
        stepData.clear()
        break
      case 0:
        if (channel) channel.mute = !v
        break
      case 2:
        if (channel && version < 6000000) channel.vol = v / 100
        break
      case 3:
        if (channel && version < 6000000) channel.pan = v / 64 - 1
        break
      case 21:
        if (channel) channel.type = v
        break
      case 201:
        if (channel) channel.device = label(text(v))
        break
      case 192:
      case 203:
        if (channel) channel.name = label(text(v))
        break
      case 196:
        if (channel) channel.path = text(v, 4096)
        break
      case 219:
        if (channel && v.length >= 8) {
          const scale = version < 6000000 ? 1 : 100
          channel.pan = v.readInt32LE(0) / (64 * scale) - 1
          channel.vol = v.readUInt32LE(4) / (100 * scale)
        }
        break
      case 65:
        pat = pattern(v)
        stepData.clear()
        break
      case 72:
      case 77: {
        if (!channel || !pat || version >= 12000000) break
        const slot = v & 255
        const settings = stepData.get(slot) || {}
        settings[id === 72 ? 'volume' : 'pitch'] = v >>> 8
        stepData.set(slot, settings)
        break
      }
      case 1:
      case 91: {
        if (!channel || !pat || version >= 12000000 || (id === 1 && version >= 6000000)) break
        if (++count > 300000) throw new Error('Too many FL step events.')
        const slot = v & 255
        const { pitch = 60, volume = 100 } = stepData.get(slot) || {}
        if (pitch > 127 || !volume) break
        const start = slot / 4
        if (!pat.events.has(channel.id)) pat.events.set(channel.id, [])
        pat.events.get(channel.id).push({ start, duration: 0.25, pitch, velocity: volume / 127 })
        pat.end = Math.max(pat.end, start + 0.25)
        break
      }
      case 193:
        if (pat) pat.name = label(text(v))
        break
      case 164:
        if (pat) pat.length = v / ppq
        break
      case 26:
        if (pat) pat.looped = !!v
        break
      case 224: {
        // Modern projects can include a note-shaped header event unrelated
        // to the first pattern. A standalone piano-roll score may omit 65.
        if (!pat && format === 0 && hasPatterns && version >= 24000000) break
        pat ??= pattern(1)
        if (v.length > 300000 * 24) throw new Error('Too many source notes in FL project.')
        const width = noteWidth(v, version, ppq)
        if (!width) {
          unsupported = true
          ctx.warn('Skipped FL note data with an unknown or inconsistent record layout.')
          break
        }
        if ((width === 20) !== version < 8001000)
          ctx.warn('FL notes differ from the version hint. Used the matching note layout.')
        for (let p = 0; p < v.length; p += width) {
          if (++count > 300000) throw new Error('Too many source notes in FL project.')
          const start = v.readUInt32LE(p) / ppq,
            rack = v.readUInt16LE(p + 6)
          const duration = v.readUInt32LE(p + 8) / ppq || 0.25
          const pitch = width === 24 ? v.readUInt16LE(p + 12) : v[p + 12]
          const velocity = v[p + width - 3] / 127
          if (!velocity) continue
          if (!pat.events.has(rack)) pat.events.set(rack, [])
          pat.events.get(rack).push({ start, duration, pitch, velocity })
          pat.end = Math.max(pat.end, start + duration)
        }
        break
      }
      case 99:
        channel = null
        current = arrangement(v)
        break
      case 100:
        active = v
        break
      case 129:
        if (++placements > 40000) throw new Error('Too many playlist items.')
        current ??= arrangement(0)
        current.items.push({ start: (v & 65535) * beatsPerBar, pattern: v >>> 16, from: 0 })
        break
      case 233: {
        current ??= arrangement(0)
        channel = null
        if (v.length > 40000 * 88) throw new Error('Too many playlist items.')
        const step = playlistWidth(version, flags, v, ctx)
        if (!step) {
          unsupported = true
          ctx.warn(
            'Skipped an FL playlist with unknown item boundaries. Its arrangement and audio placements were not recovered.',
          )
          break
        }
        if ((placements += v.length / step) > 40000) throw new Error('Too many playlist items.')
        current.items.push(...playlist(v, version, step, ppq))
        break
      }
      case 238:
        if (current && v.length >= 13 && !v[12]) current.disabled.add(v.readUInt32LE(0))
        break
      case 98:
      case 236:
        channel = null
        break
    }
  }
  ctx.project.bpm = bpm || coarse + fine
  ctx.warn(
    'FL patterns are split by instrument. Plug-ins, automation, mixer routing and sample stretching are omitted.',
  )
  if (arrangements.size > 1) ctx.warn('Imported one FL arrangement, preferring the active nonempty playlist.')
  // A lane containing only automation or dangling references must not hide
  // material in another arrangement. Keep intentionally muted items muted.
  // A standalone score normally stores pattern zero. Null explicitly marks
  // audio so that an ID of zero survives all the way to the MIDI clip.
  const playable = (i) =>
    i.pattern != null
      ? patterns.get(i.pattern)?.events.size
      : channels.has(i.channel) && channels.get(i.channel).type !== 5
  let chosen = arrangements.get(active)
  if (!chosen?.items.some(playable)) chosen = [...arrangements.values()].find((a) => a.items.some(playable))
  const items = chosen?.items.filter(playable) || []
  for (const p of patterns.values()) {
    p.repeat = p.looped && p.length > 0
    p.length ||= Math.max(beatsPerBar, Math.ceil(p.end / beatsPerBar) * beatsPerBar)
  }
  if (!items.length) {
    let cursor = 0
    for (const p of [...patterns.values()].sort((a, b) => a.id - b.id)) {
      if (!p.events.size) continue
      items.push({ start: cursor, duration: p.length, pattern: p.id, from: 0 })
      cursor += p.length
    }
    if (items.length && format === 0)
      ctx.warn('No playable playlist found. Patterns were placed consecutively.')
  }
  const tracks = new Map()
  function getTrack(id, audio = false) {
    const key = id + (audio ? ':audio' : ':notes')
    if (!tracks.has(key)) {
      if (tracks.size >= 512) throw new Error('Too many FL channels.')
      const c = channels.get(id)
      const name = c?.name || c?.device || c?.path?.split(/[\\/]/).pop() || 'Channel ' + (id + 1)
      tracks.set(
        key,
        track(name, audio ? 'audio' : instrument(name), db(c?.vol ?? 1), c?.pan || 0, c?.mute || false),
      )
    }
    return tracks.get(key)
  }
  for (const i of items) {
    if (i.muted || chosen?.disabled.has(i.trackNumber)) continue
    if (i.pattern != null) {
      const p = patterns.get(i.pattern)
      if (!p) {
        ctx.warn('Some playlist items reference missing patterns.')
        continue
      }
      const duration = i.duration || p.length
      for (const [id, source] of p.events) {
        if (channels.get(id)?.type === 5) continue
        const t = getTrack(id),
          notes = []
        if (p.repeat) {
          const start = i.from % p.length
          const cycles = Math.ceil((start + duration) / p.length)
          if (cycles > 40000) throw new Error('FL pattern exceeds the loop expansion limit.')
          for (let cycle = 0; cycle < cycles; cycle++) {
            const from = cycle ? 0 : start
            const offset = cycle ? cycle * p.length - start : 0
            const length = Math.min(p.length - from, duration - offset)
            if (length > 0) sliceNotes(ctx, source, notes, from, length, offset)
          }
        } else sliceNotes(ctx, source, notes, i.from, duration)
        if (t.instrument === 'drums')
          for (const n of notes) if (n.pitch === 60) n.pitch = drumPitch(t.name, n.pitch)
        if (notes.length) ctx.emit(t, { name: p.name || 'Pattern ' + p.id, start: i.start, duration, notes })
      }
    } else {
      const c = channels.get(i.channel)
      if (!c || c.type === 5) continue
      const t = getTrack(i.channel, true)
      ctx.emit(t, {
        name: t.name,
        start: i.start,
        duration: i.duration,
        notes: [],
        audioPath: c.path || 'Missing sample',
        offset: (i.from * 60) / ctx.project.bpm,
      })
    }
  }
  if (unsupported && ![...tracks.values()].some((t) => t.clips.length))
    throw new Error(
      'Unsupported FL data layout. No usable clips recovered. Export MIDI and stems from the source project.',
    )
  if (!tracks.size && !count) for (const [id, c] of channels) if (c.type !== 5) getTrack(id)
  if (!tracks.size && format === 16 && patterns.size) getTrack(0)
  ctx.project.tracks = [...tracks.values()]
  return ctx.finish()
}
