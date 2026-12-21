import {
  pick,
  selection,
  selectAll,
  extend,
  boxHits,
  previewMove,
  shiftGroup,
  notePitch,
  removeGroup,
} from './selection.js'
import { guide, hideGuide } from './arrangement.js'
import { keyHint } from './key-hints.js'

const q = (sel) => document.querySelector(sel)
const list = (sel) => document.querySelectorAll(sel)
const current = (s) => s.p.tracks[s.t]?.clips[s.c]
const toggle = (e) => e.ctrlKey || e.metaKey
export function showSelection(s) {
  const button = q('#pickButton')
  if (!button) return
  const group = selection(s)
  button.textContent = group
    ? group.items.size + ' ' + (group.items.size === 1 ? group.kind.slice(0, -1) : group.kind)
    : 'Select'
  button.classList.toggle('hasPick', !!group)
  button.title = keyHint('Selection tools · Ctrl+A for all · Ctrl+Shift+A for this track')
}
function paint(s) {
  const clips = selection(s, 'clips')?.items,
    notes = selection(s, 'notes')?.items
  for (const b of list('#arrange .block')) {
    const i = +b.closest('.lane').dataset.track,
      j = +b.dataset.c
    b.classList.toggle('chosen', clips ? clips.has(s.p.tracks[i]?.clips[j]) : s.t === i && s.c === j)
  }
  for (const el of list('#notes .note:not(.ghost)')) {
    const i = +el.dataset.n
    el.classList.toggle('sel', notes ? notes.has(current(s)?.notes[i]) : s.n === i)
  }
  showSelection(s)
}

export function selectionControls({ get, drag, edit, redraw, toast, pop, workspace, detail, sidebar }) {
  function menu(button) {
    const s = get(),
      group = selection(s)
    pop(button, [
      ['select:track', 'ListMusic', '', keyHint('All clips on track   Ctrl+Shift+A')],
      ['select:clips', 'Layers2', '', 'All clips in project'],
      ...(current(s)?.notes.length ? [['select:notes', 'Piano', '', 'All notes in clip']] : []),
      ...(group
        ? [
            null,
            ['copy', 'Copy', '', 'Copy selection'],
            ['duplicate', 'Copy', '', 'Duplicate selection'],
            ['del', 'Trash2', '', 'Delete selection'],
            ['select:clear', 'X', '', 'Clear selection   Esc'],
          ]
        : []),
      null,
      ['manual:selection-start', 'BookOpen', '', 'Selection guide'],
    ])
  }
  function all(scope) {
    const s = get()
    if (scope === 'clear') {
      if (!s.pick) return
      pick(s, s.pick.kind, [])
    } else {
      if (scope === 'notes' && !current(s)?.notes.length) return toast('Choose a MIDI clip with notes first.')
      if (scope === 'notes' && !q('#rollGrid')) {
        s.tab = 'Clip'
        document.body.classList.remove('fold')
      }
      if (!selectAll(s, scope)) toast('No ' + (scope === 'notes' ? 'notes' : 'clips') + ' here.')
    }
    redraw(true)
  }
  function command(action) {
    const s = get()
    const note = current(s)?.notes[s.n]
    if (action === 'duplicate' && !selection(s) && s.pickFocus === 'notes' && note && q('#rollGrid'))
      pick(s, 'notes', [note])
    const group = selection(s)
    if (!group || !['del', 'duplicate'].includes(action)) return false
    const deleting = action === 'del'
    const label = (deleting ? 'Delete ' : 'Duplicate ') + group.items.size + ' ' + group.kind
    edit(label, () => (deleting ? removeGroup(s, group) : shiftGroup(s, group, { duplicate: true })))
    if (!deleting) {
      if (group.kind === 'notes') q('#rollGrid')?.revealNote?.(s.n)
      else q('#arrange')?.revealTrack?.(s.t, s.c)
    }
    return true
  }
  function item(e, kind, hit) {
    const s = get()
    s.pickFocus = kind
    if (toggle(e) || e.shiftKey) {
      e.preventDefault()
      extend(s, kind, hit, e.shiftKey, toggle(e))
      paint(s)
      detail(s, true)
      sidebar()
      return true
    }
    const group = selection(s, kind)
    if (!group?.items.has(hit) || group.items.size < 2 || e.target.closest('.resize,[data-fade]')) {
      s.pick = null
      paint(s)
      return false
    }
    e.preventDefault()
    const midi = kind === 'notes'
    let plan
    try {
      plan = previewMove(s, group, hit)
    } catch (err) {
      toast(err.message)
      return true
    }
    const mounted = Array.from(list(midi ? '#notes .note.sel:not(.ghost)' : '#arrange .block.chosen'))
    const notes = midi ? current(s).notes : null
    let change
    drag(
      e,
      (dx, dy, f) => {
        if (!change && Math.abs(dx) + Math.abs(dy) < 4) return
        change = plan(dx, dy, f.altKey)
        for (const el of mounted) {
          const n = midi ? notes[+el.dataset.n] : null
          const y = midi ? (n.pitch - notePitch(s, n, change.pitch)) * s.nh : 0
          el.style.transform = 'translate(' + change.delta * change.px + 'px,' + y + 'px)'
        }
        if (!midi && workspace().hint(f)) return hideGuide()
        const text =
          group.items.size +
          ' ' +
          kind +
          ' · ' +
          (change.delta > 0 ? '+' : '') +
          Number(change.delta.toFixed(3)) +
          ' beats'
        guide(f, text, f.clientX, f.clientY, 1)
      },
      (up) => {
        hideGuide()
        for (const el of mounted) el.style.removeProperty('transform')
        if (up.type === 'pointercancel') return
        if (!midi && change && workspace().drop(up, () => workspace().selection())) return
        if (!change) {
          pick(s, kind, [hit])
          if (!midi) s.pick = null
          paint(s)
          detail(s, true)
          sidebar()
          return
        }
        if (!change.delta && !change.pitch) return
        try {
          edit('Move ' + group.items.size + ' ' + kind, () =>
            shiftGroup(s, group, { ...change, layer: up.shiftKey }),
          )
        } catch (err) {
          toast(err.message)
          redraw(true)
        }
      },
      true,
    )
    return true
  }

  function box(e, kind, grid) {
    e.preventDefault()
    const s = get(),
      midi = kind === 'notes'
    const scroller = q(midi ? '#notes' : '#arrange')
    const sheet = midi ? grid : q('#song')
    const rowHeight = midi ? s.nh : grid.getBoundingClientRect().height
    const old = { t: s.t, c: s.c, n: s.n, pick: s.pick, pickFocus: s.pickFocus }
    const base = toggle(e) || e.shiftKey ? selection(s, kind)?.items : null
    const at = (x, y) => {
      const rect = sheet.getBoundingClientRect()
      const left = midi ? rect.left + 47 : q('#ticks').getBoundingClientRect().left
      return [(x - left) / (midi ? s.rpx : s.px), (y - rect.top - (midi ? 0 : 36)) / rowHeight]
    }
    const origin = at(e.clientX, e.clientY)
    let rect, frame, last
    function show(f) {
      const bounds = scroller.getBoundingClientRect()
      const x = Math.max(bounds.left, Math.min(f.clientX, bounds.right))
      const y = Math.max(bounds.top, Math.min(f.clientY, bounds.bottom))
      const pos = at(x, y)
      const a = x + (origin[0] - pos[0]) * (midi ? s.rpx : s.px)
      const b = y + (origin[1] - pos[1]) * rowHeight
      const x1 = Math.max(bounds.left, Math.min(a, x)),
        y1 = Math.max(bounds.top, Math.min(b, y))
      Object.assign(rect.style, {
        left: x1 + 'px',
        top: y1 + 'px',
        width: Math.max(1, Math.min(bounds.right, Math.max(a, x)) - x1) + 'px',
        height: Math.max(1, Math.min(bounds.bottom, Math.max(b, y)) - y1) + 'px',
      })
      const hits = boxHits(s, kind, ...origin, ...pos)
      const set = new Set(base)
      for (const h of hits) set.add(h)
      pick(s, kind, set, null, hits.at(-1))
      paint(s)
    }
    function tick() {
      frame = 0
      if (!rect) return
      const r = scroller.getBoundingClientRect()
      const step = (pos, lo, hi) => (pos < lo + 9 ? -14 : pos > hi - 9 ? 14 : 0)
      const dx = step(
        last.clientX,
        r.left + (midi ? 47 : parseFloat(getComputedStyle(scroller).getPropertyValue('--lane'))),
        r.right,
      )
      const dy = step(last.clientY, r.top + (midi ? 0 : 36), r.bottom)
      const { scrollLeft, scrollTop } = scroller
      if (dx || dy) scroller.scrollBy(dx, dy)
      show(last)
      if (scrollLeft !== scroller.scrollLeft || scrollTop !== scroller.scrollTop)
        frame = requestAnimationFrame(tick)
    }
    drag(
      e,
      (dx, dy, f) => {
        if (!rect) {
          if (Math.abs(dx) + Math.abs(dy) < 4) return
          rect = document.createElement('div')
          rect.id = 'selectBox'
          document.body.append(rect)
        }
        last = f
        if (!frame) frame = requestAnimationFrame(tick)
      },
      (up) => {
        cancelAnimationFrame(frame)
        if (up.type === 'pointercancel') Object.assign(s, old)
        else if (rect) show(up)
        else if (!base) {
          if (!midi) s.t = +grid.closest('.lane').dataset.track
          pick(s, kind, [])
        }
        rect?.remove()
        rect = null
        if (!midi && !last && !base) s.pickFocus = 'track'
        paint(s)
        if (!midi) detail(s)
        else if (s.tab === 'Score' || s.showAids) detail(s, true)
        sidebar()
      },
      true,
    )
  }
  return { all, menu, item, box, command, paint }
}
