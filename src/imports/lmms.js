import {
  db,
  drumPitch,
  instrument,
  isTrue,
  label,
  number,
  parseXml,
  session,
  sliceNotes,
  track,
} from './common.js'

// LMMS has 192 ticks in a four-quarter bar, independent of the song BPM.
const beats = (ticks) => number(ticks) / 48
const legacyMidi = new Set(['zynaddsubfx', 'vestige', 'lv2instrument', 'carlapatchbay', 'carlarack'])
const clipTypes = new Map([
  ['pattern', 'midi'],
  ['midiclip', 'midi'],
  ['bbtco', 'pattern'],
  ['patternclip', 'pattern'],
  ['sampletco', 'audio'],
  ['sampleclip', 'audio'],
])

export function lmms(buffer, name) {
  const ctx = session(name)
  const rows = [],
    bank = [],
    openTracks = []
  let legacy = true,
    c,
    bar = 4,
    transpose = 0,
    count = 0,
    rawNotes = 0,
    song = false
  parseXml(
    buffer,
    (tag, a, stack) => {
      const parent = stack.at(-1)
      if (stack.length === 0) {
        if (tag !== 'lmms-project') throw new Error('Expected LMMS project XML.')
        legacy = number(a.version, 1) < 20
      }
      if (tag === 'song' && parent === 'lmms-project') song = true
      if (tag === 'head' && parent === 'lmms-project') {
        ctx.project.bpm = number(a.bpm, 120)
        bar = (number(a.timesig_numerator, 4) * 4) / number(a.timesig_denominator, 4)
        if (!(bar >= 0.25 && bar <= 128)) bar = 4
        transpose = number(a.masterpitch)
      }
      if (tag === 'bpm' && parent === 'head') ctx.project.bpm = number(a.value, 120)
      if (tag === 'masterpitch' && parent === 'head') transpose = number(a.value, transpose)
      if (tag === 'track' && parent === 'trackcontainer') {
        if (rows.length + bank.length >= 2048) throw new Error('Too many LMMS tracks.')
        const row = {
          name: label(a.name),
          type: number(a.type),
          mute: isTrue(a.muted),
          solo: isTrue(a.solo),
          clips: [],
          vol: 100,
          pan: 0,
          base: legacy ? 57 : 69,
          master: true,
          depth: stack.length,
        }
        const nested = openTracks.length > 0 || stack.includes('patterntrack') || stack.includes('bbtrack')
        const container = nested ? bank : rows
        container.push(row)
        openTracks.push(row)
      }
      const r = openTracks.at(-1)
      if (!r || r.type > 2) return
      if (parent === 'track' && (tag === 'instrumenttrack' || tag === 'sampletrack')) {
        r.pan = number(a.pan)
        r.vol = number(a.vol, 100)
        r.base = number(a.basenote, r.base)
        r.master = a.usemasterpitch == null || isTrue(a.usemasterpitch)
      }
      if (parent === 'track' && tag === 'muted') r.mute = isTrue(a.value)
      if (parent === 'track' && tag === 'solo') r.solo = isTrue(a.value)
      if (tag === 'instrument' && parent === 'instrumenttrack') r.device = a.name
      if (parent === 'instrumenttrack' || parent === 'sampletrack') {
        if (tag === 'basenote') r.base = number(a.value, r.base)
        if (tag === 'usemasterpitch') r.master = isTrue(a.value)
        if (tag === 'vol') r.vol = number(a.value, 100)
        if (tag === 'pan') r.pan = number(a.value)
      }
      if (clipTypes.has(tag) && parent === 'track') {
        if (++count > 40000) throw new Error('Too many LMMS clips.')
        c = {
          tag,
          type: clipTypes.get(tag),
          name: label(a.name),
          start: beats(a.pos),
          duration: beats(a.len),
          off: beats(a.off),
          muted: isTrue(a.muted),
          // LMMS bundles write local:resources/name.wav. Only strip the
          // bundle prefix, leaving path validation to the shared resolver.
          path: a.src?.slice(0, 2048).replace(/^local:/, ''),
          notes: [],
          end: 0,
          steps: number(a.steps) / 4,
        }
        if (isTrue(a.reversed)) ctx.warn('Reversed samples will play forward.')
        r.clips.push(c)
      }
      if (c?.type === 'midi' && tag === 'note' && parent === c.tag) {
        if (++rawNotes > 300000) throw new Error('Too many LMMS notes.')
        const start = beats(a.pos),
          raw = beats(a.len)
        if (raw === 0 && a.type !== '1') return
        const duration = raw < 0 || a.type === '1' ? 0.25 : raw
        c.notes.push({ pitch: number(a.key, 57), start, duration, velocity: number(a.vol, 100) / 200 })
        c.end = Math.max(c.end, start + duration)
      }
    },
    (tag, stack) => {
      if (tag === c?.tag) {
        if (c.duration <= 0) c.duration = Math.max(1, Math.ceil(Math.max(c.steps, c.end) / bar)) * bar
        c = null
      }
      if (tag === 'track' && stack.length === openTracks.at(-1)?.depth) openTracks.pop()
    },
  )

  function prepare(r) {
    const voice = r.type === 2 ? 'audio' : instrument(r.name)
    const lower = legacy && legacyMidi.has(r.device)
    const delta = (legacy ? 57 : 69) - r.base + (legacy && !lower ? 12 : 0) + (r.master ? transpose : 0)
    for (const c of r.clips)
      for (const n of c.notes) {
        n.pitch = Math.round(n.pitch + delta)
        if (voice === 'drums') n.pitch = drumPitch(r.name, n.pitch)
      }
    return track(r.name, voice, db(r.vol / 100), r.pan / 100, r.mute, r.solo)
  }

  function placeAudio(t, c, start, from, length) {
    ctx.guard()
    const silence = Math.max(0, c.off - from)
    if (length <= silence) return
    ctx.emit(t, {
      name: c.name,
      start: start + silence,
      duration: length - silence,
      notes: [],
      audioPath: c.path || 'Missing sample',
      offset: (Math.max(0, from - c.off) * 60) / (ctx.project.bpm > 0 ? ctx.project.bpm : 120),
    })
  }

  for (const r of rows) {
    if (r.type !== 0 && r.type !== 2) continue
    const t = prepare(r)
    for (const c of r.clips) {
      if (c.muted) continue
      const start = Math.max(0, c.start),
        duration = c.duration
      if (c.type === 'midi') {
        const notes = []
        sliceNotes(ctx, c.notes, notes, -c.off, duration)
        if (notes.length) ctx.emit(t, { name: c.name, start, duration, notes })
      } else if (c.type === 'audio') placeAudio(t, c, start, 0, duration)
    }
    ctx.project.tracks.push(t)
  }

  // Pattern tracks are placements. Their actual material lives in a shared
  // song-wide bank, one entry per instrument and pattern ordinal.
  const places = rows.filter((r) => r.type === 1)
  const sounds = []
  const patterns = places.map(() => ({ period: bar, active: [] }))
  for (const r of bank) {
    if (r.type !== 0 && r.type !== 2) continue
    const t = prepare(r)
    sounds.push(t)
    for (let i = 0; i < Math.min(places.length, r.clips.length); i++) {
      const part = r.clips[i]
      const pattern = patterns[i]
      // LMMS PatternStore uses the longest instrument clip rounded up to
      // a full bar. A sample lane follows that clock and cannot extend it.
      if (part.type === 'midi')
        pattern.period = Math.max(pattern.period, Math.ceil(part.duration / bar) * bar)
      if (!part.muted && (part.notes.length || (part.type === 'audio' && part.path)))
        pattern.active.push({ t, part })
    }
  }
  for (const [i, placement] of places.entries()) {
    if (placement.mute) continue
    const { period, active } = patterns[i]
    if (!active.length) continue
    for (const p of placement.clips) {
      if (p.muted) continue
      for (const { t, part } of active) {
        const notes = []
        let offset = p.off % period
        if (offset > 0) offset -= period
        while (offset < p.duration) {
          const from = Math.max(0, -offset)
          const length = Math.min(period, part.duration, p.duration - offset) - from
          if (length > 0) {
            if (part.type === 'audio') placeAudio(t, part, p.start + Math.max(0, offset), from, length)
            else sliceNotes(ctx, part.notes, notes, from - part.off, length, Math.max(0, offset))
          } else ctx.guard()
          offset += period
        }
        if (notes.length)
          ctx.emit(t, { name: p.name || placement.name, start: p.start, duration: p.duration, notes })
      }
    }
  }
  const template = !places.some((p) => p.clips.length)
  for (const t of sounds) if (t.clips.length || template) ctx.project.tracks.push(t)
  ctx.warn(
    'LMMS instruments and one-shots use substitute sounds. Automation, effects and embedded samples are omitted.',
  )
  return ctx.finish(song && !rows.length)
}
