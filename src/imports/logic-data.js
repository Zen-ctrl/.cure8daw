// Best-effort, read-only Logic Pro ProjectData import. Binary layout references
// https://fileformats.org/audio/music-project/logicx/events/
// https://github.com/jonkubis/LogicProFormatWriter/blob/9935ca88a3fad4c4232eb9dd755149e9cc9b9b65/PROJECTDATA_FORMAT.md
// In particular, section 41 describes the child sequence and region ordinal
// links. Event order, names and neighboring records are not reliable links.
import { instrument, label, session, sliceNotes, track } from './common.js'

const ticks = 960,
  regionZero = 34560,
  eventZero = 38400
const endMarker = Buffer.from('f1000000ffffff3f0000000000000000', 'hex')
const previousEnd = Buffer.from('00000000ffffff3f0000000000000000', 'hex')
const signature = Buffer.from('2347c0ab', 'hex')
// Empty imports have no decoded music to corroborate the layout. Require the
// known modern root, meter, tempo, arrangement and empty housekeeping streams.
const modern = Buffer.from('03000400000001000800', 'hex')
const housekeeping = new Set([
  'gnoS',
  'qeSM',
  'karT',
  'qSvE',
  'tSnI',
  'tSxT',
  'lytS',
  'ryaL',
  'tScS',
  'ediV',
  'nCuA',
  'OCuA',
  'UCuA',
  'OgnS',
  'MroC',
  'rpyH',
  'ivnE',
  'MneG',
  'qSxT',
])
const countLimit = 300000
const trim = (b, offset) => {
  if (offset + 2 > b.length) return ''
  const n = b.readUInt16LE(offset)
  if (n > 1024 || offset + 2 + n > b.length) return ''
  const bytes = b.subarray(offset + 2, offset + 2 + n)
  const value = bytes.toString('utf8')
  return label(value.includes('\ufffd') ? bytes.toString('latin1') : value)
}

// No embedded absolute paths, drive names, ADS or directory components.
// Leave file resolution and permission checks to the package reader.
function soundFile(b) {
  if (b.length < 12) return
  const n = b.readUInt16LE(8)
  if (!n || n > 255 || 10 + 2 * n > b.length) return
  const file = b.toString('utf16le', 10, 10 + 2 * n)
  if (
    /[\\/:<>|*?"\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(file) ||
    /^(?:con|aux|prn|nul|com\d|lpt\d)\./i.test(file) ||
    !/\.(wav|aiff?|aifc|flac|caf|mp3|m4a|aac|ogg)$/i.test(file)
  )
    return
  // File descriptors follow a variable-width field. Search only inside this
  // reference record and validate both the sample rate and frame count.
  for (const tag of ['EVAW', 'FFIA', 'ffac', ' A4M']) {
    const at = b.indexOf(tag, 10 + 2 * n, 'latin1')
    if (at < 0 || at + 24 > b.length) continue
    const rate = b.readUInt32LE(at + 20),
      frames = b.readUInt32LE(at + 12)
    if (rate >= 8000 && rate <= 384000 && frames) return { file, rate, frames }
  }
}

function sequence(b) {
  if (b.length < 18) return
  const n = b.readUInt16LE(16),
    durationAt = 78 + n + (n % 2)
  if (n > 1024 || durationAt + 4 > b.length) return
  return { name: trim(b, 16), duration: b.readUInt32LE(durationAt) / ticks }
}

export function logicData(buffer, filename = 'Logic project') {
  if (!(buffer instanceof Uint8Array) || buffer.length < 60 || buffer.length > 128 * 1024 * 1024) return null
  const b = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer.buffer, buffer.byteOffset, buffer.length)
  if (
    !b.subarray(0, 4).equals(signature) ||
    b.readUInt32LE(16) !== b.length - 24 ||
    b.readUInt32LE(20) !== 0 ||
    b.toString('latin1', 24, 28) !== 'gnoS'
  )
    return null
  const title = String(filename)
    .split(/[\\/]/)
    .pop()
    .replace(/\.logicx$/i, '')
  const ctx = session(title)
  const seq = new Map(),
    events = new Map(),
    names = new Map(),
    files = new Map(),
    regions = new Map()
  const placements = []
  const automation = new Set(),
    emptyIds = new Set()
  let emptyOK = [0x09cd, 0x09ce, 0x09cf].includes(b.readUInt16LE(4)) && b.subarray(6, 16).equals(modern)
  let meter = false,
    initialTempo = false
  let records = 0,
    noteCount = 0,
    tempo,
    tempoAt = Infinity,
    partial = false
  function readEvents(body, id) {
    // 16-byte words. Stop at unfamiliar records (especially variable-length
    // SysEx) instead of mistaking arbitrary data for note or placement events.
    const notes = []
    let nested = false
    for (let p = 0; p < body.length;) {
      ctx.guard()
      // Extra words (extended velocities, controller parameters, audio
      // metadata) have a tagged high byte where a normal event stores the
      // high byte of its tick. None is a separate musical event.
      if (body[p + 7] >= 128) {
        p += 16
        continue
      }
      const status = body[p],
        kind = status & 0xf0
      if (status === 0x20 || status === 0x24) {
        if (p + 80 > body.length || body[p + 23] !== 0x89 || body[p + 55] !== 0x8a) {
          partial = true
          break
        }
        // Cluster 1 is the arrangement. Skip alternate takes, trash,
        // automation and nested folder streams. They have their own clocks.
        nested = true
        if (id === 4 && !(body.readUInt32LE(p + 12) & 16)) {
          if (placements.length >= 40000) throw Error('Logic project exceeds 40,000 placements.')
          placements.push({
            audio: status === 0x24,
            start: (body.readUInt32LE(p + 4) - regionZero) / ticks,
            lane: body.readUInt16LE(p + 20),
            slot: body.readUInt32LE(p + 16),
            child: body.readUInt32LE(p + 32),
            ordinal: body.readUInt32LE(p + 40),
            file: body.readUInt32LE(p + 44),
          })
        }
        p += 80
      } else if (kind === 0x90) {
        if (p + 32 > body.length || body[p + 23] !== 0x89) {
          partial = true
          break
        }
        const pitch = body[p + 12],
          v = body[p + 11],
          dur = body.readUInt32LE(p + 28)
        if (pitch <= 127 && v > 0 && v <= 127 && dur > 0 && dur <= ticks * 262144) {
          if (++noteCount > countLimit) throw Error('Logic project exceeds 300,000 notes.')
          notes.push({
            pitch,
            velocity: v / 127,
            duration: dur / ticks,
            start: (body.readUInt32LE(p + 4) - eventZero) / ticks,
          })
        } else partial = true
        p += 32
      } else if ((status >= 0x50 && status <= 0x57) || (status >= 0x80 && status <= 0xef)) p += 16
      else {
        partial = true
        break
      }
    }
    if (!nested && (!body.length || notes.length)) events.set(id, notes)
  }
  // Walk record lengths from the root. Do not scan for tags in opaque AU
  // state, undo histories, media payloads or other untrusted embedded bytes.
  for (let pos = 24; pos < b.length;) {
    if (++records > 300000) throw Error('Too many Logic records.')
    if (pos + 36 > b.length) return null
    const tag = b.toString('latin1', pos, pos + 4),
      role = b.readUInt16LE(pos + 6)
    const key = b.readUInt32LE(pos + 8),
      id = key >>> 16,
      ordinal = b.readUInt16LE(pos + 14)
    const end = pos + 36 + b.readUInt32LE(pos + 28)
    if (end > b.length || b.readUInt32LE(pos + 32) !== 0) return null
    const body = b.subarray(pos + 36, end)
    if (emptyOK) {
      if (!housekeeping.has(tag) || b.readUInt16LE(pos + 26) !== 2) emptyOK = false
      if (
        tag === 'gnoS' &&
        (pos !== 24 ||
          key !== 0xffffffff ||
          role !== 65535 ||
          body.length < 512 ||
          b.readUInt16LE(pos + 4) !== 6)
      )
        emptyOK = false
      if (tag === 'qSvE' && (![1, 3, 14, 22, 23, 25].includes(role) || (key & 0x3ffff) !== 0)) emptyOK = false
      if (tag === 'qSvE' && [14, 25].includes(role) && !body.equals(endMarker)) emptyOK = false
      if (tag === 'qeSM' && role === 23 && seq.has(id)) emptyOK = false
    }
    pos = end
    if ((key & 0xffff) !== 0) continue
    if (tag === 'ivnE' && role === 20) names.set(id, trim(body, 158))
    if (tag === 'lFuA') files.set(id, soundFile(body))
    if (tag === 'gRuA' && body.length >= 76)
      regions.set(id * 65536 + ordinal, {
        name: trim(body, 74),
        offset: body.readUInt32LE(6),
        frames: body.readUInt32LE(22),
      })
    if (tag === 'qeSM' && role === 23) seq.set(id, sequence(body))
    if (tag !== 'qSvE' || ![1, 3, 23].includes(role)) continue
    const tail = body.subarray(-16)
    if (body.length < 16 || body.length % 16 || (!tail.equals(endMarker) && !tail.equals(previousEnd))) {
      partial = true
      continue
    }
    const cells = body.subarray(0, -16)
    if (emptyOK && role === 23) {
      if (emptyIds.has(id)) emptyOK = false
      emptyIds.add(id)
      if (cells.length) {
        if (id !== 8 || cells.length % 80 || cells.length > 512 * 80) emptyOK = false
        if (emptyOK)
          for (let k = 0; k < cells.length; k += 80) {
            if (cells.readUInt32LE(k) !== 32 || cells[k + 23] !== 0x89 || cells[k + 55] !== 0x8a)
              emptyOK = false
            automation.add(cells.readUInt32LE(k + 32))
          }
      }
    }
    if (role === 1 && id === 0 && cells.length >= 80 && cells[0] === 48 && cells[12] > 0 && cells[11] < 8)
      meter = true
    if (role === 3 && emptyOK && (id !== 0 || !cells.length || cells.length % 32)) emptyOK = false
    if (role === 23) readEvents(cells, id)
    if (role === 1 && cells.length >= 80 && (cells[11] !== 2 || cells[12] !== 4 || cells.length > 80))
      ctx.warn('Logic meter changes and non-4/4 signatures use the editor’s 4/4 grid.')
    if (role === 3)
      for (let p = 0; p + 32 <= cells.length; p += 32) {
        if (cells[p] !== 96) {
          emptyOK = false
          continue
        }
        const bpm = cells.readUInt32LE(p + 16) / 10000,
          at = cells.readUInt32LE(p + 4)
        if (bpm < 20 || bpm > 999) {
          emptyOK = false
          continue
        }
        if (id === 0 && at === eventZero) initialTempo = true
        if (tempo && bpm !== tempo) ctx.warn('Logic tempo changes were reduced to the initial tempo.')
        if (at < tempoAt) {
          tempo = bpm
          tempoAt = at
        }
      }
  }
  if (tempo) ctx.project.bpm = tempo
  else ctx.warn('No readable Logic tempo event. Check the project BPM.')
  const lanes = new Map()
  for (const item of placements) {
    const { start, lane, slot, audio, child, ordinal, file } = item
    if (!lane || start < 0 || start > 262144) {
      partial = true
      continue
    }
    const notes = []
    let clip
    if (audio) {
      const ref = files.get(file),
        region = ordinal <= 65535 && file <= 65535 && regions.get(file * 65536 + ordinal)
      if (!ref || !region?.frames || region.offset + region.frames > ref.frames) {
        partial = true
        continue
      }
      clip = {
        name: region.name || ref.file,
        start,
        duration: ((region.frames / ref.rate) * ctx.project.bpm) / 60,
        offset: region.offset / ref.rate,
        notes,
        audioPath: ref.file,
      }
    } else {
      const source = events.get(child),
        meta = seq.get(child)
      if (
        !source ||
        !meta ||
        meta.name.startsWith('*Automation') ||
        !(meta.duration > 0 && meta.duration <= 262144)
      ) {
        partial = true
        continue
      }
      sliceNotes(ctx, source, notes, 0, meta.duration)
      clip = { name: meta.name, start, duration: meta.duration, notes }
    }
    if (!lanes.has(lane)) {
      const name = names.get(slot) || clip.name || 'Track ' + lane
      lanes.set(lane, track(name, audio ? 'audio' : instrument(name)))
    }
    ctx.emit(lanes.get(lane), clip)
  }
  ctx.project.tracks = [...lanes.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, t]) => t)
    .filter((t) => t.clips.length)
  if (!ctx.project.tracks.length) {
    if (
      !emptyOK ||
      !initialTempo ||
      !meter ||
      partial ||
      noteCount ||
      placements.length ||
      !seq.get(4) ||
      !emptyIds.has(4) ||
      seq.get(0)?.name !== 'TRASH' ||
      seq.get(8)?.name !== 'Track Automation Root Folder' ||
      seq.get(12)?.name !== 'Track Alternatives' ||
      seq.get(16)?.name !== 'Global Harmonies' ||
      seq.size !== emptyIds.size
    )
      return null
    for (const [id, meta] of seq)
      if (!meta || !emptyIds.has(id) || (id > 16 && (!automation.has(id) || meta.name !== '*Automation')))
        return null
    for (const id of automation) if (seq.get(id)?.name !== '*Automation') return null
    ctx.project._logicEmpty = true
    ctx.warn('The Logic arrangement is empty. Only project settings were recovered.')
    return ctx.project
  }
  if (partial) ctx.warn('Some Logic events or region references could not be decoded.')
  ctx.warn(
    'Logic import keeps supported arrangement regions. Check instruments, mixing and timing. Automation, take folders, Flex and Audio Units are omitted.',
  )
  return ctx.finish()
}
