import { instruments, keys, pitchName } from './music.js'
import { drumName } from './notation.js'

// Keep accidentals and octave -1 distinct. Fold accents, shortcuts and file
// punctuation the same way on both sides of the search.
const fold = (value) =>
  String(value ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replaceAll('♭', 'b')
    .replaceAll('♯', '#')
    .replace(/\b([a-g])\s+(flat|sharp)\b/g, (_, n, sign) => n + (sign === 'flat' ? 'b' : '#'))
    .replace(/\b([a-g][#b]?)\s+(-?\d+)\b/g, '$1$2')
    .replace(/\b([a-g][#b]?)-1\b/g, '$1−1')
    .replace(/[^\p{L}\p{N}\p{Extended_Pictographic}#−]+/gu, ' ')
    .trim()

// One wrong, omitted, extra or transposed letter. No fuzzy matches on MIDI
// numbers, bar positions, short abbreviations or pitch names.
function near(a, b) {
  if (Math.abs(a.length - b.length) > 1 || b.length < 3) return false
  if (a.length > b.length) return near(b, a)
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1)
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  )
}

function documentFor(result) {
  const title = fold(result.title)
  const context = fold([result.kind, result.detail, result.keywords].join(' '))
  return { result, title, name: ' ' + title + ' ', info: ' ' + context + ' ' }
}

function termScore(doc, t) {
  if (doc.name.includes(t.word)) return 90
  if (doc.title.includes(' ') && doc.title.replaceAll(' ', '') === t.text) return 86
  if (!t.number && doc.name.includes(t.start)) return 76
  if (doc.info.includes(t.word)) return 58
  if (!t.number && doc.info.includes(t.start)) return 46
  if (t.part && doc.name.includes(t.text)) return 40
  if (t.part && doc.info.includes(t.text)) return 26
  if (!t.typo) return 0
  doc.words ??= doc.title.split(' ')
  if (doc.words.some((word) => near(t.text, word))) return 32
  doc.aliases ??= doc.info.split(' ')
  return doc.aliases.some((word) => near(t.text, word)) ? 16 : 0
}

function rank(doc, phrase, terms, context) {
  let total = 0
  for (const t of terms) {
    const points = termScore(doc, t) || (context && Math.min(30, termScore(context, t)))
    if (!points) return 0
    total += points
  }
  if (doc.title === phrase) return total + 160
  if (doc.result.kind === 'Track' && doc.info.includes(' ' + phrase + ' ')) return total + 24
  if (doc.title.startsWith(phrase)) return total + 40
  return total
}

const flatNames = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
const sharpNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
function pitchDocument(pitch, kit) {
  const octave = Math.floor(pitch / 12) - 1
  const aliases = [flatNames[pitch % 12] + octave, sharpNames[pitch % 12] + octave]
  const name = kit && drumName(pitch)
  const title = (name && !name.startsWith('Other') ? name + ' · ' : '') + pitchName(pitch)
  if (name && name.includes('hat')) aliases.push('hihat hi-hat')
  return documentFor({
    kind: 'Note',
    title,
    pitch,
    keywords: `MIDI ${pitch} notes pitch ${aliases.join(' ')}`,
  })
}
const pitches = [false, true].map((kit) => Array.from({ length: 128 }, (_, p) => pitchDocument(p, kit)))

// Unsorted MIDI takes are legal. Store only the source index of the first
// sounding instance of each pitch, without reordering the original notes.
function firstNotes(clip) {
  const first = new Int32Array(128).fill(-1)
  const { notes, duration } = clip
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i],
      prior = first[n.pitch]
    if (n.start < duration && (prior === -1 || n.start < notes[prior].start)) first[n.pitch] = i
  }
  return first.filter((i) => i !== -1)
}
const basename = (text) =>
  String(text || '')
    .split(/[\\/]/)
    .pop()
const label = (text) => (/^(?:[a-z]:[\\/]|[\\/]|file:)/i.test(text) ? basename(text) : text)
const bar = (beat) => 'Bar ' + (Math.floor(beat / 4) + 1)
const join = (...parts) => parts.filter(Boolean).join(' · ')

export function findIndex(tabs, active, extras = []) {
  const rows = [],
    clips = [],
    leads = []
  function add(result, lead = false) {
    const doc = documentFor(result)
    rows.push(doc)
    if (lead) leads.push(doc)
    return doc
  }
  const ordered = active ? [active, ...tabs.filter((t) => t !== active)] : tabs
  for (const tab of ordered) {
    const { p, t, c } = tab.state,
      tabId = tab.id,
      project = label(p.name),
      here = tab === active
    add(
      {
        kind: 'Project',
        title: project,
        tabId,
        detail: join(
          p.bpm + ' BPM',
          keys[p.root] + ' ' + p.scale,
          p.tracks.length + (p.tracks.length === 1 ? ' track' : ' tracks'),
        ),
        keywords: `tab session ${here ? 'current active' : ''} ${p.bpm}bpm ${flatNames[p.root]} ${sharpNames[p.root]}`,
      },
      true,
    )
    p.tracks.forEach((track, i) => {
      const title = label(track.name),
        instrument = instruments[track.instrument] || track.instrument
      const target = { tabId, track: i },
        type = track.instrument === 'audio' ? 'audio' : 'MIDI'
      add(
        {
          ...target,
          kind: 'Track',
          title,
          detail: join(project, 'Track ' + (i + 1), instrument),
          keywords: `${type} instrument ${track.instrument} ${track.mute ? 'muted' : ''} ${track.solo ? 'solo' : ''}`,
        },
        here && i === t,
      )
      track.clips.forEach((clip, j) => {
        const audio = !!(clip.audioId || clip.offline)
        const row = add(
          {
            ...target,
            kind: 'Clip',
            clip: j,
            title: label(clip.name),
            beat: clip.start,
            detail: join(project, title, bar(clip.start)),
            keywords: join(
              instrument,
              track.instrument,
              audio ? 'audio sample' : 'MIDI',
              clip.offline ? 'offline' : '',
              basename(clip.fileName),
            ),
          },
          here && i === t && j === c,
        )
        if (!audio && clip.notes?.length)
          clips.push({ row, clip, kit: Number(track.instrument === 'drums'), project, title })
      })
    })
    for (const f of tab.web?.data?.files || []) {
      if (f.status !== 'ready') continue
      const name = basename(f.name)
      add({
        kind: 'Download',
        tabId,
        fileId: f.id,
        title: label(f.sample?.title) || name,
        detail: join(project, f.sample?.author, f.kind === 'midi' ? 'MIDI' : 'Audio'),
        keywords: join(name, f.sample ? 'CC0 Freesound' : '', 'downloads'),
      })
    }
  }
  for (const item of extras) add(item)

  return (query = '', limit = 60, kind = '') => {
    limit = Math.floor(limit)
    if (!(limit > 0)) return []
    const kinds = new Set([kind].flat().map((k) => String(k).toLowerCase()))
    const all = kinds.has('') || kinds.has('all')
    const accepts = (k) => all || kinds.has(k.toLowerCase())
    const phrase = fold(query)
    if (!phrase && String(query).trim()) return []
    if (!phrase && (all || !kinds.has('note'))) {
      // The selected objects go first, then a sample from each category.
      const picked = new Set(),
        seen = new Set()
      const offer = (doc) => {
        if (accepts(doc.result.kind)) {
          picked.add(doc.result)
          seen.add(doc.result.kind)
        }
      }
      for (const doc of leads) offer(doc)
      for (const doc of rows) if (!seen.has(doc.result.kind)) offer(doc)
      for (const doc of rows) {
        if (picked.size >= limit) break
        offer(doc)
      }
      return [...picked].slice(0, limit)
    }
    const terms = phrase
      ? [...new Set(phrase.split(' '))].map((text) => {
          const number = /\d/.test(text)
          return {
            text,
            number,
            start: ' ' + text,
            word: ' ' + text + ' ',
            part: !number && text.length >= 2,
            typo: text.length >= 4 && text.length < 40 && /^\p{L}+$/u.test(text),
          }
        })
      : []
    const best = []
    // Stable bounded insertion avoids sorting thousands of identical hits.
    function offer(score, result) {
      if (!score) return
      if (active && result.tabId === active.id) score += 3
      if (best.length === limit && score <= best.at(-1).score) return
      let i = best.length
      while (i && best[i - 1].score < score) i--
      best.splice(i, 0, { score, result })
      if (best.length > limit) best.pop()
    }
    for (const row of rows) {
      if (accepts(row.result.kind)) offer(phrase ? rank(row, phrase, terms) : 1, row.result)
    }
    if (accepts('Note') && clips.length) {
      // Leave note arrays untouched for ordinary command or title lookups.
      const scores = pitches.map((group) =>
        group.map((d) => {
          if (!phrase) return 1
          if (all && !terms.some((t) => termScore(d, t))) return 0
          return rank(d, phrase, terms) || -1
        }),
      )
      const needed = scores.map((group) => group.some(Boolean))
      for (const source of clips) {
        const { row, clip, kit } = source
        if (!needed[kit]) continue
        source.first ??= firstNotes(clip)
        for (const note of source.first) {
          const n = clip.notes[note],
            d = pitches[kit][n.pitch]
          let score = scores[kit][n.pitch]
          if (score === -1) score = rank(d, phrase, terms, row)
          if (!score || (best.length === limit && score + 3 <= best.at(-1).score)) continue
          const beat = row.result.beat + n.start
          const { tabId, track } = row.result
          offer(score, {
            ...d.result,
            tabId,
            track,
            clip: row.result.clip,
            note,
            beat,
            detail: join(source.project, source.title, row.result.title, bar(beat)),
          })
        }
      }
    }
    return best.map((item) => item.result)
  }
}
