import { $, icon, escape as esc, arrange } from './views.js'
import { audio, media } from './sound.js'
import { clamp } from './music.js'
import { capture, destination } from './transfers.js'
import { selection as selectedGroup, captureGroup, groupDestination } from './selection.js'
import { showLanding, snapBeat, transferBeat, transferDuration } from './snapping.js'
import { timeLabel } from './arrangement.js'
import { keyHint } from './key-hints.js'
const api = window.studio
const tab = (id, state) => ({ id, state, undo: [], redo: [], chat: [], prompt: '', scroll: [0, 0], beat: 0 })
const pos = (el) => (el ? [el.scrollLeft, el.scrollTop] : [0, 0])
const tint = (t) => t.state.p.tracks[t.state.t]?.color || '#a2a39e'
const sweep = (removed) => removed.forEach((id) => media.delete(id))
export function createWorkspace(state, hooks) {
  let active = tab('home', state),
    peer = null,
    right = false,
    clipboard
  const tabs = [active]
  const strip = $('#projectStrip'),
    panes = $('#panes')
  const byId = (id) => tabs.find((t) => t.id === id)
  let rendered
  function names() {
    // Avoid replacing the tab strip during every drag and note change.
    const signature = JSON.stringify([
      active.id,
      peer?.id,
      clipboard && (clipboard.label || (clipboard.whole ? clipboard.source.name : clipboard.source.clips[0].name)),
      tabs.map((t) => [t.id, t.state.p.name, t.state.p.bpm, t.state.dirty, tint(t)]),
    ])
    if (rendered === signature) return
    rendered = signature
    if (api.browser) document.title = active.state.p.name + ' · CURE8 Studio'
    const old = strip.scrollLeft
    strip.innerHTML = tabs
      .map(
        (
          t,
        ) => `<div class="projectTab ${t === active ? 'selected' : peer === t ? 'paired' : ''}" data-project="${t.id}" draggable="true">
    <button role="tab" aria-selected="${t === active}" data-do="focus:${t.id}" title="${esc(t.state.p.name)}${t.state.dirty ? ' · Unsaved' : ''}"><span style="color:${tint(t)}">${icon('AudioLines')}</span><span class="cut">${esc(t.state.p.name)}</span>${t.state.dirty ? '<em></em>' : ''}</button>
    <button data-do="closeDoc:${t.id}" title="${api.browser ? 'Close project tab' : 'Close tab · ' + keyHint('Ctrl+W')}">${icon('X')}</button></div>`,
      )
      .join('')
    strip.scrollLeft = old
    $('#pairButton').classList.toggle('on', !!peer)
    $('#pairButton').innerHTML = icon('PanelLeft') + (peer ? 'Single view' : 'Split view')
    $('#labButton').innerHTML = api.browser ? icon('FolderOpen') + 'Open' : icon('Waves') + 'Stems & MIDI'
    $('#pasteProject').hidden = !clipboard
    if (clipboard)
      $('#pasteProject').innerHTML =
        icon('Copy') +
        '<span class="cut">Paste ' +
        esc(clipboard.label || (clipboard.whole ? clipboard.source.name : clipboard.source.clips[0].name)) +
        '</span>'
    $('#focusName').innerHTML =
      icon('PencilLine') +
      '<b class="cut">' +
      esc(active.state.p.name) +
      '</b><span class="push"></span>' +
      active.state.p.bpm +
      ' BPM'
    if (peer)
      $('#peerName').innerHTML =
        `<button data-do="focusPeer" title="Activate this project">${icon('ArrowLeftRight')}</button><b class="cut">${esc(peer.state.p.name)}</b><span class="push"></span>${peer.state.p.bpm} BPM<button data-do="pair" title="Leave split view">${icon('X')}</button>`
  }
  function rememberPosition() {
    active.scroll = pos($('#arrange'))
    active.roll = pos($('#notes'))
    active.prompt = $('#prompt').value
    active.fold = document.body.classList.contains('fold')
    active.loop = audio.loop
    active.metro = audio.metro
    if (peer) peer.scroll = pos($('#peerArrange'))
  }
  function paint(restore = false) {
    panes.classList.toggle('pair', !!peer)
    panes.classList.toggle('right', right && !!peer)
    $('#peerPane').hidden = $('#pairSplit').hidden = !peer
    names()
    if (restore) {
      $('#prompt').value = active.prompt
      document.body.classList.toggle('fold', !!active.fold)
      audio.beat = active.beat
      audio.loop = !!active.loop
      audio.metro = !!active.metro
    }
    hooks.redraw()
    arrange(peer?.state, true)
    if (peer) $('#peerArrange').scrollTo(...peer.scroll)
    $('#arrange').scrollTo(...active.scroll)
    $('#arrange').onscroll?.()
    $('#peerArrange').onscroll?.()
    if (active.roll && $('#notes')) {
      $('#notes').scrollTo(...active.roll)
      $('#notes').onscroll?.()
    }
    strip.querySelector('.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  function focus(target) {
    if (!target || target === active) return
    rememberPosition()
    audio.stop()
    active.beat = active.state.parkedBeat = audio.beat
    hooks.park(active)
    if (peer === target) {
      peer = active
      right = !right
    }
    active = target
    hooks.activate(active)
    paint(true)
  }
  function add(id, state) {
    const t = tab(id, state)
    tabs.push(t)
    focus(t)
  }
  function pair(id) {
    rememberPosition()
    if (peer && !id) {
      peer = null
      right = false
    } else {
      peer = (id && byId(id)) || tabs[(tabs.indexOf(active) + 1) % tabs.length]
      if (!peer || peer === active) {
        peer = null
        throw Error('Open another project to compare.')
      }
      right = false
    }
    paint()
  }
  async function close(id) {
    const t = byId(id || active.id)
    if (!t) return
    let removed = await api.closeDoc(t.id)
    if (removed === 'save') {
      if (!(await api.save(t.state.p, false, t.id))) return
      t.state.dirty = false
      removed = await api.closeDoc(t.id)
    }
    if (!Array.isArray(removed)) return
    clearTimeout(t.saveTimer)
    t.closed = true
    const i = tabs.indexOf(t)
    if (t === active) {
      if (tabs.length === 1) await hooks.blank()
      else focus(peer || tabs[i + 1] || tabs[i - 1])
    }
    tabs.splice(i, 1)
    sweep(removed)
    if (t === peer) {
      rememberPosition()
      peer = null
      right = false
      paint()
    }
    names()
  }
  function selection(whole = false) {
    const { p, t, c } = active.state
    if (!whole && selectedGroup(active.state)) return captureGroup(active.state)
    return capture(p, t, c, whole || c < 0)
  }
  function copy(whole = false) {
    clipboard = selection(whole)
    api.share('clipboard', clipboard.keys).then(sweep).catch(hooks.fail)
    names()
    hooks.toast(
      'Copied ' +
        (clipboard.label || (clipboard.whole ? 'track · ' + clipboard.source.name : 'clip · ' + clipboard.source.clips[0].name)),
    )
  }
  function paste(item = clipboard, target = active, index, beat, alt = false) {
    if (!item) throw Error('Copy a clip or track first.')
    const state = target.state
    // Explicit positions come from the drag preview, including any Alt bypass.
    // A plain paste or tab drop instead aligns to the target's playhead.
    if (beat == null && !item.whole) {
      const at = target === active ? audio.now() : target.beat
      beat = transferBeat(at, state, index ?? state.t, item.source.clips[0], item.bpm, alt)
    }
    const placement = item.rows ? groupDestination(state, item, index ?? state.t, beat) : destination(state.p, item, index ?? state.t, beat)
    if (target !== active) focus(target)
    api.share(target.id, item.keys).catch(hooks.fail)
    hooks.insert(placement, item.label ? 'Paste '+item.label : item.whole ? 'Paste track' : 'Paste clip')
    $('#arrange').revealTrack(state.t, state.c)
  }
  function findDrop(e, fromPeer, clip) {
    const el = document.elementFromPoint(e.clientX, e.clientY)
    const project = el?.closest('[data-project]')
    if (project) {
      const t = byId(project.dataset.project)
      if (t && t !== (fromPeer ? peer : active)) return { el: project, target: t, index: -1 }
    }
    const other = fromPeer ? active : peer
    if (!other) return
    const dest = el?.closest(fromPeer ? '#focusPane' : '#peerPane')
    if (!dest) return
    const row = el.closest('.lane'),
      index = row ? +row.dataset.track : -1,
      panel = el.closest('#arrange,#peerArrange'),
      grid = panel?.querySelector('#ticks,#peerTicks')
    const x = grid ? e.clientX - grid.getBoundingClientRect().left : -1
    const source = (fromPeer ? peer : active).state
    clip ??= source.p.tracks[source.t]?.clips[source.c]
    const beat =
      x >= 0 && clip
        ? transferBeat(x / other.state.px, other.state, index, clip, source.p.bpm, e.altKey)
        : undefined
    return {
      el: row || dest,
      target: other,
      index,
      beat,
      panel,
      row,
      duration: clip && transferDuration(other.state, clip, source.p.bpm),
    }
  }
  function clear() {
    $('.dropTarget')?.classList.remove('dropTarget')
    $('#transferGhost')?.remove()
    $('#transferLanding')?.remove()
  }
  function hint(e, fromPeer = false, clip) {
    const dest = findDrop(e, fromPeer, clip)
    $('.dropTarget')?.classList.remove('dropTarget')
    if (!dest && !fromPeer) {
      clear()
      return false
    }
    const ghost = $('#transferGhost') || document.createElement('div')
    ghost.id = 'transferGhost'
    ghost.className = 'cut'
    ghost.textContent = dest ? 'Copy to ' + dest.target.state.p.name : 'Drop on the other arrangement'
    if (dest?.beat != null) {
      showLanding('transferLanding', dest.panel, dest.row, dest.target.state, dest.beat, {
        duration: dest.duration,
      })
      ghost.textContent = timeLabel(dest.beat) + ' · ' + ghost.textContent
    } else $('#transferLanding')?.remove()
    ghost.style.left = clamp(e.clientX + 12, 0, innerWidth - 280) + 'px'
    ghost.style.top = Math.max(2, e.clientY - 32) + 'px'
    document.body.append(ghost)
    dest?.el.classList.add('dropTarget')
    return !!dest
  }
  function drop(e, item, fromPeer = false, clip) {
    clear()
    if (e.type === 'pointercancel') return false
    const dest = findDrop(e, fromPeer, clip)
    if (!dest) return false
    try {
      paste(item(), dest.target, dest.index, dest.beat, e.altKey)
    } catch (err) {
      hooks.fail(err)
      hooks.redraw()
    }
    return true
  }
  function peerDown(e) {
    if (!peer) return
    const b = e.target.closest('.block'),
      lane = e.target.closest('.lane')
    if (e.target.closest('button')) return
    if (b) {
      e.preventDefault()
      const from = peer.state,
        ti = +lane.dataset.track,
        ci = +b.dataset.c,
        laneTrack = from.p.tracks[ti],
        selected = laneTrack.clips[ci],
        // A frozen track transfers as editable MIDI in the target's tempo.
        clip = laneTrack.frozen ? { duration: selected.duration } : selected
      let moved = false
      return hooks.drag(
        e,
        (dx, dy, f) => {
          if (Math.abs(dx) + Math.abs(dy) > 4) moved = true
          if (moved) hint(f, true, clip)
        },
        (f) => {
          if (moved) return drop(f, () => capture(from.p, ti, ci), true, clip)
          if (f.type !== 'pointercancel') {
            focus(peer)
            hooks.select(ti, ci)
            hooks.redraw()
          }
        },
        true,
      )
    }
    const ticks = e.target.closest('#peerTicks')
    const at = ticks ? (e.clientX - ticks.getBoundingClientRect().left) / peer.state.px : null
    focus(peer)
    if (lane) hooks.select(+lane.dataset.track, -1)
    if (at != null)
      audio.beat = snapBeat(at, active.state, {
        alt: e.altKey,
        edges: active.state.p.tracks[active.state.t]?.clips,
      })
    if (lane || ticks) hooks.redraw()
  }
  function resize(e) {
    const rect = panes.getBoundingClientRect()
    hooks.drag(
      e,
      (_, __, f) =>
        panes.style.setProperty('--size', clamp(((f.clientX - rect.left) / rect.width) * 100, 36, 64) + '%'),
      () => {
        rememberPosition()
        paint()
      },
    )
  }
  strip.addEventListener(
    'wheel',
    (e) => {
      if (e.deltaY) strip.scrollLeft += e.deltaY
    },
    { passive: true },
  )
  let sorting
  strip.addEventListener('dragstart', (e) => {
    sorting = byId(e.target.closest('[data-project]')?.dataset.project)
    if (!sorting || !hooks.ready()) return e.preventDefault()
    e.dataTransfer.setData('application/x-cure8-tab', sorting.id)
    e.dataTransfer.effectAllowed = 'move'
  })
  strip.addEventListener('drop', (e) => {
    const t = byId(e.target.closest('[data-project]')?.dataset.project)
    if (
      !sorting ||
      !t ||
      sorting === t ||
      !hooks.ready() ||
      !e.dataTransfer.types.includes('application/x-cure8-tab')
    )
      return
    const dest = tabs.indexOf(t)
    tabs.splice(tabs.indexOf(sorting), 1)
    tabs.splice(dest, 0, sorting)
    sorting = null
    hooks.reordered()
    names()
  })
  strip.addEventListener('dragend', () => {
    sorting = null
  })
  strip.addEventListener('auxclick', (e) => {
    const id = e.target.closest('[data-project]')?.dataset.project
    if (e.button === 1 && id && hooks.ready()) hooks.close(id)
  })
  function cycle(i) {
    focus(tabs[(tabs.indexOf(active) + tabs.length + i) % tabs.length])
  }
  return {
    names,
    add,
    close,
    copy,
    paste,
    pair,
    selection,
    clear,
    hint,
    drop,
    peerDown,
    resize,
    cycle,
    paint,
    focus: (id) => focus(byId(id)),
    swap: () => focus(peer),
    get active() {
      return active
    },
    get peer() {
      return peer
    },
    get tabs() {
      return tabs
    },
  }
}
