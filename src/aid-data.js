import { inspectNotes, spelledPitch } from './note-aid.js'
import { chordIdeas } from './progression-aid.js'
import { chord, spell, scales } from './music.js'

// Coordinates crossing the control boundary are one-based. MIDI pitches stay 0..127.
export function aidData(s, ti = s.t, ci = s.c) {
  const p = s.p
  const ni = ti === s.t && ci === s.c ? s.n : -1
  const r = inspectNotes(p, ti, ci, ni)
  const clip = p.tracks[ti]?.clips[ci]
  const point = (i) => {
    const n = clip?.notes[i]
    return n
      ? {
          note: i + 1,
          pitch: n.pitch,
          name: spelledPitch(p, n.pitch),
          clipBeat: n.start,
          songBeat: clip.start + n.start,
        }
      : null
  }
  const degrees = (s.progression || []).filter(
    (i) => Number.isInteger(i) && i >= 0 && i < scales[p.scale].length,
  )
  const next = chordIdeas(p, degrees, s.seventh, s.voiceLead).map(
    ({ degree, label, roman, pitches, reason }) => ({
      degree: degree + 1,
      label,
      roman,
      tones: pitches.map((n) => spell(p, n)),
      pitches,
      reason,
    }),
  )
  const n = r.selected
  return {
    key: r.key,
    scaleNotes: r.scaleNotes.map((n) => n.name),
    track: p.tracks[ti] ? ti + 1 : null,
    clip: clip ? ci + 1 : null,
    ...(r.available
      ? { total: r.total, outside: r.outside, firstOutside: point(r.firstOutside) }
      : { unavailable: r.reason }),
    selected: n
      ? {
          ...point(n.index),
          name: n.name,
          degree: n.degree,
          inScale: n.inScale,
          prior: n.prior,
          detectedChord: n.chord,
          nearby: n.neighbors,
          harmonies: n.harmonies,
          compatibleChords: n.chords.map((c) => c.label),
        }
      : null,
    progression: degrees.map((i) => chord(p, i, s.seventh).label),
    nextChords: next,
    pitchSnap: !!s.snap,
    guideOpen: !!r.available && !!s.showAids && ['Clip', 'Stacked'].includes(s.tab),
  }
}

// Narrow matches allow more open-ended questions to reach the configured model.
export function aidIntent(text) {
  const q = text.toLowerCase().trim()
  if (
    /\b(next chord|chord (?:comes |should (?:i |we )?(?:play |try |use )?|goes )?next|follow (?:this|my|the) (?:chord|progression)|what chord .*after this)\b/.test(
      q,
    )
  )
    return 'next'
  if (
    /\b(outside (?:the |my |this |our )?(?:key|scale)|out of (?:the |my |this )?(?:key|scale)|chromatic notes?|in key|fit (?:the |this )?(?:key|scale))\b/.test(
      q,
    )
  )
    return 'fit'
  if (
    /\b(selected note|scale degree|interval from|harmoni[sz]e (?:this|my|the) note|music theory aids?|theory properties)\b/.test(
      q,
    )
  )
    return 'note'
}
export function describeIdea(item) {
  return item.label + ' (' + item.roman + ') uses ' + item.tones.join(', ') + '. ' + item.reason
}
export function aidAnswer(info, kind) {
  if (!kind) return
  if (kind === 'next') return info.nextChords.map(describeIdea).join('\n')
  if (info.unavailable)
    return info.unavailable + ' The scale of ' + info.key + ' contains ' + info.scaleNotes.join(', ') + '.'
  const n = info.selected
  const count = info.outside === 1 ? '1 note falls' : info.outside + ' notes fall'
  const fit = !info.total
    ? 'This clip has no sounding pitched notes.'
    : info.outside
      ? count + ' outside ' + info.key + ' in this clip.'
      : 'Every note in this clip fits ' + info.key + '.'
  if (!n) {
    const f = info.firstOutside
    return (
      fit +
      (f
        ? ' The first is ' +
          f.name +
          ' at bar ' +
          (1 + Math.floor(f.songBeat / 4)) +
          ', beat ' +
          (1 + +(f.songBeat % 4).toFixed(3)) +
          '. Use Next outside in Theory aids to compare alternatives.'
        : '') +
      (kind === 'note' ? ' Select a piano roll note to see its degree and interval.' : '')
    )
  }
  return (
    (kind === 'fit' ? fit + ' ' : '') +
    (n.inScale
      ? n.name + ' is degree ' + n.degree + ' of ' + info.key + '.'
      : n.name + ' is outside ' + info.key + '.') +
    (n.prior
      ? ' From ' +
        n.prior.name +
        ', that’s ' +
        (Math.abs(n.prior.semitones) === 1
          ? 'a half step ' + (n.prior.semitones > 0 ? 'up' : 'down')
          : (/^[aeiou]/i.test(n.prior.interval) ? 'an ' : 'a ') + n.prior.interval.toLowerCase()) +
        '.'
      : '') +
    (n.inScale && n.harmonies.length
      ? ' Try ' +
        n.harmonies[0].name +
        ' with it for ' +
        (/^[aeiou]/i.test(n.harmonies[0].interval) ? 'an ' : 'a ') +
        n.harmonies[0].interval.toLowerCase() +
        '.'
      : !n.inScale && n.nearby.length
        ? ' Compare it with ' + n.nearby.map((v) => v.name).join(' or ') + '. You can also keep it for color.'
        : '')
  )
}
