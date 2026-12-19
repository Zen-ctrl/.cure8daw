import { keys, chord, spell, scales } from './music.js'
import { analyzeClip, analyzeArrangement, progression } from './harmony.js'
import { btn, icon, opts, escape as esc } from './views.js'
import { aidOverview } from './theory-aids.js'
export const progressions = [
  [0, 5, 2, 6],
  [0, 4, 5, 3],
  [1, 4, 0],
  [0, 3, 4, 0],
  [0, 6, 5, 4],
  [0, 5, 1, 4],
  [0, 4, 5, 2, 3, 0, 3, 4],
]
// A chord palette edit does not alter the source MIDI. Cache one analysis
// per open project, invalidating on undo, selection, or any project edit.
const analyses = new WeakMap()
function detectedHarmony(s) {
  const { p, revision, songHarmony: song } = s
  const focus = song ? p : p.tracks[s.t]?.clips[s.c]
  const old = analyses.get(p)
  if (old && old.revision === revision && old.focus === focus) return old
  const events = song ? analyzeArrangement(p) : analyzeClip(p, s.t, s.c)
  const changes = events.filter((ch, i) => !i || events[i - 1].label !== ch.label)
  const result = { revision, focus, detected: changes.slice(0, 129), label: progression(p, changes).label }
  if (Number.isSafeInteger(revision)) analyses.set(p, result)
  return result
}
const presetNames = ['Minor pop', 'Pop', 'Jazz', 'Blues', 'Descending', 'Turnaround', 'Canon']
function fifths(p, count) {
  const minor = p.scale.toLowerCase().includes('minor')
  const ring = (inside = false) =>
    keys
      .map((_, j) => {
        const root = (j * 7 + (inside ? 9 : 0)) % 12
        const mode = inside ? 'Minor' : 'Major'
        const name = spell({ root, scale: mode }, root)
        const key = 'key:' + root + ':' + Number(inside)
        const on = p.root === root && minor === inside
        const angle = (j * Math.PI) / 6,
          r = inside ? 30.5 : 43
        const title = `Click to set ${name} ${mode.toLowerCase()}. Drag its triad to a track.`
        return `<button class="${inside ? 'rel' : ''} ${on ? 'on' : ''}" style="left:${50 + Math.sin(angle) * r}%;top:${50 - Math.cos(angle) * r}%" data-do="${key}" data-theory="${key}" title="${title}" aria-pressed="${on}">${name}${inside ? 'm' : ''}</button>`
      })
      .join('')
  const sector = ((p.root + (minor ? 3 : 0)) * 7) % 12
  const center = count ? 'Drag all' : 'Tonic'
  const title = count
    ? 'Click to preview the progression. Drag all chords to a track.'
    : 'Click to preview the tonic. Drag it to a track.'
  return `<div class="circlePanel">
    <div class="wheel" style="--sector:${sector * 30 - 15}deg">${ring()}${ring(true)}
      <button class="hub" data-do="${count ? 'listenChords' : 'preview:0'}" data-theory="${count ? 'progression' : 'chord:0'}" title="${title}">
        <strong>${spell(p, p.root)}${minor ? 'm' : ''}</strong>
        <span>${icon('GripVertical')}${center}</span>
      </button>
    </div>
    <div class="row"><b>Circle of fifths</b>${btn('liveFifths', 'Orbit', 'Show the live circle of fifths', 'Live')}</div>
    <div class="muted">Click a key to set it. Drag a triad to a track.</div>
  </div>`
}

export function theory(s) {
  const p = s.p
  const palette = scales[p.scale].map((_, i) => chord(p, i, s.seventh))
  const examples = { '': 'Choose a preset…' }
  progressions.forEach((seq, i) => {
    if (seq.every((n) => palette[n]))
      examples['seq' + i] = presetNames[i] + '  ·  ' + seq.map((n) => palette[n].roman).join(' – ')
  })
  const { detected, label } = s.aidHarmony ? { detected: [], label: '' } : detectedHarmony(s)
  const seq = s.progression.map((i) => chord(p, i, s.seventh))
  const unavailable = seq.length ? '' : 'disabled'
  return `<div class="theory">${fifths(p, seq.length)}
  <section>
   <div class="row scaleTools"><strong>Key & scale</strong>
   <select id="root" title="Root note" aria-label="Root note">${opts(
     keys.map((_, root) => spell({ root, scale: p.scale }, root)),
     p.root,
   )}</select>
   <select id="scale" title="Mode or scale" aria-label="Mode or scale">${opts(Object.fromEntries(Object.keys(scales).map((k) => [k, k])), p.scale)}</select>${btn('scaleplay', 'Play', 'Audition scale', 'Play scale')}${s.aidHarmony ? '' : btn('snapscale', 'Magnet', 'Guide new MIDI notes and keyboard input', 'Scale lock', s.snap ? 'on lockScale' : 'lockScale')}
   <span class="push"></span>${btn('aidOverview', 'Lightbulb', 'Switch between the full chord palette and theory aids', s.aidHarmony ? 'Chord palette' : 'Theory aids', s.aidHarmony ? 'on' : '')}<button data-do="seventh" class="seventhToggle" aria-pressed="${!!s.seventh}" title="Add a seventh to the chords below">Sevenths</button></div>
   ${
     s.aidHarmony
       ? aidOverview(s)
       : `<div class="harmonyStrip degrees">${palette.map((ch, i) => `<button class="chord" data-do="chord:${i}" data-theory="chord:${i}" title="Click to hear and append ${esc(ch.label)}. Drag to a track."><span>${ch.roman}</span><b>${esc(ch.label)}</b><small>${ch.pitches.map((n) => spell(p, n)).join(' ')}</small></button>`).join('')}</div>
   <div class="theoryHint">${icon('GripVertical')}Click a chord to build a progression or drag it to the timeline.</div>`
   }
   <div class="row sequenceTools"><strong>Progression</strong><select id="progressionPreset" title="Replace the chord sequence" aria-label="Progression preset">${opts(examples, '')}</select>
   <select id="chordBeats" title="Duration per chord" aria-label="Duration per chord">${opts({ 1: '1 beat', 2: '2 beats', 4: '1 bar', 8: '2 bars' }, s.chordBeats)}</select>
   <span class="push"></span><span class="muted seqCount">${seq.length} / 16</span>${btn('clearChords', null, 'Empty the sequence', 'Clear') + btn('backChord', 'Undo2', 'Remove last chord')}</div>
   <div class="harmonyStrip sequence">${seq.length ? seq.map((ch, i) => `<button title="Click to remove chord ${i + 1}. Drag to a track." data-do="omitChord:${i}" data-theory="sequence:${i}"><span>${ch.roman}</span>${esc(ch.label)}${icon('X')}</button>`).join('') : 'Choose chords above or load a preset.'}</div>
   <div class="row sequenceActions">
     <button data-do="listenChords" title="Hear the sequence at project tempo" ${unavailable}>${icon('Play')}Preview</button>
     <button class="primary" data-theory="progression" data-do="progression" title="Click to insert at the current bar. Drag to choose a track and beat." ${unavailable}>${icon('GripVertical')}Insert progression</button>
     ${btn('newmelody', 'WandSparkles', 'Write a melody over the chosen chords', 'Add melody')}
   </div>
   <div class="row inference"><strong>From MIDI</strong><div class="group">${btn('readChords:clip', null, 'Use audible notes in this clip', 'Clip', s.songHarmony ? '' : 'on') + btn('readChords:song', null, 'Use audible MIDI tracks', 'Song', s.songHarmony ? 'on' : '')}</div>
   <span class="muted cut">${esc(label || (detected.length ? 'Estimated chords' : 'Try a clip with sustained chords or choose Song.'))}</span></div>
   <div class="harmonyStrip detected" role="group" aria-label="Chords detected from MIDI">${detected
     .slice(0, 128)
     .map((ch) => {
       const pitches = ch.pitches.join(',')
       const position = `bar ${Math.floor(ch.start / 4) + 1}, beat ${+((ch.start % 4) + 1).toFixed(2)}`
       return `<button data-do="hearMidi:${pitches}" data-theory="detected:${pitches}" aria-label="${esc(ch.roman)} ${esc(ch.label)}, ${position}" title="Audition ${position}. Drag to a track."><span>${esc(ch.roman)}</span><b>${esc(ch.label)}</b></button>`
     })
     .join('')}${detected.length > 128 ? '<small>First 128 changes</small>' : ''}</div>
  </section></div>`
}
