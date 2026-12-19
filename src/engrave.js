// Imported only when the producer opens Score. All fonts are embedded locally.
import {
  Renderer,
  Stave,
  StaveNote,
  StaveTie,
  TabStave,
  Voice,
  Formatter,
  StaveConnector,
  Dot,
  Beam,
  Fraction,
  Accidental,
  Articulation,
  Modifier,
  Barline,
} from '../node_modules/vexflow/build/esm/entry/vexflow-bravura.js'
import { assignTab } from './fretboard.js'
import { rhythmMeasures, displayedNotes } from './rhythm.js'
import { drumKey, drumName, staffPitch, writtenKey, pageNotes } from './notation.js'
import { clamp, pitchName } from './music.js'
import { analyzeClip } from './harmony.js'

export const fonts = document.fonts.ready
const ink = '#191b18',
  green = '#24573c'
function staveVoice(bar, clef, key) {
  const ticks = bar.events.map((e) => {
    const keys = e.rest
      ? [clef === 'bass' ? 'd/3' : clef === 'alto' ? 'c/4' : 'b/4']
      : e.notes.map((n) => (clef === 'percussion' ? drumKey(n.pitch) : staffPitch(key, n.pitch)))
    const sn = new StaveNote({
      clef,
      keys,
      duration: e.value + (e.rest ? 'r' : ''),
      dots: e.dots,
      autoStem: true,
    })
    if (e.dots) Dot.buildAndAttach([sn], { all: true })
    if (e.short) {
      const side = sn.getStemDirection() === 1 ? Modifier.Position.BELOW : Modifier.Position.ABOVE
      sn.addModifier(new Articulation('a.').setPosition(side), 0)
    }
    return sn
  })
  const voice = new Voice({ numBeats: 4, beatValue: 4 }).addTickables(ticks)
  if (clef !== 'percussion') Accidental.applyAccidentals([voice], key.signature)
  const beams = Beam.generateBeams(ticks, { groups: [new Fraction(1, 4)] })
  return { voice, ticks, beams, events: bar.events }
}
function tie(ctx, a, b, first, last) {
  new StaveTie({ firstNote: a, lastNote: b, firstIndexes: first, lastIndexes: last }).setContext(ctx).draw()
}
function joinHeads(ctx, rows) {
  let previous
  for (const row of rows) {
    row.events.forEach((ev, j) => {
      const current = row.ticks[j],
        first = [],
        last = []
      ev.notes.forEach((n, i) => {
        if (!n.tieIn) return
        const x = previous?.ev.notes.findIndex((pr) => pr.tieOut && pr.pitch === n.pitch) ?? -1
        if (x >= 0) {
          first.push(x)
          last.push(i)
        } else if (!previous) tie(ctx, null, current, [i], [i])
      })
      if (first.length) tie(ctx, previous.sn, current, first, last)
      previous = { ev, sn: current }
    })
  }
  previous.ev.notes.forEach((n, i) => {
    if (n.tieOut) tie(ctx, previous.sn, null, [i], [i])
  })
}
function label(ctx, text, x, y, size = 12, color = ink, weight = 500) {
  ctx.save()
  ctx.setFont('Geist', size, weight.toString())
  ctx.setFillStyle(color)
  ctx.fillText(text, x, y)
  ctx.restore()
}
function tabText(ctx, stave, x, pos) {
  const y = stave.getYForLine(pos.string - 1),
    str = String(pos.fret)
  ctx.save()
  ctx.setFillStyle('#faf9f5')
  ctx.fillRect(x - 5 * str.length, y - 8, str.length * 10, 16)
  ctx.restore()
  label(ctx, str, x - (str.length === 2 ? 8 : 4.1), y + 4.8, 11.8, ink, 620)
}
function drawTab(ctx, stave, bar, positions) {
  bar.events.forEach((ev, j) => {
    const sn = bar.ticks[j]
    for (const n of ev.notes)
      if (!n.tieIn || j === 0) {
        const pos = positions.get(n.index)
        if (pos?.string) tabText(ctx, stave, sn.getAbsoluteX(), pos)
      }
  })
}
function atPoint(points, beat) {
  let index = 0,
    end = points.length
  while (index < end) {
    const mid = (index + end) >>> 1
    if (points[mid].beat < beat) index = mid + 1
    else end = mid
  }
  if (index === 0) return points[0].x
  if (index === points.length) return points.at(-1).x
  const a = points[index - 1],
    b = points[index]
  return a.x + ((b.x - a.x) * (beat - a.beat)) / (b.beat - a.beat)
}
export function drawSheet(target, s, source, part, startBar, count, cssWidth, cssHeight) {
  const options = s.score,
    grid = options.grid,
    key = writtenKey(s.p, part)
  const piano = part === 'piano',
    tablature = part === 'guitar' || part === 'bassTab',
    kit = part === 'kit'
  const strings = part === 'bassTab' ? 4 : 6,
    clef = kit
      ? 'percussion'
      : part === 'bassTab' || part === 'bass'
        ? 'bass'
        : part === 'viola'
          ? 'alto'
          : 'treble'
  const nearby = pageNotes(source, startBar, count, grid)
  if (nearby.length > 2048)
    throw Error('Over 2,048 notes in this view. Choose a shorter page or a single clip.')
  const barOpts = { grid, startBar, barCount: count, endBeat: source.duration, group: options.groupRests }
  const upper = rhythmMeasures(piano ? nearby.filter((n) => n.pitch >= 60) : nearby, barOpts)
  const lower = piano
    ? rhythmMeasures(
        nearby.filter((n) => n.pitch < 60),
        barOpts,
      )
    : []
  const notes = displayedNotes(nearby, upper, lower)
  let min = 128,
    max = 0
  for (const n of notes) {
    min = Math.min(min, n.pitch + key.shift)
    max = Math.max(max, n.pitch + key.shift)
  }
  const warnings = []
  let positions
  if (tablature) {
    const tab = assignTab(notes, { tuning: strings === 4 ? 'bass' : options.tuning, capo: options.capo })
    positions = new Map(tab.notes.map((pos, i) => [notes[i].index, pos]))
    warnings.push(...tab.warnings)
  }
  if (kit)
    for (const n of notes) {
      if (drumName(n.pitch).startsWith('Other'))
        warnings.push(pitchName(n.pitch) + ' has no standard kit mapping. Displayed as a middle-line cross.')
    }
  if (part.endsWith('Sax')) {
    const out = notes.filter((n) => n.pitch + key.shift < 58 || n.pitch + key.shift > 90)
    if (out.length) warnings.push(out.length + ' written notes outside the usual B♭3–F♯6 range.')
    const sorted = notes.slice().sort((a, b) => a.start - b.start)
    if (sorted.some((n, j) => j && sorted[j - 1].start + sorted[j - 1].duration > n.start + 0.05))
      warnings.push('Overlapping notes are preserved. A single saxophonist may need separate parts.')
  }
  const measures = upper.map((m, i) => {
    const hi = staveVoice(m, clef, key),
      lo = piano ? staveVoice(lower[i], 'bass', key) : null
    const voices = lo ? [hi.voice, lo.voice] : [hi.voice]
    const fmt = new Formatter()
    for (const v of voices) fmt.joinVoices([v])
    const minimum = Math.max(138, fmt.preCalculateMinTotalWidth(voices) + 24)
    return { hi, lo, voices, fmt, minimum }
  })
  const extremes = kit ? 0 : Math.max(0, max - (clef === 'bass' ? 57 : clef === 'alto' ? 67 : 77)) * 3.1
  const bottom = kit
    ? 0
    : Math.max(0, (clef === 'bass' || piano ? 43 : clef === 'alto' ? 53 : 64) - min) * 3.1
  const y = 16 + extremes,
    secondY = y + 111 + (tablature ? bottom : 0)
  const height = Math.ceil(
    piano ? secondY + 120 + bottom : tablature ? secondY + 72 + 14 * (strings - 1) : y + 126 + bottom,
  )
  const margin = piano ? 30 : 18,
    headSpace = kit ? 62 : 102 + key.signature.length * 10
  const minWidth = measures.reduce((a, m) => a + m.minimum, 0) + headSpace + margin + 19
  const scale =
    Math.min(clamp((cssHeight - 10) / height, 0.67, 1.15, 1), Math.max(0.665, (cssWidth - 3) / minWidth)) *
    options.zoom
  const width = Math.ceil(Math.max(cssWidth / scale - 2, minWidth))
  const renderer = new Renderer(target, Renderer.Backends.SVG)
  renderer.resize(width, height)
  const ctx = renderer.getContext()
  ctx.setFillStyle(ink)
  ctx.setStrokeStyle(ink)
  const svg = target.querySelector('svg')
  svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height)
  svg.style.width = width * scale + 'px'
  svg.style.height = height * scale + 'px'
  svg.setAttribute('aria-label', source.name + ' · bars ' + (startBar + 1) + ' to ' + (startBar + count))
  const points = [],
    bars = [],
    heads = [],
    hits = []
  let x = margin
  const harmonic = kit
    ? []
    : analyzeClip(
        {
          ...s.p,
          root: key.root,
          tracks: [
            {
              instrument: 'piano',
              clips: [
                {
                  start: 0,
                  duration: source.duration,
                  notes: notes
                    .map((n) => ({ ...n, pitch: n.pitch + key.shift }))
                    .filter((n) => n.pitch <= 127),
                },
              ],
            },
          ],
        },
        0,
        0,
      )
  for (const [i, m] of measures.entries()) {
    const w = m.minimum + (width - minWidth) / count + (i === 0 ? headSpace : 0)
    const first = new Stave(x, y, w),
      other = piano
        ? new Stave(x, secondY, w)
        : tablature
          ? new TabStave(x, secondY, w, { numLines: strings })
          : null
    if (i === 0) {
      first.addClef(clef, 'default', tablature ? '8vb' : undefined)
      if (!kit) first.addKeySignature(key.signature)
      first.addTimeSignature('4/4')
      if (piano) other.addClef('bass').addKeySignature(key.signature).addTimeSignature('4/4')
      if (tablature) other.addClef('tab')
    }
    if (i === count - 1 && (startBar + count) * 4 >= source.duration) {
      first.setEndBarType(Barline.type.END)
      other?.setEndBarType(Barline.type.END)
    }
    first.setContext(ctx).draw()
    if (other) {
      other.setContext(ctx).draw()
      const left = Math.max(first.getNoteStartX(), other.getNoteStartX())
      first.setNoteStartX(left)
      other.setNoteStartX(left)
      if (i === 0) {
        if (piano) new StaveConnector(first, other).setType('brace').setContext(ctx).draw()
        new StaveConnector(first, other).setType('singleLeft').setContext(ctx).draw()
      }
      new StaveConnector(first, other).setType('singleRight').setContext(ctx).draw()
    }
    m.fmt.formatToStave(m.voices, first)
    const ticks = new Map()
    for (const [row, stave] of [
      [m.hi, first],
      [m.lo, other],
    ])
      if (row) {
        row.voice.draw(ctx, stave)
        for (const b of row.beams) b.setContext(ctx).draw()
        row.events.forEach((ev, j) => {
          const sn = row.ticks[j],
            pos = sn.getAbsoluteX()
          if (!ev.rest || !ticks.has(ev.start)) ticks.set(ev.start, pos)
          if (ev.rest) return
          const hit = { beat: ev.start, x: pos, y: stave.getYForLine(2), notes: ev.notes }
          hits.push(hit)
          // VexFlow displaces adjacent seconds on alternating sides of a stem.
          // Use each engraved head, not the chord's stem or bounding rectangle.
          sn.noteHeads.forEach((head, k) => {
            const node = svg.getElementById('vf-' + head.getAttribute('id'))
            const index = ev.notes[k].index
            if (node) {
              node.dataset.scoreIndex = index
              if (s.score.scope === 'clip' && index === s.n) node.classList.add('picked')
            }
            const headX = node?.querySelector('text')?.getAttribute('x') ?? pos
            heads.push({ index, x: Number(headX) + head.getWidth() / 2, y: head.getY(), hit, node })
          })
        })
      }
    if (tablature) drawTab(ctx, other, m.hi, positions)
    const local = Array.from(ticks, ([beat, x]) => ({ beat, x })).sort((a, b) => a.beat - b.beat)
    const from = (startBar + i) * 4
    const rows = [first, piano && other].filter(Boolean).map((stave) => ({
      clef: stave === first ? clef : 'bass',
      baseline: stave.getYForLine(4),
      step: stave.getSpacingBetweenLines() / 2,
    }))
    bars.push({
      from,
      rows,
      left: first.getNoteStartX(),
      right: x + w,
      // Allow ledger lines when the renderer made room for extreme pitches,
      // keeping chord labels and the derived tablature outside the input area.
      top: 29,
      bottom: tablature ? other.getYForLine(0) - 18 : height - 14,
      // Keep each bar independent so clefs and signatures never consume beats.
      anchors: [...local.map((p) => ({ beat: p.beat, x: p.x + 6 })), { beat: from + 4, x: x + w }],
    })
    points.push(...local)
    label(ctx, String(startBar + i + 1), x + 4, 18, 9.5, '#83857b')
    let lastX = x + 15,
      lastName = ''
    for (const ch of harmonic)
      // A chord tied from the previous page still needs a symbol here.
      if (
        (ch.start >= from - 0.001 || (i === 0 && ch.start + ch.duration > from)) &&
        ch.start < from + 4 - 0.001
      ) {
        const textX = clamp(atPoint(local, ch.start) - 5, x + 21, x + w - 38)
        if (textX < lastX || ch.label === lastName) continue
        label(ctx, ch.label, textX, 24, 12.4, green, 630)
        lastName = ch.label
        lastX = textX + Math.max(42, ch.label.length * 9 + 10)
      }
    x += w
  }
  joinHeads(
    ctx,
    measures.map((m) => m.hi),
  )
  if (piano)
    joinHeads(
      ctx,
      measures.map((m) => m.lo),
    )
  points.push({ beat: (startBar + count) * 4, x })
  return {
    scale,
    height,
    width,
    points,
    hits,
    heads,
    bars,
    warnings: [...new Set(warnings)],
    key,
    position: (beat) => atPoint(points, beat) * scale,
  }
}
