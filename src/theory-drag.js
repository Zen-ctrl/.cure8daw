import { chord, clip, note, pitchName, scales, track } from './music.js'
import { voicedChords } from './progression-aid.js'
import { analyzeChord } from './harmony.js'
import { transferBeat } from './snapping.js'
import { timeLabel } from './arrangement.js'

// Build a detached clipboard-compatible MIDI part. A borrowed key is only
// a source of pitches. Dragging never changes the key or the chord sequence.
export function theoryItem(state, token) {
  const { p, chordBeats, seventh, progression } = state
  if (![1, 2, 4, 8].includes(chordBeats)) throw Error('Choose a chord length first.')
  const invalid = () => {
    throw Error('Choose a chord or load a progression first.')
  }
  function degree(i) {
    if (!Number.isInteger(i) || i < 0 || i >= scales[p.scale].length) return invalid()
    return chord(p, i, seventh)
  }
  let chords
  if (/^key:(?:[0-9]|1[01]):[01]$/.test(token)) {
    const [, root, minor] = token.split(':')
    chords = [chord({ root: Number(root), scale: minor === '1' ? 'Minor' : 'Major' }, 0)]
  } else if (/^chord:\d$/.test(token)) chords = [degree(Number(token.slice(6)))]
  else if (/^sequence:\d{1,2}$/.test(token) || token === 'progression') {
    if (
      !progression.length ||
      progression.length > 16 ||
      progression.some((d) => !Number.isInteger(d) || d < 0 || d >= scales[p.scale].length)
    )
      return invalid()
    chords = voicedChords(state)
    if (token !== 'progression') {
      const selected = chords[Number(token.slice(9))]
      if (!selected) return invalid()
      chords = [selected]
    }
  } else if (/^detected:\d{1,3}(,\d{1,3}){2,127}$/.test(token)) {
    const pitches = token.slice(9).split(',').map(Number)
    if (pitches.some((n) => n > 127)) return invalid()
    chords = [{ label: analyzeChord(p, pitches)?.label || pitches.map(pitchName).join(' '), pitches }]
  } else return invalid()
  const notes = chords.flatMap(({ pitches }, i) =>
    pitches.map((n) => note(n, i * chordBeats, chordBeats, 0.65)),
  )
  const title = chords
    .map((c) => c.label)
    .join(' · ')
    .slice(0, 160)
  const part = clip(title, 0, chordBeats * chords.length, notes)
  return { source: track('Chords', 'piano', p.tracks.length, [part]), keys: [], whole: false, bpm: p.bpm }
}

// Match workspace.paste's overlap rule when drawing the preview. A pitched
// chord on a kit would trigger unrelated drum samples, so use a piano there.
export function theoryLanding(item, state, index, rawBeat, alt = false) {
  if (!Number.isFinite(rawBeat) || !(state.grid > 0)) throw Error('Choose a position on the timeline.')
  const beat = transferBeat(rawBeat, state, index, item.source.clips[0], item.bpm, alt)
  const end = beat + item.source.clips[0].duration
  const lane = state.p.tracks[index]
  if (
    !lane ||
    lane.frozen ||
    ['drums', 'audio'].includes(lane.instrument) ||
    lane.clips.some((c) => beat < c.start + c.duration - 1e-9 && c.start < end - 1e-9)
  )
    index = -1
  return { index, beat }
}

function destinationAt(event, workspace, item) {
  const el = document.elementFromPoint(event.clientX, event.clientY)
  if (!el) return
  const tab = el.closest('[data-project]')
  if (tab) {
    const target = workspace.tabs.find((t) => t.id === tab.dataset.project)
    if (target) return { target, index: -1, highlight: tab }
    return
  }
  const panel = el.closest('#arrange,#peerArrange')
  if (!panel || el.closest('.corner,.controls')) return
  const target = panel.id === 'peerArrange' ? workspace.peer : workspace.active
  if (!target) return
  const row = el.closest('.lane')
  const grid = panel.querySelector('#ticks,#peerTicks').getBoundingClientRect()
  const { px } = target.state
  const x = event.clientX - grid.left
  if (x < 0 || !(px > 0)) return
  const placement = theoryLanding(
    item,
    target.state,
    row ? Number(row.dataset.track) : -1,
    x / px,
    event.altKey,
  )
  const rect = row?.getBoundingClientRect() || grid
  const left = grid.left + placement.beat * px
  const width = Math.min(px * item.source.clips[0].duration, panel.getBoundingClientRect().right - left)
  return {
    target,
    ...placement,
    highlight: row || panel,
    span: { left, width: Math.max(2, width), top: rect.top + 2, height: rect.height - 4 },
  }
}

function dropPreview(item) {
  const ghost = document.createElement('div'),
    span = document.createElement('div')
  ghost.id = 'theoryGhost'
  ghost.className = 'cut'
  span.id = 'theorySpan'
  document.body.append(ghost, span)
  let current
  const title = item.source.clips[0].name
  function move(e, d) {
    if (current !== d?.highlight) {
      current?.classList.remove('theoryOver')
      current = d?.highlight
      current?.classList.add('theoryOver')
    }
    span.hidden = !d?.span
    if (d?.span) {
      const { left, top, width, height } = d.span
      span.style.cssText = `left:${left}px;top:${top}px;width:${width}px;height:${height}px`
    }
    const name = d?.target.state.p.tracks[d.index]?.name || 'New piano'
    const position = d?.span ? timeLabel(d.beat) : d?.target.state.p.name
    ghost.textContent = d ? join([position, name, title]) : 'Drag to a track or project tab'
    ghost.style.left = Math.max(6, Math.min(innerWidth - 310, e.clientX + 12)) + 'px'
    ghost.style.top = Math.max(6, e.clientY - 35) + 'px'
  }
  const join = (parts) => parts.join('  ·  ')
  function remove() {
    current?.classList.remove('theoryOver')
    ghost.remove()
    span.remove()
  }
  return { move, remove }
}

// Capture only the click synthesized at the end of a drag. An ordinary
// pointer click or a keyboard activation still uses the normal data-do action.
function skipDragClick(source) {
  const controller = new AbortController()
  const options = { signal: controller.signal, capture: true }
  window.addEventListener(
    'click',
    (e) => {
      if (e.detail && source.contains(e.target)) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
      controller.abort()
    },
    options,
  )
  window.addEventListener('pointerdown', () => controller.abort(), options)
}
export function installTheoryDrag({ getState, workspace, ready, insert, toast }) {
  let pending
  function down(initial) {
    const source = initial.target.closest('.theory [data-theory]')
    if (!source || source.disabled || initial.button !== 0 || pending || !ready()) return
    const state = getState()
    const controller = new AbortController()
    const options = { signal: controller.signal, capture: true }
    let item, preview
    function clear() {
      controller.abort()
      preview?.remove()
      source.classList.remove('lifting')
      pending = null
    }
    function valid() {
      return source.isConnected && getState() === state && ready()
    }
    function move(e) {
      if (e.pointerId !== initial.pointerId) return
      if (!valid()) return clear()
      try {
        if (!item) {
          if (Math.hypot(e.clientX - initial.clientX, e.clientY - initial.clientY) < 5) return
          skipDragClick(source)
          item = theoryItem(state, source.dataset.theory)
          preview = dropPreview(item)
          source.classList.add('lifting')
        }
        preview.move(e, destinationAt(e, workspace, item))
      } catch (error) {
        clear()
        toast(error.message)
      }
    }
    function end(e) {
      if (e.pointerId !== initial.pointerId) return
      clear()
      if (!item || e.type !== 'pointerup' || !valid()) return
      try {
        const d = destinationAt(e, workspace, item)
        if (d) insert({ item, target: d.target, index: d.index, beat: d.beat, alt: e.altKey })
      } catch (error) {
        toast(error.message)
      }
    }
    pending = clear
    if (initial.isTrusted) source.setPointerCapture(initial.pointerId)
    window.addEventListener('pointermove', move, options)
    window.addEventListener('pointerup', end, options)
    window.addEventListener('pointercancel', end, options)
    window.addEventListener('blur', clear, options)
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopImmediatePropagation()
          clear()
        }
      },
      options,
    )
  }
  document.addEventListener('pointerdown', down)
  return () => {
    pending?.()
    document.removeEventListener('pointerdown', down)
  }
}
