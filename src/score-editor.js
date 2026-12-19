import { pitchName, quant } from './music.js'
import { drumName } from './notation.js'
import { entryLengths, nearestHead, resizePoint, scorePoint, scoreEdit, writableClip } from './score-entry.js'
import { audio } from './sound.js'
import { opts } from './views.js'

let editor
export function connectScoreEditor(hooks) {
  editor = hooks
}
export function updateLength(cfg, value) {
  if (!entryLengths.some(([length]) => length === value)) return
  cfg.length = value
  while (cfg.grid < 32 && !Number.isInteger((value * cfg.grid) / 4)) cfg.grid *= 2
}
const guide = 'Click to add · Drag to move · Shift-drag to resize · Right-click to erase'
export function editorTools(s, part) {
  if (!writableClip(s)) return ''
  const { write, length, accidental } = s.score
  const toggle = `<button class="scoreWrite ${write ? 'on' : ''}" aria-pressed="${write}" data-do="scoreWrite" title="Write on the staff. ${guide}">Write</button>`
  if (!write) return toggle
  const lengths = entryLengths
    .map(
      ([beats, label]) => `<option value="${beats}" ${length === beats ? 'selected' : ''}>${label}</option>`,
    )
    .join('')
  const alter =
    part === 'kit'
      ? ''
      : `<select id="scoreAccidental" aria-label="Accidental" title="Follow the written key or set an accidental. Scale lock still applies.">${opts({ key: 'In key', '-1': '♭ Flat', 0: '♮ Natural', 1: '♯ Sharp' }, accidental)}</select>`
  return (
    toggle +
    `<select id="scoreLength" aria-label="Written note length" title="New note length. Shift-click a note to apply.">${lengths}</select>` +
    alter
  )
}

export function bindStaff(s, layout, preview) {
  const { svg, scale, paper, heads } = layout
  const clip = writableClip(s)
  const hint = paper.parentElement.querySelector('#scoreHint')
  if (!editor || !s.score.write || !clip) {
    if (s.score.scope === 'track' && !s.liveTake) hint.textContent = 'Choose Clip to write'
    svg.addEventListener('click', preview)
    return
  }
  const { edit, drag, toast, ready } = editor
  svg.classList.add('staffWrite')
  svg.setAttribute('tabindex', '0')
  const ghost = document.createElement('div')
  ghost.className = 'scoreGhost'
  ghost.hidden = true
  svg.parentElement.append(ghost)
  hint.textContent = guide
  hint.title = guide + ' · Shift-click to apply a length'
  let held = false
  const valid = () => svg.isConnected && s.score.write && ready(s) && writableClip(s) === clip
  const coords = (e) => {
    const box = svg.getBoundingClientRect()
    return { x: (e.clientX - box.left) / scale, y: (e.clientY - box.top) / scale }
  }
  function hide() {
    ghost.hidden = true
    hint.textContent = guide
    svg.classList.remove('overHead')
  }
  function show(point, pitch, beat, duration) {
    if (!point) return hide()
    ghost.hidden = false
    ghost.style.transform = `translate(${point.x * scale}px, ${point.y * scale}px) translate(-50%, -50%)`
    const name = layout.bars[0].rows[0].clef === 'percussion' ? drumName(pitch) : pitchName(pitch)
    hint.textContent =
      name +
      ' · Bar ' +
      (1 + Math.floor(beat / 4)) +
      ' · Beat ' +
      +(1 + (beat % 4)).toFixed(3) +
      ' · ' +
      +duration.toFixed(3) +
      (duration === 1 ? ' beat' : ' beats')
  }
  function commit(change) {
    if (!valid()) return
    try {
      const result = scoreEdit(s, change)
      if (!result) return
      const { selected, notes } = result
      edit(
        { add: 'Write', move: 'Move', delete: 'Erase', resize: 'Resize' }[change.op] + ' staff note',
        () => {
          clip.notes = notes
          s.n = selected
        },
      )
      if (selected >= 0) {
        document.querySelector('#rollGrid')?.revealNote?.(selected)
        const n = notes[selected]
        if (!audio.playing) audio.listen(s.p.tracks[s.t], [n.pitch], n.velocity, 0.28)
      }
    } catch (e) {
      toast(e.message)
    }
  }
  svg.addEventListener('pointerleave', () => {
    if (!held) hide()
  })
  svg.addEventListener('pointermove', (e) => {
    if (held || !valid()) return
    const p = coords(e)
    const head = nearestHead(layout, p)
    svg.classList.toggle('overHead', !!head)
    if (head) {
      const n = clip.notes[head.index]
      return show(head, n.pitch, n.start, n.duration)
    }
    const point = scorePoint(s, layout, p)
    if (point) show(point, point.pitch, point.start, Math.min(s.score.length, clip.duration - point.start))
    else hide()
  })
  svg.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    if (!valid()) return
    const head = nearestHead(layout, coords(e))
    if (head) commit({ op: 'delete', index: head.index })
  })
  // Keep Delete scoped to notes while the staff has focus, even after the last
  // head is removed. The application's global shortcut otherwise deletes a clip.
  svg.addEventListener('keydown', (e) => {
    if (e.key !== 'Delete' && e.key !== 'Backspace') return
    e.stopPropagation()
    e.preventDefault()
    if (!e.repeat && heads.some((h) => h.index === s.n)) commit({ op: 'delete', index: s.n })
  })
  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !valid()) return
    e.preventDefault()
    svg.focus({ preventScroll: true })
    const origin = coords(e)
    const head = nearestHead(layout, origin)
    const point = scorePoint(s, layout, origin)
    if (!head && !point) return
    const original = head && clip.notes[head.index]
    const notes = clip.notes
    const step = 4 / s.score.grid
    let change,
      moved = false
    held = true
    drag(
      e,
      (dx, dy, event) => {
        if (!moved && Math.hypot(dx, dy) < 3) return
        moved = true
        const anchor = head || origin
        if (head && event.shiftKey) {
          const edge = resizePoint(s, layout, head.x + dx / scale)
          if (!edge) {
            change = null
            return hide()
          }
          const duration = Math.min(clip.duration - original.start, Math.max(step, edge.end - original.start))
          change = { op: 'resize', index: head.index, duration }
          return show({ x: edge.x, y: head.y }, original.pitch, original.start, duration)
        }
        const next = scorePoint(s, layout, { x: anchor.x + dx / scale, y: anchor.y + dy / scale })
        if (!next) {
          change = null
          return hide()
        }
        if (!head) {
          change = { op: 'add', ...next }
          return show(next, next.pitch, next.start, s.score.length)
        }
        const index = head.index
        // A tie continuation may be several beats away from its original attack.
        // Drag by the change in score time, preserving timing on vertical drags.
        const delta = Math.abs(dx) < 3 ? 0 : next.start - head.hit.beat
        const start = delta ? Math.max(0, quant(original.start, step) + delta) : original.start
        const pitch = Math.abs(dy) < 2 ? original.pitch : next.pitch
        change = { op: 'move', index, pitch, start }
        show({ x: next.x, y: pitch === original.pitch ? head.y : next.y }, pitch, start, original.duration)
      },
      (up) => {
        held = false
        hide()
        if (up.type !== 'pointerup' || !valid() || clip.notes !== notes) return
        if (moved) {
          if (change) commit(change)
        } else if (!head) commit({ op: 'add', ...point })
        else if (e.shiftKey) commit({ op: 'resize', index: head.index, duration: s.score.length })
        else preview(e)
      },
      true,
    )
  })
}
