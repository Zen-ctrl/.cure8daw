// node examples/theory-study.mjs [path.cure8]
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { clip, note, project, track } from '../src/music.js'
import { pack, unpack } from '../src/files.js'
import { inspectNotes, nextOutside } from '../src/note-aid.js'
import { events } from '../src/sound.js'

const p = project('Half Light')
p.bpm = 94
p.master = -5
const phrase = [
  [0, 65, 0.65],
  [0.75, 67, 0.21],
  [1, 68, 0.82],
  [2, 72, 0.39],
  [2.5, 70, 0.38],
  [3, 67, 0.41],
  [3.5, 66, 0.42],
  [4, 65, 1.15],
  [5.5, 60, 0.42],
  [6, 65, 0.45],
  [6.5, 68, 0.37],
  [7.25, 72, 0.65],
  [8, 73, 0.95],
  [9, 72, 0.41],
  [9.5, 70, 0.97],
  [10.75, 68, 0.45],
  [11.5, 65, 0.42],
  [12, 63, 0.63],
  [12.75, 67, 0.36],
  [13.5, 60, 0.43],
  [14, 64, 0.62],
  [14.75, 65, 1.13],
]
const voice = phrase.map(([beat, pitch, duration]) =>
  note(pitch, beat, duration, beat % 1 === 0 ? 0.76 : 0.6),
)
const reply = voice.map((n, i) => ({ ...n, pitch: i === 6 ? 68 : i === 20 ? 63 : n.pitch }))
const melody = track('Melody', 'lead', 2, [
  clip('A · Two passing colors', 0, 16, voice),
  clip('B · In the scale', 16, 16, reply),
])
melody.volume = -11
melody.fx.delay = 0.09
const keys = track('Felt piano', 'piano', 0)
keys.volume = -10
keys.pan = -0.11
const bass = track('Bass', 'bass', 4)
bass.volume = -12
const chords = [
  ['Fm7', 41, [53, 56, 60, 63]],
  ['D♭maj7', 37, [53, 56, 60, 61]],
  ['B♭m7', 34, [53, 56, 58, 61]],
  ['Cm7', 36, [51, 55, 58, 60]],
  ['Fm', 41, [53, 56, 60]],
]
for (const offset of [0, 16]) {
  for (const [i, [name, root, tones]] of chords.entries()) {
    const at = [0, 4, 8, 12, 14.75][i],
      length = [4, 4, 4, 2.75, 1.25][i]
    const notes = tones.map((n, j) => note(n, j * 0.015, length * 0.7 - j * 0.015, 0.56 - j * 0.04))
    if (i < 3) notes.push(note(tones[2] + 12, 3, 0.56, 0.39))
    keys.clips.push(clip(name, offset + at, length, notes))
    bass.clips.push(clip(name, offset + at, length, [note(root, 0, length * 0.88, 0.75)]))
  }
}
p.tracks = [melody, keys, bass]
const file = process.argv[2] || 'Half-Light.cure8'
await writeFile(file, pack(p, new Map()), { flag: 'wx' })
const { project: q, media } = unpack(await readFile(file))
assert.equal(media.size, 0)
assert.equal(inspectNotes(q, 0, 0).outside, 2)
assert.equal(inspectNotes(q, 0, 1).outside, 0)
assert.equal(nextOutside(q, 0, 0), 6)
assert.equal(nextOutside(q, 0, 0, 6), 20)
assert.equal(nextOutside(q, 0, 0, 20), 6)
assert.equal(inspectNotes(q, 0, 0, 2).selected.degree, 3)
assert.ok(inspectNotes(q, 0, 0, 2).selected.harmonies.some((h) => h.pitch === 72))
const scheduled = events(q)
assert.equal(scheduled.length, p.tracks.flatMap((t) => t.clips.flatMap((c) => c.notes)).length)
console.log(q.name, scheduled.length, 'MIDI notes, two colors in A, zero in B')
