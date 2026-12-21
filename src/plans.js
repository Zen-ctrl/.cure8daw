import {
  spell,
  step,
  note,
  setTempo,
  pattern,
  track,
  clamp,
  instruments,
  quant,
  chord,
  keys,
  scales,
} from './music.js'
import { rewriteNotes } from './revisions.js'
import { remapSidechains } from './dynamics.js'
const styles = {
  chords: 'piano',
  pad: 'pad',
  drums: 'drums',
  arpeggio: 'pluck',
  melody: 'lead',
  bass: 'bass',
}
export const harmonies = (p) => scales[p.scale].map((_, i) => chord(p, i).label)
export function theoryAnswer(prompt, p) {
  const s = prompt.trim().toLowerCase()
  if (!/(chord|scale|notes in|triad|progression)/.test(s) || !/(what|which|name|list|suggest|show)/.test(s))
    return
  const match = s.match(
    /\b([a-g])([#♯b♭]?)\s*(harmonic minor|harmonic major|melodic minor|major|minor|dorian|phrygian|lydian|mixolydian|locrian)\b/i,
  )
  let scale = p.scale,
    root = p.root
  if (match) {
    root =
      ({ c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[match[1]] +
        (match[2] ? (['b', '♭'].includes(match[2]) ? -1 : 1) : 0) +
        12) %
      12
    scale = Object.keys(scales).find((x) => x.toLowerCase() === match[3])
  }
  const key = { root, scale },
    a = harmonies(key),
    steps = scales[scale].map((x) => spell(key, root + x))
  return (
    spell(key, root) +
    ' ' +
    scale.toLowerCase() +
    ' contains ' +
    steps.join(', ') +
    '. Its stacked thirds give ' +
    a.join(', ') +
    '. Try one bar each of ' +
    [0, 5, 2, 6].map((i) => a[i % a.length]).join(' → ') +
    '.'
  )
}
export function exact(text, p) {
  const s = text.toLowerCase(),
    num = s.match(/([+-]?\d+(?:\.\d+)?)\s*(db|semitone|bpm|%|bars?)/i)
  const name = p.tracks
    .map((t, i) => [t.name.toLowerCase(), i + 1])
    .sort((a, b) => b[0].length - a[0].length)
    .find(([v]) => s.includes(v))
  const track =
    Number(s.match(/\btrack\s*(\d+)/)?.[1]) ||
    name?.[1] ||
    p.tracks.findIndex((t) => s.includes(t.instrument)) + 1
  const value = num ? Number(num[1]) : 0,
    negative = /down|lower|quieter|reduce|cut|back|decrease/.test(s)
  const signed = negative ? -Math.abs(value) : value
  if (num?.[2] === 'db') return { action: /\bto\b/.test(s) ? 'setVolume' : 'volume', value: signed, track }
  if (num?.[2] === 'bpm') return { action: 'tempo', value }
  if (num?.[2].startsWith('semitone')) return { action: 'transpose', value: signed, track }
  if (num?.[2] === '%' && s.includes('reverb')) return { action: 'reverb', value, track }
  if (/^(sort|organize)\b.*tracks?/.test(s)) return { action: 'sort' }
  if (/^(duplicate|quantize|reverse|humanize|mute|solo)\b/.test(s)) return { action: s.split(' ')[0], track }
  return null
}
import { unlinkFades } from './fades.js'
export function plan(p, index, ci, at, raw) {
  const x = Number(raw.track),
    i = x ? Math.round(x) - 1 : index,
    t = p.tracks[i],
    c = t?.clips[i === index ? ci : 0],
    action = raw.action
  const value = clamp(raw.value, -1000, 1000, 0),
    count = Math.round(clamp(raw.bars, 1, 16, 4)),
    start = Math.floor(at / 4) * 4
  if (Object.hasOwn(styles, action)) {
    const kind = styles[action],
      name = action === 'melody' ? 'Countermelody' : instruments[kind],
      n = track(name, kind, p.tracks.length)
    n.clips = [pattern(p, kind, start, count, (p.tracks.length + 1) % 4)]
    if (kind === 'lead' && raw.degrees?.length === 8) {
      const degrees = raw.degrees.map((x) => Math.round(clamp(x, 0, 13))),
        notes = []
      const offsets =
        raw.rhythm === 'syncopated'
          ? [0, 0.75, 1.25, 1.75, 2, 2.75, 3.25, 3.75]
          : raw.rhythm === 'sparse'
            ? [0, 1, 2.5, 3.5]
            : [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]
      for (let bar = 0; bar < count; bar++)
        offsets.forEach((time, j) => {
          const delta = bar % 4 === 1 ? -2 : bar % 4 === 2 ? 2 : 0
          const x =
            bar === count - 1 && j === offsets.length - 1
              ? 0
              : degrees[(j + bar * (8 - offsets.length)) % 8] + delta
          const len = ((offsets[j + 1] ?? 4) - time) * (raw.rhythm === 'flowing' ? 0.98 : 0.78)
          notes.push(note(step(p, x, 4), bar * 4 + time, len, j % 2 ? 0.58 : 0.74))
        })
      n.clips[0].notes = notes
      n.clips[0].name = 'Motif'
    }
    return {
      label: `Add ${count} bars of ${name.toLowerCase()} at bar ${start / 4 + 1} in ${keys[p.root]} ${p.scale.toLowerCase()} · ${n.clips[0].notes.length} notes`,
      apply() {
        p.tracks.push(n)
        return [p.tracks.length - 1, 0]
      },
    }
  }
  if (action === 'sort')
    return {
      label: 'Group tracks by instrument, then by name',
      apply() {
        const before = p.tracks.slice()
        p.tracks.sort((a, b) => a.instrument.localeCompare(b.instrument) || a.name.localeCompare(b.name))
        remapSidechains(p, before)
        return [p.tracks.indexOf(t), ci]
      },
    }
  if (action === 'tempo') {
    if (value < 20 || value > 400) throw Error('Use a tempo from 20 to 400 BPM.')
    return {
      label: 'Set tempo to ' + value + ' BPM',
      apply() {
        setTempo(p, value)
      },
    }
  }
  if (!t) throw Error('Select a track for this action.')
  const simple = (label, fn) => ({
    label: t.name + ' · ' + label,
    apply() {
      fn()
      return [i, c ? t.clips.indexOf(c) : 0]
    },
  })
  if (action === 'volume' || action === 'setVolume') {
    const dest = clamp((action === 'volume' ? t.volume : 0) + value, -60, 12)
    return simple(`${t.volume.toFixed(1)} dB → ${dest.toFixed(1)} dB`, () => (t.volume = dest))
  }
  if (action === 'reverb') {
    const mix = clamp(value / 100, 0, 1)
    return simple('Reverb to ' + Math.round(mix * 100) + '%', () => (t.fx.reverb = mix))
  }
  if (action === 'mute' || action === 'solo')
    return simple((t[action] ? 'Disable ' : 'Enable ') + action, () => (t[action] = !t[action]))
  if (!c) throw Error('Select a clip first.')
  if (t.frozen) throw Error('Unfreeze this track before editing its clips.')
  if (action === 'duplicate')
    return {
      label: 'Duplicate ' + c.name + ' after the original',
      apply() {
        t.clips.push({ ...unlinkFades(structuredClone(c)), start: c.start + c.duration })
        return [i, t.clips.length - 1]
      },
    }
  if (action === 'move') {
    const dest = Math.max(0, c.start + Math.round(clamp(value, -128, 128)) * 4)
    return simple('Move ' + c.name + ' to bar ' + (1 + dest / 4), () => (c.start = dest))
  }
  if (!c.notes.length) throw Error('Select a MIDI clip for this action.')
  if (action === 'transpose') {
    const delta = Math.round(clamp(value, -36, 36))
    return simple('Transpose ' + c.name + ' by ' + delta + ' semitones', () =>
      rewriteNotes(c, (n) => (n.pitch = clamp(n.pitch + delta, 0, 127))),
    )
  }
  if (action === 'quantize')
    return simple('Quantize ' + c.name + ' to 1/16', () =>
      rewriteNotes(c, (n) => (n.start = Math.min(c.duration - 0.01, quant(n.start, 0.25)))),
    )
  if (action === 'humanize')
    return simple('Vary note starts and velocities in ' + c.name, () =>
      rewriteNotes(c, (n) => {
        n.start = clamp(n.start + Math.random() * 0.06 - 0.03, 0, c.duration - 0.01)
        n.velocity = clamp(n.velocity + Math.random() * 0.16 - 0.08, 0.01, 1)
      }),
    )
  if (action === 'reverse')
    return simple('Reverse note order in ' + c.name, () =>
      rewriteNotes(c, (n) => (n.start = Math.max(0, c.duration - n.start - n.duration))),
    )
  throw Error('No matching action. Try a more specific edit.')
}
