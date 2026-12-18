// Run with node --expose-gc tests/notation-bench.js in each checkout.
// Measures JS preparation only. No DOM layout, SVG rasterization or playback.
import { note, project, clip, track } from '../src/music.js'
import { scoreSource, pageNotes } from '../src/notation.js'
import { assignTab } from '../src/fretboard.js'
import { theory } from '../src/theory.js'

const median = (values) => Number(values.sort((a, b) => a - b)[Math.floor(values.length / 2)].toFixed(3))
function measure(task, read, runs = 1) {
  const elapsed = [],
    usage = []
  let result
  for (let sample = 0; sample < 9; sample++) {
    globalThis.gc?.()
    const heap = process.memoryUsage().heapUsed
    const start = performance.now()
    for (let i = 0; i < runs; i++) result = read(i)
    if (sample >= 2) {
      elapsed.push((performance.now() - start) / runs)
      usage.push((process.memoryUsage().heapUsed - heap) / 1048576 / runs)
    }
  }
  console.log(JSON.stringify({ task, result, medianMs: median(elapsed), medianHeapDeltaMiB: median(usage) }))
}
const pitches = [48, 52, 55, 59]
const make = (_, i) => note(pitches[i % 4] + ((i >> 4) % 7), Math.floor(i / 4) * 0.25, 0.225)
const clips = Array.from({ length: 1024 }, (_, i) =>
  clip('Clip', i * 16, 16, Array.from({ length: 256 }, make)),
)
const p = project()
p.tracks = [track('Piano', 'piano', 0, clips)]
const s = { p, t: 0, c: 0, revision: 0, score: { scope: 'track' } }
const page = () => pageNotes(scoreSource(s), 3600, 4).length
measure('Four bars from 262,144 notes across 1,024 clips', page)
const all = clip('Flattened', 0, 16384, Array.from({ length: 262144 }, make))
p.tracks[0].clips = [all]
s.revision++
measure('Four bars from a single 262,144-note track', page)
s.score.scope = 'clip'
measure('Four bars of a single 262,144-note clip', page, 4)
const ordered = all.notes
all.notes = [note(28, 0, 16384), ...ordered]
s.revision++
measure('Same clip with a sustained note spanning the entire song', page, 4)
all.notes = Array.from({ length: ordered.length }, (_, i) => ordered[(i * 757) % ordered.length])
s.revision++
measure('Same clip with shuffled notes', page, 4)

const song = project()
song.tracks = Array.from({ length: 4 }, (_, i) =>
  track('Lead', 'lead', i, [
    clip(
      'Part',
      0,
      4096,
      Array.from({ length: 16384 }, (_, k) => note(pitches[i] + ((k >> 2) % 7), k * 0.25, 0.25)),
    ),
  ]),
)
const state = {
  p: song,
  revision: 1,
  songHarmony: true,
  progression: [0, 4, 5, 3],
  chordBeats: 4,
  t: 0,
  c: 0,
}
measure('Theory HTML, 65,536 notes after project edit', () => {
  state.revision++
  return theory(state).length
})
measure(
  'Theory HTML, 65,536 notes, toggling sevenths',
  (i) => {
    state.seventh = !!(i % 2)
    return theory(state).length
  },
  2,
)

const chords = Array.from({ length: 512 }, make)
const line = Array.from({ length: 512 }, (_, i) => note(50 + (i % 24), i * 0.125, 0.118))
measure('Assign 512 TAB notes in chords', () => assignTab(chords).notes.length, 2)
measure('Assign 512 TAB notes in sequence', () => assignTab(line).notes.length, 2)
