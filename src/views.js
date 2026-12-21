import { selection } from './selection.js'
import { dynamicsButton } from './dynamics-panel.js'
import { keyHint } from './key-hints.js'
import { mountWave, refreshWave } from './waveform.js'
import { beatLabel } from './timeline.js'
import { clipWindow } from './reverse-clip.js'
import { visualPanel } from './visuals.js'
import { resolutions, displayStep, fadeArt, toolbar } from './arrangement.js'
import { visible, ghosts } from './viewport.js'
import { theory } from './theory.js'
import { paintAidDock } from './theory-aids.js'
import { rollGuide } from './guide-roll.js'
import { mountSuggestions } from './completion-panel.js'
import { mountScore, invalidateScore } from './score.js'
import icons from '../assets/icons.js'
import { instruments, spell, keys, colors, scales, pitchName, bars, clamp, fxRanges } from './music.js'
import { media, audio } from './sound.js'
import { themeColor } from './theme.js'
export const $ = (q) => document.querySelector(q),
  $$ = (q) => Array.from(document.querySelectorAll(q))
export const escape = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
export const icon = (name) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${icons[name] || ''}</svg>`
export const btn = (act, img, title = '', label = '', cls = '') =>
  `<button class="${cls} ${label ? '' : 'icon'}" data-do="${act}" title="${escape(title)}">${img ? icon(img) : ''}${escape(label)}</button>`
export const opts = (obj, value) =>
  Object.entries(obj)
    .map(
      ([k, v]) =>
        `<option value="${escape(k)}" ${k === String(value) ? 'selected' : ''}>${escape(v)}</option>`,
    )
    .join('')
const sig = (n) => (n > 0 ? '+' : '') + n.toFixed(1)
export const pan = (v) =>
  Math.round(Math.abs(v) * 100) ? Math.round(Math.abs(v) * 100) + (v > 0 ? 'R' : 'L') : 'C'
export function bar(s) {
  const p = s.p
  const mic = $('#micButton')
  mic.dataset.do = s.record ? 'record' : 'mic'
  mic.title = s.record ? 'Stop recording · Space' : 'Record mic · Original audio and MIDI'
  mic.classList.toggle('taking', !!s.record)
  mic.innerHTML = s.record
    ? icon('Square') +
      'Stop' +
      (s.recordingMic
        ? '<meter id="micLevel" min="0" max="1" high=".93" optimum=".6"></meter><span id="micTime">0.0 s</span>'
        : '')
    : icon('Mic') + 'Mic · Audio + MIDI'
  $('#bar').innerHTML =
    `<button class="brand" data-do="file" title="File menu"><img src="../assets/mark.svg">cure8<span>daw</span>${icon('ChevronDown')}</button>
 ${btn('side', 'PanelLeft', keyHint('Show or hide co-producer · Ctrl+J'))}${btn('undo', 'Undo2', keyHint('Undo · Ctrl+Z'), '', 'smallhide')}${btn('redo', 'Redo2', keyHint('Redo · Ctrl+Y'), '', 'wide')}
 <div id="transport" class="row">
 ${btn('home', 'SkipBack', 'Return to start · Home', '', 'fill')}${btn('backplay', audio.preparing ? 'Loader' : audio.backward ? 'Pause' : 'Play', audio.preparing ? 'Preparing reverse mix · Click to cancel' : audio.backward ? 'Pause backward playback · Space' : 'Play backwards from the playhead · Shift+Space, or from the end at zero', '', audio.preparing ? 'live busy' : 'fill ' + (audio.backward ? 'live' : ''))}${btn('play', audio.playing && !audio.backward ? 'Pause' : 'Play', audio.backward ? 'Switch to forward playback' : 'Play forward or pause · Space', '', 'fill ' + (audio.playing && !audio.backward ? 'live' : ''))}${btn('stop', 'Square', 'Stop and rewind', '', 'fill')}${btn('record', s.record ? 'CircleStop' : 'Circle', 'Record · R', '', 'rec ' + (s.record ? 'live' : ''))}
 ${btn('loop', 'Repeat2', 'Loop project · L', '', audio.loop ? 'live' : '')}${btn('metro', 'Activity', 'Metronome', '', audio.metro ? 'live' : '')}
 <span class="vline"></span><span id="beat">${beatLabel(audio.now())}</span><span class="vline"></span>
 <input id="bpm" type="number" title="Tempo" value="${+p.bpm.toFixed(2)}" min="20" max="999" step=".1"><span class="muted">BPM</span>
 <span class="vline smallhide"></span><span class="smallhide">4/4</span><span class="vline"></span>
 ${btn('theory', null, 'Key and scale', keys[p.root] + ' ' + p.scale.toLowerCase())}</div>
 <div class="push"></div><div class="row wide">${icon('Volume2')} <input id="master" aria-label="Master volume" type="range" min="-60" max="6" step=".5" value="${p.master}"><span id="masterVal">${sig(p.master)} dB</span></div>
 ${btn('performance', s.performance ? 'LayoutGrid' : 'Piano', 'Performance view · F11') + (window.studio?.browser ? btn('help', 'CircleHelp', 'Browser Studio guide') : btn('open', 'FolderOpen', keyHint('Open · Ctrl+O'), '', 'smallhide')) + btn('settings', 'Settings2', window.studio?.browser ? 'Audio, MIDI and browser settings' : 'Audio, MIDI and local models')}<span class="vline"></span>${btn('min', 'Minus', 'Minimize', '', 'win') + btn('max', 'Square', 'Maximize or restore', '', 'win') + btn('close', 'X', 'Close', '', 'win')}`
  $('#projectName').innerHTML =
    icon('AudioLines') +
    '<span class="cut">' +
    escape(p.name) +
    '</span><span class="soft" id="dirty">' +
    (s.dirty ? '●' : '') +
    '</span>'
}
// Keep project colors intact. Only the displayed pixels are themed.
const previews = new WeakMap()
function previewColor(key, tint) {
  const explicit = themeColor(key)
  if (explicit) return explicit
  if (document.documentElement.dataset.theme !== 'light') return tint
  // Match --display-tint for auto colors, even on canvas implementations
  // that only understand basic RGB values for fillStyle or shadowColor.
  return tint.replace(/[a-f0-9]{2}/gi, (v) =>
    Math.round(parseInt(v, 16) * 0.6)
      .toString(16)
      .padStart(2, '0'),
  )
}
export function refreshThemeCanvases() {
  refreshWave()
  // Reuse each painted alpha mask. Scrubbing a color never needs to decode
  // the waveform, walk the MIDI notes or rebuild the arrangement.
  for (const canvas of document.querySelectorAll('.block canvas')) {
    const preview = previews.get(canvas)
    if (!preview) continue
    const color = previewColor(preview.key, preview.tint)
    if (color === preview.color) continue
    const g = canvas.getContext('2d')
    g.save()
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-in'
    g.fillStyle = color
    g.fillRect(0, 0, canvas.width, canvas.height)
    g.restore()
    preview.color = color
  }
}
export function paintClip(canvas, c, color, range = 0) {
  const width = Math.max(2, Math.min(4096, Math.round(canvas.clientWidth * devicePixelRatio))),
    height = Math.ceil(canvas.clientHeight * devicePixelRatio)
  if (!height) return
  canvas.width = width
  canvas.height = height
  const g = canvas.getContext('2d')
  const buf = media.get(c.audioId)
  const key = buf ? 'wave' : 'notes'
  const fill = previewColor(key, color)
  previews.set(canvas, { key, tint: color, color: fill })
  g.fillStyle = fill
  if (buf) {
    const data = buf.getChannelData(0)
    const { start, end, frames, reversed } = clipWindow(
      buf,
      c,
      range || Math.max(0, buf.duration - (c.offset || 0)),
    )
    const stride = frames / width
    for (let i = 0; i < width; i++) {
      const l = Math.floor(i * stride),
        r = Math.min(frames, l + Math.ceil(stride))
      let peak = 0
      for (let j = l; j < r; j += Math.max(1, Math.floor(stride / 75))) {
        const v = data[reversed ? end - 1 - j : start + j] || 0
        peak = Math.max(peak, Math.abs(v))
      }
      g.fillRect(i, ((1 - peak) * height) / 2, 1, Math.max(peak * height, 1))
    }
  } else if (c.notes.length) {
    let lo = 127,
      hi = 0
    for (const n of c.notes) {
      if (n.start >= c.duration) continue
      lo = Math.min(lo, n.pitch)
      hi = Math.max(hi, n.pitch)
    }
    const unit = (height - 6) / Math.max(12, hi - lo + 1)
    for (const n of c.notes) {
      if (n.start >= c.duration) continue
      g.globalAlpha = 0.38 + 0.62 * n.velocity
      g.fillRect(
        (n.start * width) / c.duration,
        height / 2 + ((hi + lo) / 2 - n.pitch) * unit - 1,
        Math.max(1, (n.duration * width) / c.duration - 0.9),
        Math.max(1, Math.min(3, unit) * devicePixelRatio),
      )
    }
  }
}
export function controls(t, i, s) {
  const mute = (a, b, on) => btn(a, null, b, b[0], (on ? 'enabled ' : '') + (a === 'arm' ? 'arm' : ''))
  return `<div class="controls" data-i="${i}" data-number="${String(i + 1).padStart(2, '0')}">
 <div class="row"><button class="name cut" title="${escape(t.name)} · Track menu" data-do="trackmenu">${escape(t.name)}</button>
 ${mute('arm', 'Record arm', s.arm === i)}${mute('mute', 'Mute', t.mute)}${mute('solo', 'Solo', t.solo)}</div>
 <div class="row"><select title="Track instrument" ${t.frozen ? 'disabled' : ''} data-instrument="${i}">${t.frozen ? '<option>❄ Frozen</option>' : opts(instruments, t.instrument)}</select>
 <div class="fader" data-drag="volume" title="Drag gain · Double-click to reset" style="--val:${clamp(((t.volume + 36) / 48) * 100, 0, 100)}%">${sig(t.volume)} dB</div>
 <div class="fader pan" data-drag="pan" title="Drag pan" style="--val:${50 + 49 * t.pan}%">${pan(t.pan)}</div>
 </div><div class="meter"><i id="m${i}"></i></div></div>`
}
let resizeRoll
export function arrange(s, peer = false) {
  const el = $(peer ? '#peerArrange' : '#arrange')
  el.release?.()
  if (!s) {
    el.replaceChildren()
    return
  }
  let paintFrame
  const { p } = s,
    left = el.scrollLeft,
    top = el.scrollTop
  const style = getComputedStyle(el)
  const lane = parseFloat(style.getPropertyValue('--lane')),
    rh = parseFloat(style.getPropertyValue('--rh'))
  const count = Math.max(16, bars(p) + 4)
  const bw = Math.min(1280, Math.max(16, (el.clientWidth - lane) / 16) * s.zoom, 1.5e7 / count)
  s.px = bw / 4
  const stride = Math.max(1, Math.ceil(31 / bw)),
    width = lane + bw * count
  const virtual = p.tracks.length > 32 || p.tracks.reduce((sum, t) => sum + t.clips.length, 0) > 200
  el.innerHTML = `<div id="${peer ? 'peerSong' : 'song'}" style="width:${width}px;--bar-width:${bw}px;--snap-width:${displayStep(s.grid, s.px)}px;--snap-line:${s.snapMode === 'off' ? 'transparent' : 'var(--roll-beat)'};min-height:100%;height:${36 + rh * p.tracks.length}px">
 <div id="${peer ? 'peerRuler' : 'ruler'}"><div class="corner row">${peer ? btn('focusPeer', 'ArrowLeftRight', 'Activate project', 'Edit project') : btn('add', 'Plus', window.studio?.browser ? 'Add track' : keyHint('Add track · Ctrl+T'), 'New track')}<div class="push"></div>${peer ? '' : btn('export', 'Download', 'Export audio or MIDI', 'Export')}</div><div class="grid" id="${peer ? 'peerTicks' : 'ticks'}" title="${keyHint('Drag to seek · Alt for free movement · Ctrl+wheel to zoom')}"><div class="rulerNumbers"></div>${peer ? '' : keyHint('<div id="headHandle" aria-label="Drag playhead" title="Drag playhead · Alt for free movement"></div>')}</div></div>
 <div id="${peer ? 'peerHead' : 'playhead'}" style="left:${lane + (peer ? (s.parkedBeat || 0) * s.px : 0)}px;top:36px"></div></div>`
  if (left) el.scrollLeft = left
  if (top) el.scrollTop = top
  const song = el.firstElementChild,
    rows = new Map(),
    indexes = new WeakMap()
  const draw = (v) => {
    if (!v.isConnected) return
    const t = p.tracks[+v.closest('.lane').dataset.track]
    const c = t?.clips[+v.parentElement.dataset.c]
    if (c) paintClip(v, c, t.color, (c.duration * 60) / p.bpm)
  }
  // In a virtual song every mounted clip is near the viewport. Paint before
  // the next frame, after layout, so newly scrolled lanes never flash blank.
  const pending = new Set()
  const painter = virtual
    ? null
    : new IntersectionObserver(
        (entries) => {
          for (const { target: v, isIntersecting } of entries) {
            if (!isIntersecting) continue
            draw(v)
            painter.unobserve(v)
          }
        },
        { root: el, rootMargin: '240px' },
      )
  const watch = (v) => {
    if (painter) return painter.observe(v)
    if (!pending.size) {
      cancelAnimationFrame(paintFrame)
      paintFrame = requestAnimationFrame(() => {
        for (const item of pending) draw(item)
        pending.clear()
      })
    }
    pending.add(v)
  }
  const unwatch = (row) => row.querySelectorAll('canvas').forEach((v) => pending.delete(v))
  let lastFirst, lastEnd, lastA, lastB
  function render() {
    const x = el.scrollLeft,
      y = el.scrollTop,
      w = el.clientWidth,
      h = el.clientHeight
    const first = virtual ? Math.max(0, Math.floor(y / rh) - 3) : 0
    const end = virtual ? Math.min(p.tracks.length, Math.ceil((y + h) / rh) + 3) : p.tracks.length
    const a = Math.max(0, Math.floor(x / 384) * 384 - 384),
      b = Math.ceil((x + w) / 384) * 384 + 384
    const scrollX = a !== lastA || b !== lastB
    if (!scrollX && first === lastFirst && end === lastEnd) return
    lastFirst = first
    lastEnd = end
    lastA = a
    lastB = b
    if (scrollX) {
      let ticks = ''
      for (let i = Math.floor(a / bw / stride) * stride; i <= Math.min(count, b / bw); i += stride)
        ticks += `<div class="tick" style="left:${i * bw}px">${i + 1}</div>`
      song.firstElementChild.lastElementChild.firstElementChild.innerHTML = ticks
    }
    for (const [i, row] of rows)
      if (i < first || i >= end) {
        unwatch(row)
        row.remove()
        rows.delete(i)
      }
    for (let i = first; i < end; i++) {
      const t = p.tracks[i]
      let row = rows.get(i)
      if (row) {
        if (!virtual || !scrollX) continue
      } else {
        row = document.createElement('div')
        row.dataset.track = i
        row.className = 'lane' + (i === s.t ? ' selected' : '')
        row.style.cssText = `position:absolute;left:0;right:0;top:${36 + i * rh}px;--tint:${t.color};opacity:${t.mute ? 0.63 : 1}`
        row.innerHTML =
          (peer
            ? `<div class="controls"><div class="row"><button class="name cut">${escape(t.name)}</button></div><div class="soft cut">${escape(instruments[t.instrument])} · ${sig(t.volume)} dB</div></div>`
            : controls(t, i, s)) +
          '<div class="grid" title="Drag to select clips · Double-click to create a clip"></div>'
        rows.set(i, row)
        song.append(row)
      }
      const ids = virtual ? visible(t.clips, a / s.px, b / s.px, indexes) : t.clips.keys()
      const grid = row.lastElementChild
      // Keep existing canvas pixels when panning by a single window.
      if (grid.children.length) {
        const keep = new Set(ids)
        for (const block of Array.from(grid.children)) {
          if (keep.has(+block.dataset.c)) continue
          unwatch(block)
          block.remove()
        }
      }
      let blocks = ''
      for (const j of ids) {
        const c = t.clips[j]
        blocks += `<div class="block ${(selection(s, 'clips')?.items.has(c) ?? (s.t === i && s.c === j)) ? 'chosen' : ''}" data-c="${j}" style="left:${c.start * s.px}px;width:${Math.max(3, c.duration * s.px - 0.5)}px" title="${c.reversed ? 'Reversed · ' : ''}${escape(c.name)} · ${+(c.duration / 4).toFixed(2)} bars"><div class="label cut">${c.offline ? 'Offline · ' : ''}${c.reversed ? '◀ REV · ' : ''}${escape(c.name)}</div><canvas></canvas><div class="resize"></div><div class="fade-art">${fadeArt(c, !peer && !t.frozen && c.duration * s.px >= 30)}</div></div>`
      }
      if (grid.children.length) {
        // Preserve source order because later clips cover earlier ones.
        const wanted = new Set(ids)
        for (const block of grid.children) wanted.delete(+block.dataset.c)
        if (!wanted.size) continue
        const template = document.createElement('template')
        template.innerHTML = blocks
        let next = grid.firstElementChild
        for (const block of Array.from(template.content.children)) {
          if (wanted.has(+block.dataset.c)) {
            grid.insertBefore(block, next)
            watch(block.querySelector('canvas'))
          } else next = next.nextElementSibling
        }
      } else {
        grid.innerHTML = blocks
        grid.querySelectorAll('canvas').forEach(watch)
      }
    }
  }
  el.revealTrack = (i, j) => {
    if (i * rh < el.scrollTop) el.scrollTop = i * rh
    else if ((i + 1) * rh + 36 > el.scrollTop + el.clientHeight)
      el.scrollTop = (i + 1) * rh + 36 - el.clientHeight
    const c = p.tracks[i]?.clips[j]
    if (c && (c.start * s.px < el.scrollLeft || c.start * s.px + lane >= el.scrollLeft + el.clientWidth))
      el.scrollLeft = Math.max(0, c.start * s.px - 36)
    render()
  }
  el.onscroll = render
  const resizeLanes = new ResizeObserver(render)
  el.release = () => {
    resizeLanes.disconnect()
    painter?.disconnect()
    cancelAnimationFrame(paintFrame)
    el.onscroll = null
    el.release = null
    el.revealTrack = null
  }
  resizeLanes.observe(el)
  render()
}
export function detail(s, keep = false) {
  toolbar(s, icon)
  const { p } = s,
    t = p.tracks[s.t],
    c = t?.clips[s.c],
    el = $('#editor'),
    old = $('#notes'),
    // Changing the dock size also changes pixels per beat and per key.
    // Keep the musical position, even with no selected note to reveal.
    centerRow = old && keep && s.nh ? (old.scrollTop + old.clientHeight / 2) / s.nh : null,
    leftBeat = old && keep && s.rpx ? old.scrollLeft / s.rpx : 0
  resizeRoll?.disconnect()
  invalidateScore()
  const score = s.tab === 'Score',
    hasRoll = score && s.score.split && c && !c.audioId && !c.offline && !s.liveTake
  document.body.classList.toggle('scoring', score)
  document.body.classList.toggle('harmonizing', s.tab === 'Theory')
  document.body.classList.toggle(
    'guiding',
    !!(s.showAids && (s.tab === 'Clip' || s.tab === 'Stacked') && c && !c.audioId && !c.offline),
  )
  el.classList.toggle('showScore', score)
  el.classList.toggle('both', !!hasRoll)
  const names = ['Clip', 'Score', 'Device', 'Stacked', 'Mix', 'Theory', 'Visuals']
  $('#tabs').innerHTML =
    `<span class="cut">${escape(t?.name)} <span class="soft"> / </span> ${escape(c?.name || 'Track')}</span>
 <div class="group">${names.map((n) => btn('tab' + n, n === 'Score' ? 'BookOpen' : n === 'Visuals' ? 'Orbit' : null, n === 'Score' ? keyHint('Live sheet music · Ctrl+Shift+M') : n === 'Visuals' ? 'Audio-reactive animation and live fifths · F10' : n, n, s.tab === n ? 'on' : '')).join('')}</div>
 <span class="push"></span>${t?.clips?.[s.c]?.takeId && !t.frozen ? btn('takeReview', 'Mic', 'Original WAV, MIDI, cleanup and sheet music', 'Review take', 'takeLink') : ''}${t && (t.frozen || t.instrument !== 'audio') ? btn('freezeMidi', 'Disc3', t.frozen ? 'Restore editable MIDI' : 'Render instrument to audio and keep the MIDI', t.frozen ? 'Unfreeze' : 'Freeze', 'freezeControl') : ''}${btn('plugins', 'Plug2', 'VST2 / VST3', 'Plug-ins', 'smallhide')}${btn('zout', 'ZoomOut', 'Zoom out') + btn('zin', 'ZoomIn', keyHint('Zoom in timeline · Ctrl+wheel')) + btn('fold', document.body.classList.contains('fold') ? 'ChevronUp' : 'ChevronDown', window.studio?.browser ? 'Toggle editor' : 'Toggle editor · Tab')}`
  visualPanel.sync(s)
  el.hidden = s.tab === 'Visuals'
  if (el.hidden) {
    el.replaceChildren()
    return
  }
  el.style.setProperty('--tint', t?.color || colors[0])
  if (score && !hasRoll) {
    const holder = document.createElement('section')
    el.replaceChildren(holder)
    mountScore(s, holder)
    return
  }
  if (s.tab === 'Theory') {
    el.innerHTML = theory(s)
    return
  }
  if (s.tab === 'Mix') {
    el.innerHTML = mix(s)
    return
  }
  if (!t) {
    el.innerHTML = `<div class="empty">Create your first track ${btn('add', 'Plus', 'New track', 'New track')}</div>`
    return
  }
  if (s.tab === 'Device') {
    el.innerHTML = devices(t, s.t)
    return
  }
  if (!c) {
    el.innerHTML = `<div class="empty">Add notes or bring in a recording.<div class="row">${btn('newclip', 'Plus', '', 'New clip') + btn('audio', 'AudioLines', '', 'Import audio')}</div></div>`
    return
  }
  if (c.audioId || c.offline) return mountWave(el, s, t, c, { btn, esc: escape, icon })
  const h = clamp(Math.floor(((hasRoll ? el.clientHeight * 0.43 : el.clientHeight) - 105) / 19), 9, 16),
    editorWidth = el.clientWidth,
    q = s.grid,
    showDock = s.showAids && !score,
    guide = showDock ? rollGuide(p, t, c) : null,
    toggle = score
      ? ''
      : `<button class="guide-toggle ${showDock ? 'on' : ''}" data-do="toggleAids" aria-label="Theory aids" aria-pressed="${!!showDock}" title="Theory aids · Show scale degrees and inspect notes">${icon('Lightbulb')}<span>Theory aids</span></button>`
  el.innerHTML = `<div id="roll"><div class="toolrow row">${btn('pointer', 'MousePointer2', 'Drag a box around notes · Shift for a range', '', !s.pencil ? 'on' : '') + btn('pencil', 'PencilLine', 'Click to add notes · Right-click to erase · Hold Shift to draw a selection box', '', s.pencil ? 'on' : '')}<span class="vline"></span>Grid
 <select id="grid" aria-label="Piano roll grid" title="${keyHint('Shared with the arrangement · Alt bypasses snapping')}">${resolutions(q)}</select>${
   btn('quantize', null, 'Snap note starts to grid', 'Quantize all') +
   (t.instrument === 'drums'
     ? ''
     : `<span class="pitchTools"><button class="lockScale ${s.snap ? 'on' : ''}" data-do="snapscale" aria-pressed="${!!s.snap}" title="Keep new notes, vertical moves and keyboard input in scale. Existing notes stay as written.">${icon('Magnet')}Scale lock</button><select id="rollRoot" title="Project key" aria-label="Project root note">${opts(
         keys.map((_, root) => spell({ root, scale: p.scale }, root)),
         p.root,
       )}</select><select id="rollScale" aria-label="Project scale" title="Change the project scale">${opts(Object.fromEntries(Object.keys(scales).map((k) => [k, k])), p.scale)}</select></span>`)
 }${toggle}
 <span class="push"></span>${btn('splitclip', 'Scissors', keyHint('Split at playhead · Ctrl+E')) + btn('duplicate', 'Copy', keyHint('Duplicate clip · Ctrl+D')) + btn('del', 'Trash2', 'Delete selection')}<span class="vline"></span>${btn('rout', 'Minus', 'Zoom out notes') + btn('rin', 'Plus', keyHint('Zoom in notes · Ctrl+wheel'))}</div>
 <div id="rollTime" title="${keyHint('Drag in the clip to seek · Alt for free movement · Ctrl+wheel to zoom')}"><div id="noteTicks"><div class="rulerNumbers"></div><div hidden id="rollHandle"></div></div></div><div id="notes"></div><div id="velocity"></div>${showDock ? '<section id="aidDock"></section>' : ''}</div>`
  // Measure the roll after layout so opening the inspector doesn't hide the last beats.
  const a = $('#notes'),
    velocity = $('#velocity'),
    available = showDock ? a.clientWidth : editorWidth,
    px = Math.min(1200, 1.5e7 / c.duration, Math.max(22, (available - 60) / c.duration) * s.rollZoom),
    width = Math.max(available - 14, 47 + px * c.duration)
  s.rpx = px
  s.nh = h
  let middle = 60
  if (c.notes.length) {
    let lo = 127,
      hi = 0
    for (const n of c.notes)
      if (n.start < c.duration) {
        lo = Math.min(lo, n.pitch)
        hi = Math.max(hi, n.pitch)
      }
    if (hi >= lo) middle = Math.round((lo + hi) / 2)
  }
  const htmlNote = (n, i, ghost = false) => {
    const tone = !ghost && n.velocity > 0 && guide?.[n.pitch]
    return `<div data-n="${i}" class="note ${ghost ? 'ghost' : (selection(s, 'notes')?.items.has(n) ?? (s.n === i)) ? 'sel' : ''}${tone?.mark ? ' ' + tone.mark : ''}" style="left:${47 + n.start * px}px;top:${(127 - n.pitch) * h + 1}px;width:${Math.max(3, Math.min(n.duration, c.duration - n.start) * px - 1)}px;height:${h - 2}px;opacity:${ghost ? 0.2 : 0.44 + n.velocity * 0.56}" title="${tone?.title || pitchName(n.pitch)} · ${Math.round(n.velocity * 127)}"><div class="resize"></div></div>`
  }
  const rows = Array.from({ length: 128 }, (_, i) => 127 - i),
    black = (n) => [1, 3, 6, 8, 10].includes(n % 12)
  const stripes = rows
    .map(
      (n) =>
        (((s.snap && t.instrument !== 'drums') || guide) && scales[p.scale].includes((n + 12 - p.root) % 12)
          ? n % 12 === p.root
            ? 'var(--roll-root)'
            : 'var(--roll-scale)'
          : black(n)
            ? 'transparent'
            : 'var(--roll-step)') +
        ' ' +
        (127 - n) * h +
        'px ' +
        (128 - n) * h +
        'px',
    )
    .join(',')
  const keyboard = rows
    .map((n) => {
      const tone = guide?.[n]
      let classes = black(n) ? 'key black' : 'key'
      let attrs = tone ? ` title="${tone.title}"` : ''
      if (tone?.degree) {
        classes += tone.degree === 1 ? ' aid-scale aid-tonic' : ' aid-scale'
        attrs += ` data-degree="${tone.degree}"`
      }
      return `<div data-key="${n}" class="${classes}"${attrs}>${tone?.degree ? tone.name : n % 12 ? '' : pitchName(n)}</div>`
    })
    .join('')
  a.innerHTML = `<div id="rollGrid" style="--nh:${h}px;height:${128 * h}px;width:${width}px;background:repeating-linear-gradient(to right,var(--grid) 0 1px,transparent 1px ${px * 4}px) 47px 0,repeating-linear-gradient(to right,${s.snapMode === 'off' ? 'transparent' : 'var(--roll-beat)'} 0 1px,transparent 1px ${displayStep(q, px)}px) 47px 0,repeating-linear-gradient(to right,var(--roll-beat) 0 1px,transparent 1px ${px}px) 47px 0,linear-gradient(${stripes})">
 <div id="keys" class="${guide ? 'guided' : ''}">${keyboard}</div><div id="rollLayer"></div><div id="cliphead"></div></div>`
  velocity.innerHTML = `<div id="velInner" style="width:${width}px"><div class="veltag">Velocity<br>127</div><div id="stemLayer"></div></div>`
  if (hasRoll) {
    const holder = document.createElement('section')
    el.prepend(holder)
    mountScore(s, holder)
  }
  a.scrollTop = (centerRow ?? 127 - middle) * h - a.clientHeight / 2
  a.scrollLeft = leftBeat * px
  const ruler = $('#noteTicks')
  ruler.style.width = px * c.duration + 'px'
  const rollLayer = $('#rollLayer'),
    stemLayer = $('#stemLayer')
  let lastA, lastB
  const render = () => {
    const x = a.scrollLeft,
      w = a.clientWidth
    velocity.scrollLeft = x
    ruler.style.transform = 'translateX(' + -x + 'px)'
    const from = Math.max(0, Math.floor(x / 192) * 192 - 192) / px
    const to = Math.min(c.duration, (Math.ceil((x + w) / 192) * 192 + 192) / px)
    if (lastA === from && lastB === to) return
    const tickStep = px >= 42 ? 1 : 4 * Math.max(1, Math.ceil(36 / (4 * px)))
    let labels = ''
    for (let j = Math.ceil(from / tickStep) * tickStep; j < to; j += tickStep)
      labels += `<div class="tick" style="left:${j * px}px">${Math.floor(j / 4) + 1}${j % 4 ? '.' + ((j % 4) + 1) : ''}</div>`
    ruler.firstElementChild.innerHTML = labels
    lastA = from
    lastB = to
    let notes = '',
      stems = ''
    if (s.tab === 'Stacked') for (const n of ghosts(p, t, c, from, to)) notes += htmlNote(n, -1, true)
    for (const i of visible(c.notes, from, to)) {
      const n = c.notes[i]
      notes += htmlNote(n, i)
      stems += `<div class="stem" data-v="${i}" title="Velocity ${Math.round(127 * n.velocity)}" style="left:${48 + n.start * px}px;height:${n.velocity * 90}%"></div>`
    }
    rollLayer.innerHTML = notes
    stemLayer.innerHTML = stems
  }
  const grid = $('#rollGrid')
  grid.pitchGuide = guide
  grid.revealNote = (index) => {
    const n = c.notes[index]
    if (!n) return
    const x = n.start * px,
      y = (127 - n.pitch) * h
    if (x < a.scrollLeft || x + 55 >= a.scrollLeft + a.clientWidth) a.scrollLeft = x - a.clientWidth / 3
    if (y < a.scrollTop || y + h > a.scrollTop + a.clientHeight) a.scrollTop = y - a.clientHeight / 2
    render()
  }
  a.onscroll = render
  resizeRoll = new ResizeObserver(render)
  resizeRoll.observe(a)
  if (!keep && s.n >= 0) grid.revealNote(s.n)
  render()
  if (showDock) paintAidDock(s)
  mountSuggestions(s, grid)
}

export function unitValue(k, v) {
  return ['attack', 'release'].includes(k)
    ? Math.round(v) + ' ms'
    : k === 'cutoff'
      ? v > 1000
        ? (v / 1000).toFixed(1) + ' kHz'
        : Math.round(v) + ' Hz'
      : k === 'resonance'
        ? v.toFixed(1)
        : Math.round(v * 100) + '%'
}
function devices(t, i) {
  const param = (k) =>
    `<div class="parameter"><span>${k[0].toUpperCase() + k.slice(1)}</span><input ${t.frozen && ['attack', 'release'].includes(k) ? 'disabled' : ''} data-fx="${k}" type="range" min="${fxRanges[k][0]}" max="${fxRanges[k][1]}" step="${fxRanges[k][1] > 20 ? 1 : 0.01}" value="${t.fx[k]}"><span class="value">${unitValue(k, t.fx[k])}</span></div>`
  const unit = (name, img, plot, ...ks) =>
    `<div class="unit" style="width:23%"><div class="row">${icon(img)}<b>${name}</b></div><div class="plot"><svg viewBox="0 0 200 90" preserveAspectRatio="none" stroke="var(--tint)" fill="none">${plot}</svg></div>${ks.map(param).join('')}</div>`
  const wave = Array.from({ length: 190 }, (_, i) => {
    const a = 32 * Math.sin(i * 0.7) * Math.sin((i / 180) * Math.PI) ** 0.6
    return `M${i + 5} 45v${Number.isFinite(a) ? a : 0}`
  }).join(' ')
  return `<div class="rack"><div class="unit stockRack">
  <b>Studio tools</b>
  ${btn('drumMachine', 'LayoutGrid', 'Step sequencer', 'Drum machine')}
  ${btn('sampler', 'AudioLines', 'Slice and play a recording', 'Sampler')}
  ${dynamicsButton(i, t)}
  ${btn('atelier', 'Piano', 'Play an instrument', 'Atelier')}
  </div>${unit(instruments[t.instrument], 'AudioLines', `<path d="${wave}"/>`, 'attack', 'release')}
 ${unit('Low-pass', 'SlidersHorizontal', `<path d="M0 29H113Q141 29 150 22T169 31L199 84" /><path stroke-opacity=".1" d="M0 44H200M0 66H200M40 0V90M80 0V90M120 0V90M160 0V90"/>`, 'cutoff', 'resonance')}
 ${unit('Tape delay', 'Waves', Array.from({ length: 12 }, (_, j) => `<path d="M${12 + j * 16} 45v${34 * 0.85 ** j}v-${68 * 0.85 ** j}" stroke-opacity="${1 - j / 13}"/>`).join(''), 'delay', 'feedback')}
 ${unit('Space & color', 'Layers3', `<path fill="var(--tint)" stroke="none" opacity=".3" d="M10 8Q55 44 195 45Q55 46 10 82Z"/><path d="M10 10V80M22 20V70M34 26V64M46 30V60M58 35V55"/>`, 'reverb', 'drive')}
 </div>`
}
function mix(s) {
  return `<div class="rack">${s.p.tracks
    .map(
      (
        t,
        i,
      ) => `<div class="strip" data-i="${i}" style="--tint:${t.color}"><b class="cut">${escape(t.name)}</b>
 <input type="range" data-mix="pan" min="-1" max="1" step=".01" value="${t.pan}" title="Pan">
 <input type="range" class="vertical" data-mix="volume" min="-60" max="12" step=".25" value="${t.volume}"><span>${sig(t.volume)} dB</span>
 ${dynamicsButton(i,t)}
 <div>${btn('mute', null, 'Mute', 'M', t.mute ? 'buttonOn' : '') + btn('solo', null, 'Solo', 'S', t.solo ? 'buttonOn' : '')}</div></div>`,
    )
    .join('')}</div>`
}
export function drawPerformance(s) {
  const canvas = $('#performance canvas'),
    width = canvas.clientWidth,
    height = canvas.clientHeight
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  const ctx = canvas.getContext('2d'),
    now = audio.now()
  ctx.clearRect(0, 0, width, height)
  const x = [],
    black = [],
    scale = width / 52
  let count = 0
  for (let key = 21; key <= 108; key++) {
    black[key] = [1, 3, 6, 8, 10].includes(key % 12)
    x[key] = black[key] ? (count - 0.32) * scale : count++ * scale
  }
  const down = {},
    floor = height * 0.86,
    whites = themeColor('keys'),
    blacks = themeColor('blacks'),
    tints = new Map()
  const solo = s.p.tracks.some((t) => t.solo)
  audio.forEachInRange(s.p, now, now + 12, ({ index, start, duration, n }) => {
    const t = s.p.tracks[index],
      k = n.pitch
    if (t.mute || (solo && !t.solo) || x[k] === undefined) return
    if (!tints.has(t)) tints.set(t, previewColor('notes', t.color))
    ctx.fillStyle = tints.get(t)
    if (start <= now) down[k] = tints.get(t)
    ctx.beginPath()
    ctx.roundRect(
      x[k] + 1,
      floor - ((start - now + duration) * floor) / 12,
      scale * (black[k] ? 0.64 : 1) - 2,
      Math.max(3, (duration * floor) / 12 - 2),
      3,
    )
    ctx.fill()
  })
  for (const b of [false, true])
    for (let k = 21; k <= 108; k++)
      if (black[k] === b) {
        ctx.fillStyle = down[k] || (b ? blacks : whites)
        ctx.shadowColor = down[k] || 'transparent'
        ctx.shadowBlur = down[k] ? 20 : 0
        ctx.fillRect(x[k] + 0.5, floor, scale * (b ? 0.64 : 1) - 1, height * (b ? 0.09 : 0.14))
      }
  ctx.shadowBlur = 0
}
