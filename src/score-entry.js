import { clamp, note, quant } from './music.js'
import { drumKey, staffPitch } from './notation.js'
import { lockedPitch } from './scale-lock.js'

// Diatonic positions are counted from C0. Clefs use the bottom staff line as zero.
const baseline = { treble: 30, bass: 18, alto: 24, percussion: 30 }
const letters = 'cdefgab'
const natural = [0, 2, 4, 5, 7, 9, 11]
const fifths = ['Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#']
const kit = [44, 36, 36, 41, 43, 45, 38, 47, 48, 50, 42, 49, 52]
export const entryLengths = [
  [4, 'Whole'],
  [3, 'Dotted half'],
  [2, 'Half'],
  [1.5, 'Dotted quarter'],
  [1, 'Quarter'],
  [0.75, 'Dotted eighth'],
  [0.5, 'Eighth'],
  [0.25, 'Sixteenth'],
  [0.125, '32nd'],
]
function signatureAlteration(signature, letter) {
  const count = fifths.indexOf(signature) - 6
  if (count === -7) return 0
  const order = count < 0 ? 'beadgcf' : 'fcgdaeb'
  return order.indexOf(letter) < Math.abs(count) ? Math.sign(count) : 0
}
export function readStaffPitch(clef, step, key, accidental = 'key') {
  if (clef === 'percussion') return kit[clamp(step + 1, 0, kit.length - 1)]
  const degree = baseline[clef] + step
  const index = ((degree % 7) + 7) % 7
  const alter = accidental === 'key' ? signatureAlteration(key.signature, letters[index]) : Number(accidental)
  const midi = 12 * (Math.floor(degree / 7) + 1) + natural[index] + alter - key.shift
  return clamp(midi, 0, 127)
}
function stepOf(clef, pitch, key) {
  const [name, octave] = (clef === 'percussion' ? drumKey(pitch) : staffPitch(key, pitch)).split('/')
  return +octave * 7 + letters.indexOf(name[0]) - baseline[clef]
}
export function nearestHead({ heads, scale }, { x, y }) {
  let found,
    distance = Infinity
  for (const head of heads) {
    const dx = Math.abs(head.x - x)
    const dy = Math.abs(head.y - y)
    if (dx > Math.max(7, 5 / scale) || dy > 3.5) continue
    const d = dx * dx + dy * dy
    if (d < distance) {
      distance = d
      found = head
    }
  }
  return found
}
// VexFlow spaces notes by engraving width. Interpolate between printed attacks
// rather than pretending that each beat consumes an equal number of pixels.
function interpolate(anchors, input, output, value) {
  for (let i = 1; i < anchors.length; i++) {
    const a = anchors[i - 1],
      b = anchors[i]
    if (value > b[input]) continue
    const t = clamp((value - a[input]) / (b[input] - a[input]), 0, 1)
    return a[output] + t * (b[output] - a[output])
  }
  return anchors.at(-1)[output]
}
export function resizePoint(s, layout, x) {
  const bar = layout.bars.find((b) => x >= b.left && x <= b.right)
  if (!bar) return
  const beat = interpolate(bar.anchors, 'x', 'beat', x)
  const end = Math.min(quant(beat, 4 / s.score.grid), layout.source.duration)
  return { end, x: interpolate(bar.anchors, 'beat', 'x', end) }
}
export function scorePoint(s, layout, { x, y }) {
  const bar = layout.bars.find((b) => x >= b.left && x < b.right)
  if (!bar) return
  const row = bar.rows.reduce((a, b) =>
    Math.abs(y - b.baseline + 4 * b.step) < Math.abs(y - a.baseline + 4 * a.step) ? b : a,
  )
  const step = Math.round((row.baseline - y) / row.step)
  if (y < bar.top || y > bar.bottom) return
  if (row.clef === 'percussion' && (step < -1 || step > 11)) return
  const { key, source } = layout
  const pitch = readStaffPitch(row.clef, step, key, s.score.accidental)
  const value = row.clef === 'percussion' ? pitch : lockedPitch(s, pitch)
  const displayed = bar.rows.length === 2 ? bar.rows[value >= 60 ? 0 : 1] : row
  const tick = 4 / s.score.grid
  const beat = interpolate(bar.anchors, 'x', 'beat', x)
  // No insertion beyond a trimmed clip, even when its last bar is partially empty.
  if (beat >= source.duration) return
  const start = Math.min(
    quant(beat, tick),
    bar.from + 4 - tick,
    Math.floor((source.duration - 0.005) / tick) * tick,
  )
  if (start < bar.from) return
  return {
    pitch: value,
    start,
    x: interpolate(bar.anchors, 'beat', 'x', start),
    y: displayed.baseline - stepOf(displayed.clef, value, key) * displayed.step,
  }
}

export function writableClip(s) {
  const track = s.p.tracks[s.t],
    c = track?.clips[s.c]
  if (
    s.tab !== 'Score' ||
    s.liveTake ||
    s.record ||
    s.score.scope !== 'clip' ||
    track?.frozen ||
    !c ||
    c.audioId ||
    c.offline ||
    c.duration < 0.005
  )
    return
  return c
}

// Produce one immutable replacement for the existing MIDI undo history.
export function scoreEdit(s, { op, index, start, pitch, duration }) {
  const clip = writableClip(s)
  if (!clip || !s.score.write) return
  const notes = clip.notes
  const old = op === 'add' ? undefined : notes[index]
  if (op === 'delete') return old ? { notes: notes.toSpliced(index, 1), selected: -1 } : undefined
  let next
  if (
    op === 'add' &&
    Number.isInteger(pitch) &&
    Number.isFinite(start) &&
    start >= 0 &&
    start < clip.duration
  ) {
    next = note(pitch, start, Math.min(clip.duration - start, s.score.length))
    index = notes.length
  } else if (op === 'resize' && old && Number.isFinite(duration)) {
    next = { ...old, duration: clamp(duration, 0.005, clip.duration - old.start) }
  } else if (op === 'move' && old && Number.isInteger(pitch) && Number.isFinite(start)) {
    next = { ...old, pitch: clamp(pitch, 0, 127), start: clamp(start, 0, clip.duration - 0.005) }
    // A pitch-only edit must preserve expressive timing and any tail hidden by a trim.
    if (next.start !== old.start) next.duration = Math.min(old.duration, clip.duration - next.start)
  } else return
  if (old && old.pitch === next.pitch && old.start === next.start && old.duration === next.duration) return
  if (
    op !== 'resize' &&
    notes.some(
      (n, i) =>
        i !== index && n.pitch === next.pitch && Math.abs(n.start - next.start) < 1e-7 && n.velocity > 0,
    )
  )
    throw Error('A note already starts here at this pitch.')
  return { notes: index === notes.length ? notes.concat(next) : notes.with(index, next), selected: index }
}
