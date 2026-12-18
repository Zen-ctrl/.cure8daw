import { scenes, palettes, patterns, numeric, readLook, animateLook, nextLook } from './visual-settings.js'
import { VisualSignal } from './visual-signal.js'
import { createScene } from './visual-scenes.js'
import { auraName, drawAura } from './aura-wheel.js'
import { recordVisual, still, videoFormat } from './visual-capture.js'

const signal = new VisualSignal()
const paint = createScene()
const $ = (q) => panel.querySelector(q)
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)
const part = (v) => Math.max(0, Math.min(1, v))
const labels = {
  sensitivity: 'Sensitivity',
  smoothing: 'Smoothing',
  intensity: 'Intensity',
  glow: 'Glow',
  speed: 'Speed',
  density: 'Detail',
}
let panel,
  canvas,
  ctx,
  hooks,
  current,
  active = false,
  lastDraw = -1,
  dirty = true,
  hover = -1,
  grab,
  pulse = 0,
  lastUpdate = 0,
  film,
  capturing = false
let clock,
  sceneBox,
  wheelBox,
  findPitch,
  watch,
  wasPlaying = false,
  frame,
  revision = 0
function button(id, icon, title, name = '') {
  return `<button data-v="${id}" title="${title}" aria-label="${title}">${hooks.icon(icon)}${name ? ' <span>' + name + '</span>' : ''}</button>`
}
function select(id, list, title) {
  return `<select aria-label="${title}" data-opt="${id}" title="${title}">${Object.entries(list)
    .map(([id, name]) => '<option value="' + id + '">' + name + '</option>')
    .join('')}</select>`
}
function slider(id) {
  const [min, max] = numeric[id]
  return `<label class="visual-slider">${labels[id]}<input data-opt="${id}" type="range" min="${min}" max="${max}" step=".01"><output></output></label>`
}
function controls() {
  return `<div class="vs-bar row">
    <div class="group">
      ${button('scene', 'Waves', 'Animation only', 'Scene') + button('both', 'SplitSquareHorizontal', 'Scene and circle of fifths', 'Both') + button('fifths', 'Orbit', 'Live circle of fifths', 'Fifths')}
    </div>
    ${select('source', { mix: 'Full mix', track: 'Selected track' }, 'What drives the visuals')}
    <span class="push"></span>
    ${button('hold', 'Snowflake', 'Hold the current image while music plays', 'Hold')}
    ${button('snap', 'Camera', 'Save a PNG of the stage') + button('wav', 'AudioLines', 'Save the entire arrangement as a stereo WAV', 'Audio') + button('video', 'Video', 'Capture the stage and master audio as WebM · choose quality in Controls', 'Video')}
    <div class="vline"></div>
    ${button('settings', 'SlidersHorizontal', 'Show or hide visual controls', 'Controls') + button('expand', 'Maximize', 'Expand visuals in the workspace') + button('cinema', '', 'Fill the window · Shift+F10', 'Cinema')}
  </div>
  <div id="vsBody">
    <div id="vsStage">
      <canvas tabindex="0" aria-label="Live visuals. Use arrow keys to move the scene, or left and right to pin fifths in the wheel view."></canvas>
      <div id="vsCinema" class="row">
        ${button('seedScene', 'Shuffle', 'New seed · N', 'Reseed') + button('still', 'Camera', 'Save PNG') + button('take', 'Video', 'Record the stage with audio · V', 'Video') + button('leave', 'Minimize', 'Return to workspace · Esc', 'Exit')}
      </div>
      <div id="vsCaption"><span id="vsLive"></span><b id="vsSource" class="cut"></b><span id="vsNotes" class="cut"></span><span class="push"></span><span id="vsHint" class="cut"></span></div>
    </div>
    <div id="vsTools">
      <div class="row vs-first">${select('scene', scenes, 'Animation style') + button('generate', 'Dices', 'Generate a new variation', 'Generate')}</div>
      <div id="vsColors" role="group" aria-label="Color palettes">
        ${Object.entries(palettes)
          .map(
            ([key, values]) =>
              `<button aria-label="${cap(key)}" title="${cap(key)}" data-color="${key}"><i style="background:linear-gradient(125deg,${values.join(',')})"></i></button>`,
          )
          .join('')}
      </div>
      <div class="vs-sub"><b id="vsColor"></b><span class="push"></span><label>Seed <input type="number" aria-label="Variation seed" min="1" max="99999" step="1" data-opt="seed"></label>${button('seed', 'Shuffle', 'New seed for this scene')}</div>
      <div class="vs-line"></div>
      ${slider('intensity') + slider('glow') + slider('speed') + slider('density')}
      <div class="vs-automation row">
        ${select('pattern', patterns, 'Movement synced to the music') + select('bars', { 1: '1 bar', 2: '2 bars', 4: '4 bars', 8: '8 bars', 16: '16 bars' }, 'Cycle length')}
      </div>
      <label class="vs-move"><input type="checkbox" data-opt="motion"> Animate movement</label>
      <div class="vs-line"></div>
      ${slider('sensitivity') + slider('smoothing')}
      <div class="row vs-actions">
        ${button('previous', 'Undo2', 'Undo visual change') + button('reset', 'RotateCcw', 'Reset this look') + button('keep', 'Bookmark', 'Remember this look when you save the project', 'Keep in project')}
      </div>
      <label class="vs-move" title="Compact uses a lower bitrate for takes up to 4 minutes. Standard allows 1 minute. Both stop at the size limit."><input type="checkbox" id="vsCompact" checked> Compact video · up to 4 min</label>
      <div class="vs-help">Drag to steer. Click a note to pin it. In Cinema press V for video, N for a new seed or Esc to exit.</div>
    </div>
  </div>`
}
function refresh() {
  if (!current) return
  const s = current,
    c = s.visuals
  panel.classList.toggle('vs-closed', s.visSettings === false)
  document.body.classList.toggle('vs-expanded', s.tab === 'Visuals' && !!s.visExpanded)
  for (const el of panel.querySelectorAll('[data-opt]')) {
    const k = el.dataset.opt
    const value = c[k]
    if (el.type === 'checkbox') el.checked = value
    else if (+el.value !== value || el.tagName === 'SELECT') el.value = value
    if (el.type === 'range') {
      el.nextElementSibling.textContent =
        k === 'speed' || k === 'sensitivity' ? value.toFixed(2) + '×' : Math.round(value * 100) + '%'
      el.style.setProperty('--filled', (100 * (value - +el.min)) / (el.max - el.min) + '%')
    }
    el.disabled =
      (k === 'bars' && (c.pattern === 'manual' || !c.motion)) ||
      (['speed', 'pattern'].includes(k) && !c.motion) ||
      (['scene', 'density', 'seed'].includes(k) && c.layout === 'fifths')
  }
  $('#vsColor').textContent = cap(c.palette)
  for (const b of panel.querySelectorAll('[data-color]'))
    b.setAttribute('aria-pressed', b.dataset.color === c.palette)
  for (const [name, v] of Object.entries({
    hold: s.visHold,
    scene: c.layout === 'scene',
    both: c.layout === 'both',
    fifths: c.layout === 'fifths',
    settings: s.visSettings !== false,
    expand: s.visExpanded,
  })) {
    const b = $('[data-v="' + name + '"]')
    b.classList.toggle('on', !!v)
    b.setAttribute('aria-pressed', !!v)
  }
  $('[data-v="hold"] span').textContent = s.visHold ? 'Resume' : 'Hold'
  const expand = $('[data-v="expand"]')
  expand.innerHTML = hooks.icon(s.visExpanded ? 'Minimize' : 'Maximize')
  expand.title = s.visExpanded ? 'Restore timeline · Esc' : 'Expand visuals in the workspace'
  expand.setAttribute('aria-label', expand.title)
  $('[data-v="previous"]').disabled = !s.visPast?.length
  $('[data-v="seedScene"]').hidden = c.layout === 'fifths'
  $('[data-v="seed"]').disabled = c.layout === 'fifths'
  const world = c.scene === 'world' && c.layout !== 'fifths'
  $('[data-v="generate"] span').textContent = world ? 'New world' : 'Generate'
  $('[data-v="generate"]').title = world
    ? 'Fly through a different landscape with new colors and motion'
    : 'Generate a new variation'
  $('[data-v="keep"]').disabled = !!s.record
  $('#vsSource').textContent = c.source === 'track' ? s.p.tracks[s.t]?.name || 'Select a track' : 'Full mix'
  $('#vsHint').textContent =
    c.layout === 'both'
      ? 'Drag scene  ·  Click a note to pin'
      : c.layout === 'fifths'
        ? 'Click to pin a note'
        : 'Drag to steer  ·  Double-click to center'
  dirty = true
}
function remember(s) {
  const history = (s.visPast ??= [])
  history.push(s.visuals)
  if (history.length > 32) history.shift()
}
function apply(s, cmd, save = true) {
  const look = nextLook(s.visuals, cmd)
  if (cmd.reset && matchMedia('(prefers-reduced-motion: reduce)').matches && cmd.motion === undefined)
    look.motion = false
  if (save && JSON.stringify(look) !== JSON.stringify(s.visuals)) remember(s)
  s.visuals = look
  if (cmd.expanded !== undefined) s.visExpanded = cmd.expanded
  if (cmd.settings !== undefined) s.visSettings = cmd.settings
  if (cmd.hold !== undefined) s.visHold = cmd.hold
  if (cmd.reset) {
    s.visHold = false
    s.visTime = 0
  }
  if (s === current) refresh()
}
function change(e) {
  const el = e.target
  const key = el.dataset.opt
  if (!key) return
  e.stopPropagation()
  if (el.type === 'number' && e.type !== 'change') return
  if (el.type !== 'number' && e.type === 'change') {
    delete el.dataset.sliding
    return
  }
  if (el.type === 'number' && (!el.value || !el.validity.valid)) {
    el.value = current.visuals[key]
    return
  }
  const value =
    el.type === 'checkbox'
      ? el.checked
      : typeof current.visuals[key] === 'number'
        ? Number(el.value)
        : el.value
  apply(current, { [key]: value }, !el.dataset.sliding)
  if (el.type === 'range') el.dataset.sliding = '1'
  if (el.tagName === 'SELECT') el.blur()
}
function pos(e) {
  const bounds = canvas.getBoundingClientRect()
  const width = film?.width || canvas.clientWidth,
    height = film?.height || canvas.clientHeight
  const scale = Math.min(bounds.width / width, bounds.height / height)
  return [
    (e.clientX - bounds.left - bounds.width / 2) / scale + width / 2,
    (e.clientY - bounds.top - bounds.height / 2) / scale + height / 2,
  ]
}
function point(e) {
  if (!sceneBox) return
  const [x, y] = pos(e)
  current.visuals = { ...current.visuals, x: part(x / sceneBox.w), y: part(y / sceneBox.h) }
  dirty = true
}
function pointer(e) {
  if (!current || e.button > 0) return
  const [x, y] = pos(e)
  const pitch = wheelBox ? findPitch?.(x - wheelBox.x, y - wheelBox.y) : null
  if (e.type === 'pointermove') {
    if (grab?.id === e.pointerId) return point(e)
    if (hover !== (pitch ?? -1)) {
      hover = pitch ?? -1
      dirty = true
    }
    canvas.style.cursor =
      pitch != null ? 'pointer' : sceneBox && x < sceneBox.w && y < sceneBox.h ? 'crosshair' : 'default'
    return
  }
  if (pitch != null) {
    apply(current, { focus: current.visuals.focus === pitch ? -1 : pitch })
    return
  }
  if (!sceneBox || x > sceneBox.w || y > sceneBox.h || grab) return
  canvas.setPointerCapture(e.pointerId)
  grab = { id: e.pointerId, look: current.visuals }
  remember(current)
  pulse = 1
  point(e)
}
function release(e) {
  if (grab?.id !== e.pointerId) return
  if (e.type === 'pointercancel' && current) current.visuals = grab.look
  grab = null
  refresh()
}
function arrows(e) {
  if (!e.key.startsWith('Arrow')) return
  e.preventDefault()
  const c = current.visuals
  const delta = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : -1
  if (c.layout === 'fifths' || e.shiftKey) {
    apply(current, { focus: c.focus < 0 ? 0 : (c.focus + delta * 7 + 12) % 12 }, !e.repeat)
  } else {
    const key = ['ArrowLeft', 'ArrowRight'].includes(e.key) ? 'x' : 'y'
    apply(current, { [key]: part(c[key] + delta * 0.04) }, !e.repeat)
  }
}
async function output(name, format, bytes) {
  const ok = await hooks.save(name, format, bytes)
  if (ok) hooks.toast(format === 'webm' ? 'Saved animation with master audio' : 'Saved visual snapshot')
}
async function video() {
  if (film) {
    film.stop()
    return
  }
  if (capturing) return
  if (!hooks.audio.playing) {
    hooks.toast('Press Space to play, then click Video to start a take.')
    return
  }
  const name = current.p.name + ' - Visuals'
  const btn = $('[data-v="video"]')
  capturing = true
  try {
    const compact = $('#vsCompact')
    film = recordVisual(canvas, hooks.audio, compact.checked)
    compact.disabled = true
    $('[data-v="take"]').classList.add('vs-recording')
    $('[data-v="take"] span').textContent = 'Stop'
    film.width = canvas.clientWidth
    film.height = canvas.clientHeight
    btn.classList.add('vs-recording')
    btn.title = 'Finish recording and save'
    btn.innerHTML = hooks.icon('Square') + ' <span>Stop</span>'
    const bytes = await film.result
    film = null
    btn.classList.remove('vs-recording')
    btn.disabled = true
    await output(name, 'webm', bytes)
  } finally {
    capturing = false
    $('#vsCompact').disabled = false
    $('[data-v="take"]').classList.remove('vs-recording')
    $('[data-v="take"] span').textContent = 'Video'
    film = null
    btn.classList.remove('vs-recording')
    btn.disabled = false
    btn.innerHTML = hooks.icon('Video') + ' <span>Video</span>'
    btn.title = btn.getAttribute('aria-label')
    dirty = true
  }
}
let hudTimer
function hud() {
  if (!$('#vsStage').matches(':popover-open')) return
  $('#vsCinema').classList.add('awake')
  clearTimeout(hudTimer)
  hudTimer = setTimeout(() => $('#vsCinema').classList.remove('awake'), 2000)
}
function cinema(on) {
  const stage = $('#vsStage')
  if (on) {
    if (stage.matches(':popover-open')) return
    stage.popover = 'manual'
    stage.showPopover()
    canvas.focus({ preventScroll: true })
    hud()
  } else if (stage.hasAttribute('popover')) {
    clearTimeout(hudTimer)
    stage.hidePopover()
    stage.removeAttribute('popover')
    canvas.focus({ preventScroll: true })
  } else return
  dirty = true
}
function theaterKey(e) {
  if (!$('#vsStage').matches(':popover-open')) return
  const k = e.key.toLowerCase()
  if (k.startsWith('arrow') || k === ' ') return
  if (k === 'tab') {
    const controls = [canvas, ...$('#vsCinema').querySelectorAll('button:not([hidden]):not(:disabled)')]
    controls[
      (controls.indexOf(document.activeElement) + controls.length + (e.shiftKey ? -1 : 1)) % controls.length
    ].focus()
    hud()
  }
  if ((k === 'enter' || k === 'return') && e.target.closest?.('button')) return
  if (k === 'escape' || k === 'f10') cinema(false)
  else if ((k === 'v' || k === 'n') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) {
    if (k === 'v') $('[data-v="take"]').click()
    else $('[data-v="seedScene"]').click()
    hud()
  } else if (e.ctrlKey || e.metaKey) {
    cinema(false)
    return
  }
  e.preventDefault()
  e.stopPropagation()
}
async function click(e) {
  const b = e.target.closest('button')
  if (!b || !current) return
  const s = current
  const id = b.dataset.v
  if (b.dataset.color) return apply(s, { palette: b.dataset.color })
  if (['scene', 'both', 'fifths'].includes(id)) return apply(s, { layout: id })
  switch (id) {
    case 'cinema':
      return cinema(true)
    case 'leave':
      return cinema(false)
    case 'take':
      return $('[data-v="video"]').click()
    case 'still':
      return $('[data-v="snap"]').click()
    case 'seedScene':
      return $('[data-v="seed"]').click()
    case 'hold':
      return apply(s, { hold: !s.visHold })
    case 'settings':
      return apply(s, { settings: s.visSettings === false })
    case 'expand':
      return apply(s, { expanded: !s.visExpanded })
    case 'seed':
      return apply(s, { seed: 1 + ((s.visuals.seed + Math.floor(Math.random() * 99998)) % 99999) })
    case 'generate':
      return apply(s, { generate: true })
    case 'reset':
      return apply(s, { reset: true })
    case 'previous':
      if (s.visPast?.length) {
        s.visuals = s.visPast.pop()
        refresh()
      }
      return
    case 'keep':
      return hooks.keep(s)
    case 'wav':
      return hooks.mixdown()
    case 'snap':
      return output(s.p.name + ' - Visuals', 'png', await still(canvas))
    case 'video':
      return video()
  }
}
function init(options) {
  hooks = options
  panel = document.getElementById('visPanel')
  panel.innerHTML = controls()
  canvas = $('canvas')
  ctx = canvas.getContext('2d', { alpha: false })
  $('[data-v="video"]').hidden = $('[data-v="take"]').hidden = !videoFormat()
  $('#vsStage').addEventListener('pointermove', hud)
  window.addEventListener('keydown', theaterKey, true)
  panel.addEventListener('click', (e) => click(e).catch(hooks.fail))
  panel.addEventListener('input', change)
  panel.addEventListener('change', change)
  canvas.onpointerdown = canvas.onpointermove = pointer
  canvas.onpointerleave = () => {
    hover = -1
    dirty = true
  }
  canvas.onlostpointercapture = canvas.onpointercancel = canvas.onpointerup = release
  canvas.onkeydown = arrows
  canvas.ondblclick = (e) => {
    const [x, y] = pos(e)
    if (sceneBox && x < sceneBox.w && y < sceneBox.h) apply(current, { x: 0.5, y: 0.5 })
  }
  watch = new ResizeObserver(() => {
    dirty = true
  })
  watch.observe(canvas)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) deactivate()
    else dirty = true
  })
}
function deactivate() {
  cinema(false)
  film?.stop()
  paint.dispose?.()
  signal.release()
  active = false
  wasPlaying = false
  grab = null
  lastDraw = -1
  hover = -1
  pulse = 0
}
function sync(s) {
  const visible = s.tab === 'Visuals'
  const switched = s !== current
  if (switched || (!visible && active)) deactivate()
  current = s
  document.body.classList.toggle('visualizing', visible)
  panel.hidden = !visible
  // Canvas capture needs its own clock. A hidden or occluded compositor can
  // throttle requestAnimationFrame to a single frame a second on Windows.
  if (!visible || document.body.classList.contains('fold')) {
    clearInterval(clock)
    clock = null
  } else if (!clock)
    clock = setInterval(() => {
      try {
        tick(current, hooks.audio.now(), performance.now())
      } catch (e) {
        clearInterval(clock)
        clock = null
        deactivate()
        hooks.fail(e)
      }
    }, 1000 / 30)
  if (!visible) {
    document.body.classList.remove('vs-expanded')
    return
  }
  refresh()
  if (document.body.classList.contains('fold')) deactivate()
}
function draw(ctx, w, h, f, c) {
  const both = c.layout === 'both'
  const stacked = both && w < h * 1.18
  const width = both && !stacked ? Math.floor(Math.max(w * 0.53, w - Math.min(w * 0.47, h * 1.06))) : w
  const height = stacked ? Math.floor(h * 0.45) : h
  sceneBox = c.layout !== 'fifths' ? { w: width, h: height } : null
  wheelBox = c.layout !== 'scene' ? { x: both && !stacked ? width : 0, y: stacked ? height : 0 } : null
  const skin = palettes[c.palette]
  ctx.fillStyle = '#070911'
  ctx.fillRect(0, 0, w, h)
  if (sceneBox) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, width, height)
    ctx.clip()
    paint(ctx, width, height, f, c, skin)
    ctx.restore()
  }
  if (wheelBox) {
    const { x, y } = wheelBox
    ctx.save()
    ctx.translate(x, y)
    findPitch = drawAura(ctx, w - x, h - y, f, c, skin)
    ctx.restore()
    if (both) {
      ctx.fillStyle = '#b7c1ed2e'
      ctx.fillRect(x, y, x ? 1 : w, y ? 1 : h)
    }
  }
}
function tick(s, at, ms) {
  if (
    s.tab !== 'Visuals' ||
    s.performance ||
    document.hidden ||
    document.body.classList.contains('fold') ||
    !canvas.clientHeight
  ) {
    if (active) deactivate()
    return
  }
  if (current !== s) return
  if (!dirty && ms - lastDraw < 24) return
  const { audio, held } = hooks
  const w = film?.width || canvas.clientWidth,
    h = film?.height || canvas.clientHeight
  if (w < 2 || h < 2) return
  const freeze = s.visHold && active && frame
  if (
    !dirty &&
    active &&
    (freeze || (!audio.playing && !wasPlaying && !held.size && pulse <= 0 && ms - lastUpdate > 500)) &&
    !film
  )
    return
  if (held.size || audio.playing || wasPlaying) lastUpdate = ms
  if (film) {
    if (film.graph !== audio.graph || !audio.playing) film.stop()
    else {
      const timer = 'Stop · ' + Math.floor((ms - film.start) / 1000) + 's'
      const label = $('[data-v="video"] span')
      if (label.textContent !== timer) label.textContent = $('[data-v="take"] span').textContent = timer
    }
  }
  const dt = lastDraw < 0 ? 0 : Math.min(0.1, Math.max(0, (ms - lastDraw) / 1000))
  if (!freeze) {
    frame = signal.read(audio, s, at, ms, s.visuals, held)
    frame.at = at
    if (audio.playing && s.visuals.motion) s.visTime = (s.visTime || 0) + dt * s.visuals.speed
  }
  const c = animateLook(s.visuals, frame.at)
  if (!freeze) pulse = part(pulse - dt * 1.4)
  Object.assign(frame, {
    time: s.visTime || 0,
    dt: freeze ? 0 : dt,
    hover,
    focus: c.focus,
    x: c.x,
    y: c.y,
    pulse: c.motion ? pulse : 0,
  })
  const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(1700000 / (w * h)))
  const targetW = 2 * Math.round((w * ratio) / 2),
    targetH = 2 * Math.round((h * ratio) / 2)
  if (!film && (canvas.width !== targetW || canvas.height !== targetH)) {
    canvas.width = targetW
    canvas.height = targetH
  }
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0)
  draw(ctx, w, h, frame, c)
  const caption = s.visHold
    ? 'Held'
    : frame.pitchSource === 'audio'
      ? 'Estimated pitches'
      : frame.pitchSource === 'midi'
        ? 'MIDI' + (frame.chord ? ' · ' + frame.chord : '')
        : frame.playing
          ? 'Playing'
          : 'Space to play'
  const focus = hover >= 0 ? hover : c.focus
  const text =
    caption + (focus >= 0 ? '　' + (focus === c.focus ? 'Pinned · ' : '') + auraName(frame, focus) : '')
  if ($('#vsNotes').textContent !== text) $('#vsNotes').textContent = text
  $('#vsLive').style.background = palettes[c.palette][0]
  $('#vsLive').style.opacity = String(0.38 + 0.62 * frame.rms)
  lastDraw = ms
  active = true
  wasPlaying = audio.playing
  dirty = false
  revision++
}
export const visualPanel = {
  init,
  apply,
  sync,
  tick,
  cinema,
  closeExpanded(s) {
    if (s.tab === 'Visuals' && s.visExpanded) apply(s, { expanded: false })
  },
  get reading() {
    return active ? frame : null
  },
  get frames() {
    return revision
  },
  get recording() {
    return !!film
  },
}
