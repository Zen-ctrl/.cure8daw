/** Shared normalized units: quarter notes, MIDI pitch, linear velocity, dB. */
import { SaxesParser } from 'saxes'

export const clamp = (n, low, high) => Math.max(low, Math.min(high, n))
export const number = (s, fallback = 0) => (s != null && s !== '' && Number.isFinite(+s) ? +s : fallback)
export const label = (s) =>
  String(s || '')
    .slice(0, 160)
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .trim()
export const db = (x) => clamp(20 * Math.log10(Math.max(0.001, x)), -60, 12)
export const isTrue = (v) => v === '1' || v === 'true'

export function instrument(name) {
  if (
    /drum|perc|kick|snare|clap|hat\b|cymb|rimshot|tom\b|toms|bongo|kit\b|shaker|tambourine|crash/i.test(name)
  )
    return 'drums'
  if (/bass|sub\b|808/i.test(name)) return 'bass'
  if (/pad|choir|string|swell|ambient|organ|ensemble|violin/i.test(name)) return 'pad'
  if (/lead|saw|brass|trumpet|sax|flute|synth/i.test(name)) return 'lead'
  if (/pluck|arp|guitar|harp|bell|mallet/i.test(name)) return 'pluck'
  return 'piano'
}

export function drumPitch(name, fallback) {
  if (/kick|bass.?drum/i.test(name)) return 36
  if (/snare|rimshot/i.test(name)) return 38
  if (/clap/i.test(name)) return 39
  if (/hat.*open|open.*hat/i.test(name)) return 46
  if (/hat|shaker/i.test(name)) return 42
  if (/cymb|crash/i.test(name)) return 49
  if (/tom\b|toms/i.test(name)) return 45
  return fallback
}

export function track(name, voice = instrument(name), volume = -6, pan = 0, mute = false, solo = false) {
  return { name: label(name) || 'Track', instrument: voice, volume, pan, mute, solo, clips: [] }
}

// Limit generated work separately from input bytes. A single tiny pattern can
// otherwise expand into millions of notes when repeated across a long song.
export function session(name) {
  const project = { name: label(name), bpm: 120, tracks: [], warnings: [] }
  let steps = 0,
    clips = 0,
    notes = 0
  return {
    project,
    warn(message) {
      if (!project.warnings.includes(message)) project.warnings.push(message)
    },
    guard(count = 1) {
      if ((steps += count) > 3_000_000) throw new Error('Import exceeds the pattern expansion limit.')
    },
    emit(t, c) {
      if (
        !Number.isFinite(c.start + c.duration) ||
        c.start < 0 ||
        c.duration <= 0 ||
        c.start + c.duration > 262144
      ) {
        this.warn('Some clips had unsupported positions or lengths and were skipped.')
        return
      }
      if (++clips > 40000 || (notes += c.notes.length) > 300000)
        throw new Error('Project exceeds the import limit of 40,000 clips or 300,000 notes.')
      c.name = label(c.name) || t.name
      c.notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch)
      t.clips.push(c)
    },
    finish(allowEmpty = false) {
      if (!project.tracks.length && !allowEmpty)
        throw new Error('No supported audio or instrument tracks were found.')
      if (project.tracks.length > 512) throw new Error('Project exceeds the import limit of 512 tracks.')
      if (!(project.bpm >= 20 && project.bpm <= 999)) {
        project.bpm = 120
        this.warn('Tempo out of range. Using 120 BPM.')
      }
      for (const t of project.tracks) {
        t.name = label(t.name) || 'Track'
        t.volume = clamp(number(t.volume, -6), -60, 12)
        t.pan = clamp(number(t.pan), -1, 1)
        t.clips.sort((a, b) => a.start - b.start)
      }
      if (!clips) this.warn('The project contains no supported clips.')
      return project
    },
  }
}

/** Move an interval of a source sequence into a destination clip. */
export function sliceNotes(ctx, source, target, from, length, offset = 0) {
  ctx.guard(source.length + 1)
  for (const n of source) {
    const left = Math.max(n.start, from)
    const right = Math.min(n.start + n.duration, from + length)
    if (right - left <= 1e-7 || !(n.velocity > 0) || !(n.pitch >= 0 && n.pitch < 128)) continue
    if (target.length >= 300000) throw new Error('Too many notes in one clip.')
    target.push({
      pitch: Math.round(n.pitch),
      start: offset + (left - from),
      duration: right - left,
      velocity: clamp(n.velocity, 0, 1),
    })
  }
}

// Do not build a DOM. Live device chains include large encoded plugin blobs.
// We ignore all text, including plugin state, executable code and annotations.
export function parseXml(buffer, open, close) {
  const parser = new SaxesParser()
  const stack = []
  let count = 0
  parser.on('doctype', (value) => {
    if (value.trim() !== 'lmms-project') throw new Error('External XML declarations are unsupported.')
  })
  parser.on('opentag', (tag) => {
    if (stack.length > 192 || ++count > 3500000) throw new Error('Project XML is too complex.')
    open(tag.name, tag.attributes, stack)
    stack.push(tag.name)
  })
  parser.on('closetag', (tag) => {
    stack.pop()
    close(tag.name, stack)
  })
  const decoder = new TextDecoder('utf-8', { fatal: true })
  for (let i = 0; i < buffer.length; i += 65536)
    parser.write(decoder.decode(buffer.subarray(i, i + 65536), { stream: true }))
  parser.write(decoder.decode()).close()
}
