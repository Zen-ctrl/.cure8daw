import { colorWheel } from './color-wheel.js'
import {
  groups,
  fields,
  defaults,
  normalizeTheme,
  imageInfo,
  maxImage,
  newTheme,
  palette,
  shuffleColors,
  lightMode,
  ratio,
  setCanvasColors,
} from './theme.js'
import { icon, escape as esc, refreshThemeCanvases } from './views.js'
import { keyHint } from './key-hints.js'

const api = window.studio
const doc = document.documentElement
const btn = (id, glyph, text = '', title = text) =>
  `<button type="button" data-th="${id}" title="${esc(title)}" aria-label="${esc(title)}">${glyph ? icon(glyph) : ''}${esc(text)}</button>`
const range = (id, label, unit, max) =>
  `<label class="th-range"><span>${label}</span><input type="range" aria-label="${label}" min="0" max="${max}" data-value="${id}"><output data-measure="${id}" data-unit="${unit}"></output></label>`
const section = (title, content) => `<div class="th-heading">${title}</div>${content}`
const colors = Object.entries(groups)
  .map(([title, fields]) =>
    section(
      title,
      '<div class="th-fields">' +
        Object.entries(fields)
          .map(
            ([key, [name]]) =>
              `<button data-field="${key}" title="Edit ${name}"><i></i>${name}${icon('LockKeyhole')}</button>`,
          )
          .join('') +
        '</div>',
    ),
  )
  .join('')
const html = `<div id="themeStudio">
  <div class="th-head th-row">${icon('Palette')}<b>Theme studio</b><span class="push"></span>
    ${btn('undo', 'Undo2', '', 'Undo theme edit · Ctrl+Z') + btn('redo', 'Redo2', '', 'Redo theme edit · Ctrl+Y') + btn('move', 'PanelLeft', '', 'Move panel to the other side') + btn('close', 'X', '', 'Cancel preview · Esc')}</div>
  <div class="th-name th-row"><input maxlength="52" id="themeName" spellcheck="false" aria-label="Theme name" placeholder="Theme name">${btn('save', 'Bookmark', 'Save', 'Save to My themes')}</div>
  <div class="th-tabs">${['Colors', 'Wallpaper', 'Library'].map((x) => btn('tab' + x, null, x)).join('')}</div>
  <div id="thBody">
    <div data-page="Colors">
      <label class="th-select">Preset<select id="thPreset" disabled></select></label>
      <label class="th-select">Layout<select id="thLayout"><option value="studio">Studio · left dock</option><option value="broadcast">Broadcast · right dock + meter</option><option value="sleeve">Sleeve · vinyl deck</option><option value="index">Index · graphic grid</option><option value="foundry">Foundry · editor above</option></select></label>
      <div class="th-row th-mode"><div class="th-seg">${btn('one', null, 'One color') + btn('all', null, 'All colors')}</div>
      <span class="push"></span>${btn('shuffle', 'Shuffle', 'Randomize')}</div>
      <div class="th-row th-current"><i></i><b id="thTarget"></b><span class="push"></span>${btn('light', null, 'Light') + btn('auto', null, 'Track color') + btn('lock', 'LockKeyhole', '', 'Lock during palette changes') + btn('resetColor', 'RotateCcw', '', 'Reset this color')}</div>
      <div id="thWheel"></div>
      <div id="thHint"></div>
      <div class="th-palette">${colors}</div>
      ${section('Shape', range('radius', 'Corner radius', 'px', 16))}
    </div>
    <div data-page="Wallpaper" hidden>
      <button id="thImage" data-th="picture"><span>${icon('ImagePlus')}<b>Choose or drop a background</b><small>PNG, JPG, WebP or GIF · Up to 8 MiB</small></span></button>
      <input type="file" id="thUpload" hidden accept="image/png,image/jpeg,image/gif,image/webp">
      <div class="th-row th-wallTools"><span id="thInfo"></span><span class="push"></span>${btn('remove', 'Trash2', 'Remove') + btn('picture', 'Upload', 'Browse')}</div>
      <label class="th-select">Show behind<select data-option="scope"><option value="studio">Whole studio</option><option value="timeline">Timeline</option><option value="sidebar">Co-producer</option><option value="editor">Editor</option></select></label>
      <label class="th-select">Image fit<select data-option="fit"><option value="cover">Fill</option><option value="contain">Fit</option><option value="tile">Tile</option></select></label>
      <label class="th-select">Position<select data-option="position">${['Center', 'Top', 'Bottom', 'Left', 'Right'].map((x) => '<option value="' + x.toLowerCase() + '">' + x + '</option>').join('')}</select></label>
      ${range('strength', 'Visibility', '%', 100) + range('blur', 'Blur', 'px', 25)}
      <label class="th-motion"><input id="thStill" type="checkbox">Use a still frame for animated images</label>
      <p>Wallpaper stays on this computer. Exported theme files include a copy of the image.</p>
    </div>
    <div data-page="Library" hidden>
      <div class="th-row th-transfer">${btn('import', 'Upload', 'Import file') + btn('export', 'Download', 'Export theme')}</div>
      <div class="th-heading">My themes</div><div id="thSaved" class="th-library"></div>
      <div class="th-heading">Included themes</div><div id="thIncluded" class="th-library"></div>
      <p>Choose a theme to preview it. You can also drop a .cure8theme file into the window.</p>
    </div>
  </div>
  <div id="thNotice" role="status" hidden></div><div id="thConfirm" class="th-row" hidden><span></span><span class="push"></span>${btn('no', null, 'Cancel') + btn('yes', null, 'Confirm')}</div>
  <div class="th-foot th-row">${btn('reset', 'RotateCcw', 'Default', 'Restore Studio theme')}<span class="push"></span>${btn('close', null, 'Cancel') + btn('apply', 'Check', 'Apply')}</div>
</div>`

const backdrop = document.createElement('div')
backdrop.id = 'themeBackdrop'
backdrop.hidden = true
const photo = document.createElement('div')
backdrop.append(photo)
document.body.prepend(backdrop)
let target = null
function place() {
  if (!target) return
  const { left, top, width, height } = target.getBoundingClientRect()
  Object.assign(backdrop.style, {
    left: left + 'px',
    top: top + 'px',
    width: width + 'px',
    height: height + 'px',
  })
}
const watcher = new ResizeObserver(place)
window.addEventListener('resize', place)
let lastPhoto = '',
  lastVisual,
  poster = null
async function preload(theme) {
  const { image, still } = theme.background
  if (!image || (poster?.image === image && (!still || poster.frame))) return
  const { w, h } = imageInfo(image)
  const img = new Image()
  img.src = image
  try {
    await img.decode()
  } catch {
    throw Error('The image did not decode. Choose another background.')
  }
  if (!still) {
    poster = { image }
    return
  }
  const scale = Math.min(1, 1920 / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.naturalWidth * scale))
  c.height = Math.max(1, Math.round(img.naturalHeight * scale))
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
  poster = { image, frame: c.toDataURL('image/webp', 0.94) }
}
function paint(theme) {
  const { colors: c, background: b, radius } = theme,
    mode = lightMode(c) ? 'light' : 'dark'
  const root = doc.style
  const image = b.still && poster?.image === b.image ? poster.frame : b.image
  const region = image && b.strength > 0 ? b.scope : ''
  const all = region === 'studio'
  doc.dataset.theme = mode
  doc.dataset.layout = theme.layout || 'studio'
  const fm = document.querySelector('#fmScope')
  if (fm) delete fm.dataset.ready
  root.colorScheme = mode
  root.setProperty('--radius', radius + 'px')
  for (const [key, hex] of Object.entries(c)) {
    if (hex === 'auto') {
      root.removeProperty('--' + key)
      continue
    }
    const opacity = { timeline: 1, editor: 0.89, sidebar: 0.86, track: 0.3, bar: 0.38, panel: 0.44 }[key]
    const fade = (all || region === key) && opacity ? b.strength * 0.01 * opacity : 0
    const value = fade
      ? hex +
        Math.round((1 - fade) * 255)
          .toString(16)
          .padStart(2, '0')
      : hex
    if (root.getPropertyValue('--' + key) !== value) root.setProperty('--' + key, value)
  }
  setCanvasColors(c)
  if (lastVisual?.notes !== c.notes || lastVisual?.wave !== c.wave || lastVisual.mode !== mode) {
    lastVisual = { mode, wave: c.wave, notes: c.notes }
    refreshThemeCanvases()
  }
  const area = { timeline: '#panes', sidebar: 'aside', editor: '#detail' }[region]
  const next = area ? document.querySelector(area) : null
  if (target !== next) {
    watcher.disconnect()
    target = next
    if (target) {
      watcher.observe(target)
      place()
    } else backdrop.removeAttribute('style')
  }
  backdrop.hidden = !region
  if (lastPhoto !== image) {
    photo.style.backgroundImage = image ? 'url("' + image + '")' : 'none'
    lastPhoto = image
  }
  photo.style.backgroundPosition = b.position
  photo.style.backgroundRepeat = b.fit === 'tile' ? 'repeat' : 'no-repeat'
  photo.style.backgroundSize = b.fit === 'tile' ? 'auto' : b.fit
  photo.style.filter = b.blur ? 'blur(' + b.blur + 'px)' : 'none'
  photo.style.inset = -b.blur * 2 + 'px'
}
let active = newTheme(),
  featured
export async function resetAppearance() {
  const theme = newTheme()
  await api.themes('apply', theme)
  active = theme
  paint(active)
}
export async function loadAppearance() {
  try {
    const saved = await api.themes('active')
    if (saved) {
      await preload(saved)
      active = saved
    }
  } catch {
    active = newTheme()
  }
  paint(active)
}
async function readDrop(file) {
  if (!file) return
  if (/\.(cure8theme|json)$/i.test(file.name)) {
    if (file.size > 12 * 1024 * 1024) throw Error('Choose a theme file up to 12 MiB.')
    let raw
    try {
      raw = JSON.parse((await file.text()).replace(/^\uFEFF/, ''))
    } catch {
      throw Error('Choose a valid .cure8theme file.')
    }
    return normalizeTheme(raw)
  }
  if (file.size > maxImage) throw Error('Choose an image up to 8 MiB.')
  const kind = file.name.split('.').pop().toLowerCase()
  const format = { jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', webp: 'webp', png: 'png' }[kind]
  if (!format || typeof format !== 'string') throw Error('Drop a theme file, PNG, JPG, WebP or GIF.')
  const image = 'data:image/' + format + ';base64,' + new Uint8Array(await file.arrayBuffer()).toBase64()
  imageInfo(image)
  return image
}
export function openThemes(toast, file) {
  const dlg = document.getElementById('dialog')
  if (dlg.open) return
  dlg.innerHTML = keyHint(html)
  const host = dlg.firstElementChild,
    $ = (s) => host.querySelector(s),
    $$ = (s) => Array.from(host.querySelectorAll(s)),
    action = (id) => $('[data-th="' + id + '"]')
  const originalPoster = poster
  let draft = active,
    last = active,
    key = 'green',
    whole = false,
    saved = [],
    page = 'Colors',
    pending,
    processing = false,
    previousImage,
    ready = false
  const locked = new Set(),
    back = [],
    forward = []
  const live = () => dlg.open && host.isConnected
  const name = $('#themeName')
  function say(text = '', error = false) {
    const n = $('#thNotice')
    n.textContent = text
    n.hidden = !text
    n.classList.toggle('th-error', error)
  }
  function confirm(message, fn) {
    $('#thConfirm span').textContent = message
    $('#thConfirm').hidden = !fn
    pending = fn
  }
  async function run(fn) {
    if (processing || !live()) return
    try {
      processing = true
      host.setAttribute('aria-busy', 'true')
      say()
      await fn()
    } catch (e) {
      say(e.message || String(e), true)
    } finally {
      processing = false
      host.removeAttribute('aria-busy')
    }
  }
  function tab(next) {
    page = next
    if (page === 'Library') highlights()
    for (const el of $$('[data-page]')) {
      const on = el.dataset.page === page
      el.hidden = !on
      action('tab' + el.dataset.page).setAttribute('aria-pressed', on)
    }
    $('#thBody').scrollTop = 0
  }
  function sameTheme(preset) {
    return (
      preset &&
      preset.name === draft.name &&
      preset.layout === draft.layout &&
      preset.radius === draft.radius &&
      Object.keys(preset.colors).every((k) => draft.colors[k] === preset.colors[k]) &&
      Object.keys(preset.background).every((k) => draft.background[k] === preset.background[k])
    )
  }
  function highlights() {
    for (const card of $$('.th-card button:first-child')) {
      const [kind, i] = card.dataset.th.split(':')
      const preset = (kind === 'saved' ? saved : featured)?.[+i]
      card.setAttribute('aria-pressed', !!sameTheme(preset))
    }
  }
  const wheel = colorWheel($('#thWheel'), (hex, commit) => {
    if (processing) return
    let colors
    if (whole) {
      colors = palette(hex, lightMode(draft.colors))
      for (const k of locked) colors[k] = draft.colors[k]
    } else colors = { ...draft.colors, [key]: hex }
    change({ ...draft, colors }, commit, false)
  })
  function sync(updatePicker = true) {
    const c = draft.colors,
      b = draft.background,
      focus = whole ? 'green' : key
    const value = c[focus] === 'auto' ? c.green : c[focus]
    if (updatePicker) wheel.set(value)
    if (featured) $('#thPreset').value = String(featured.findIndex(sameTheme))
    $('#thLayout').value = draft.layout || 'studio'
    if (name.value !== draft.name) name.value = draft.name
    action('undo').disabled = !back.length
    action('redo').disabled = !forward.length
    action('one').setAttribute('aria-pressed', !whole)
    action('all').setAttribute('aria-pressed', whole)
    action('shuffle').title = whole ? 'Randomize all unlocked colors' : 'Randomize ' + fields[key][0]
    action('light').hidden = !whole
    action('light').textContent = lightMode(c) ? 'Use dark' : 'Use light'
    action('light').title = action('light').textContent + ' surfaces'
    action('light').setAttribute('aria-label', action('light').title)
    action('auto').hidden = whole || defaults[key] !== 'auto'
    action('auto').setAttribute('aria-pressed', c[key] === 'auto')
    action('lock').hidden = whole
    action('lock').setAttribute('aria-pressed', locked.has(key))
    action('lock').title = locked.has(key) ? 'Unlock this color' : 'Lock during palette changes'
    $('#thTarget').textContent = whole ? 'Palette seed' : fields[key][0]
    $('.th-current i').style.backgroundColor = value
    const hint = $('#thHint')
    const warning = ratio(c.ink, c.panel) < 3 || ratio(c.ink, c.timeline) < 3
    hint.classList.toggle('th-error', warning)
    hint.textContent = warning
      ? 'Low text contrast. Adjust Text or the background.'
      : whole
        ? 'The wheel changes the full palette.' + (locked.size ? ' ' + locked.size + ' locked.' : '')
        : 'Pick a field below. Lock it to keep it during palette edits.'
    for (const el of $$('[data-field]')) {
      const k = el.dataset.field
      el.setAttribute('aria-pressed', !whole && k === key)
      el.classList.toggle('locked', locked.has(k))
      el.querySelector('i').style.background =
        c[k] === 'auto' ? 'linear-gradient(115deg,#fcac88 33%,#84bdff 33% 66%,#bc92f1 66%)' : c[k]
      el.title =
        fields[k][0] +
        ' · ' +
        (c[k] === 'auto' ? 'Track color' : c[k].toUpperCase()) +
        (locked.has(k) ? ' · Locked' : '')
    }
    for (const el of $$('[data-value]')) {
      const k = el.dataset.value,
        v = k === 'radius' ? draft.radius : b[k],
        o = $('[data-measure="' + k + '"]')
      el.value = v
      o.textContent = v + o.dataset.unit
    }
    for (const el of $$('[data-option]')) el.value = b[el.dataset.option]
    $('#thStill').checked = b.still
    for (const el of $$(
      '[data-page="Wallpaper"] input:not([type=file]),[data-page="Wallpaper"] select, [data-th=remove]',
    ))
      el.disabled = !b.image
    const source = b.still && poster?.image === b.image ? poster.frame : b.image
    if (previousImage !== source) {
      previousImage = source
      const pic = $('#thImage')
      pic.style.backgroundImage = source ? 'url("' + source + '")' : 'none'
      pic.querySelector('span').hidden = !!source
      pic.setAttribute('aria-label', source ? 'Replace wallpaper' : 'Choose wallpaper')
      const meta = source ? imageInfo(b.image) : null
      $('#thInfo').textContent = meta
        ? meta.type.toUpperCase() + '  ·  ' + meta.w + ' × ' + meta.h
        : 'No wallpaper'
    }
    $('#thImage').style.backgroundColor = c.bg
    $('#thImage').style.backgroundSize = b.fit === 'tile' ? '35% auto' : b.fit
    $('#thImage').style.backgroundRepeat = b.fit === 'tile' ? 'repeat' : 'no-repeat'
    $('#thImage').style.backgroundPosition = b.position
    if (page === 'Library') highlights()
    paint(draft)
  }
  function change(next, commit = true, updatePicker = true) {
    if (!live()) return
    say()
    confirm('')
    draft = next
    if (commit && last !== next) {
      back.push(last)
      while (back.length > 40) back.shift()
      // Many small edits share a wallpaper. Bound the history of large distinct images.
      let budget = 48 * 1024 * 1024
      const seen = new Set()
      for (let i = back.length - 1; i >= 0; i--) {
        const data = back[i].background.image
        if (!seen.has(data)) {
          budget -= data.length
          seen.add(data)
        }
        if (budget < 0) {
          back.splice(0, i + 1)
          break
        }
      }
      last = draft
      forward.length = 0
    }
    sync(updatePicker)
  }
  async function select(theme) {
    await preload(theme)
    if (!live()) return
    change(theme)
    if (page === 'Library') say('Previewing ' + theme.name + '. Apply to keep it.')
  }
  async function drop(file) {
    const value = await readDrop(file)
    if (!value) return
    if (typeof value === 'string') {
      const next = {
        ...draft,
        background: {
          ...draft.background,
          image: value,
          strength: draft.background.strength || 45,
          still: false,
        },
      }
      await select(next)
      tab('Wallpaper')
    } else {
      await select(value)
      tab('Colors')
      say('Previewing ' + value.name + '. Apply to keep it.')
    }
  }
  function close(keep = false) {
    if (!keep) {
      poster = originalPoster
      paint(active)
    }
    wheel.destroy()
    dlg.oncancel = null
    dlg.close()
    host.remove()
    if (!active.background.image) poster = null
  }
  function history(source, dest) {
    return run(async () => {
      confirm('')
      const next = source.at(-1)
      if (!next) return
      await preload(next)
      dest.push(last)
      last = draft = source.pop()
      sync()
    })
  }
  function cards(id, list, mine = false) {
    const root = $(id)
    root.replaceChildren()
    if (!list.length) {
      root.innerHTML = '<p>Give your palette a name and choose Save to add it here.</p>'
      return
    }
    for (const [i, t] of list.entries()) {
      const card = document.createElement('div'),
        c = t.colors
      card.className = 'th-card'
      if (t.background.image.startsWith('data:image/gif;')) card.classList.add('has-motion')
      const swatches = [c.green, c.red, c.meter, c.playhead, c.ink]
      card.innerHTML = `<button data-th="${mine ? 'saved' : 'included'}:${i}" title="${esc(t.name)}"><div class="th-mini"><i></i><div>${swatches.map((color) => '<b style="background:' + color + '"></b>').join('')}</div></div><strong>${esc(t.name)}</strong></button>${mine ? btn('delete:' + i, 'Trash2', '', 'Remove ' + t.name) : ''}`
      const block = card.querySelector('.th-mini')
      block.style.backgroundColor = c.panel
      block.style.setProperty('--mini', c.green)
      block.style.setProperty('--mini-tile', c.tile)
      if (t.background.image) {
        // Lazy thumbnails keep the library from playing dozens of GIFs at once.
        const img = document.createElement('img')
        img.loading = 'lazy'
        img.alt = ''
        img.onload = () => {
          const surface = document.createElement('canvas')
          surface.width = 180
          surface.height = 90
          surface.getContext('2d').drawImage(img, 0, 0, 180, 90)
          img.replaceWith(surface)
        }
        img.src = t.background.image
        block.prepend(img)
      }
      root.append(card)
    }
  }
  function save(theme) {
    return run(async () => {
      saved = await api.themes('save', theme)
      cards('#thSaved', saved, true)
      highlights()
      say('Saved ' + theme.name + ' in My themes.')
    })
  }
  async function click(id) {
    if (processing || !ready) return
    const [cmd, i] = id.split(':')
    const ok = pending
    say()
    confirm('')
    if (cmd.startsWith('tab')) return tab(cmd.slice(3))
    switch (cmd) {
      case 'yes':
        return ok?.()
      case 'no':
        return
      case 'close':
        return close()
      case 'move':
        host.classList.toggle('th-left')
        return
      case 'undo':
        return history(back, forward)
      case 'redo':
        return history(forward, back)
      case 'one':
      case 'all':
        whole = cmd === 'all'
        sync()
        return
      case 'light': {
        const nextLight = !lightMode(draft.colors)
        const colors = palette(draft.colors.green, nextLight)
        // Keep the hue and shift brightness if it would be unreadable on the new surface.
        if (ratio(colors.green, colors.panel) < 3) {
          const to = nextLight ? 0 : 255
          colors.green = colors.green.replace(/[a-f0-9]{2}/g, (v) =>
            Math.round(parseInt(v, 16) * 0.4 + to * 0.6)
              .toString(16)
              .padStart(2, '0'),
          )
        }
        for (const k of locked) colors[k] = draft.colors[k]
        return change({ ...draft, colors })
      }
      case 'shuffle':
        return change({ ...draft, colors: shuffleColors(draft.colors, whole ? 'all' : key, locked) })
      case 'resetColor': {
        const colors = { ...draft.colors }
        for (const k of Object.keys(colors)) if (whole ? !locked.has(k) : k === key) colors[k] = defaults[k]
        return change({ ...draft, colors })
      }
      case 'reset':
        whole = false
        key = 'green'
        return change(newTheme())
      case 'lock':
        locked.has(key) ? locked.delete(key) : locked.add(key)
        sync()
        return
      case 'auto':
        return change({ ...draft, colors: { ...draft.colors, [key]: 'auto' } })
      case 'picture':
        return $('#thUpload').click()
      case 'remove':
        return change({ ...draft, background: { ...draft.background, image: '', still: false } })
      case 'included':
      case 'saved':
        return run(() => select((cmd === 'saved' ? saved : featured)[+i]))
      case 'delete': {
        const target = saved[+i]
        return confirm('Remove “' + target.name + '” from My themes?', () =>
          run(async () => {
            saved = await api.themes('delete', target.name)
            cards('#thSaved', saved, true)
            say('Removed ' + target.name + '.')
          }),
        )
      }
      case 'import':
        return run(async () => {
          const t = await api.themes('import')
          if (t) {
            await select(t)
            tab('Colors')
            say('Previewing ' + t.name + '. Apply to keep it.')
          }
        })
      case 'export':
        return run(async () => {
          if (await api.themes('export', normalizeTheme(draft))) say('Theme exported with its background.')
        })
      case 'save': {
        const t = normalizeTheme(draft)
        if (saved.some((v) => v.name.toLowerCase() === t.name.toLowerCase()))
          return confirm('Replace “' + t.name + '” in My themes?', () => save(t))
        return save(t)
      }
      case 'apply':
        return run(async () => {
          const t = normalizeTheme(draft)
          await api.themes('apply', t)
          active = t
          close(true)
          toast('Applied ' + active.name)
        })
    }
  }
  host.onclick = (e) => {
    const field = e.target.closest('[data-field]')
    if (field && !processing) {
      confirm('')
      key = field.dataset.field
      whole = false
      sync()
      $('#thBody').scrollTop = 0
      return
    }
    const el = e.target.closest('[data-th]')
    if (el) click(el.dataset.th).catch((e) => say(e.message, true))
  }
  host.onkeydown = (e) => {
    if (processing) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    e.stopPropagation()
    const k = e.key.toLowerCase()
    if (e.ctrlKey || e.metaKey) {
      if (k === 's') {
        e.preventDefault()
        action('save').click()
      }
      if (['z', 'y'].includes(k) && !e.target.matches('input[type=text],input[type=number],#themeName')) {
        e.preventDefault()
        action(k === 'y' || e.shiftKey ? 'redo' : 'undo').click()
      }
    }
  }
  name.oninput = () => {
    draft = { ...draft, name: name.value }
    confirm('')
    say()
  }
  $('#thPreset').onchange = (e) => {
    const t = featured?.[Number(e.target.value)]
    if (t) run(() => select(t))
  }
  $('#thLayout').onchange = (e) =>
    change({ ...draft, layout: e.target.value === 'broadcast' ? 'broadcast' : undefined })
  name.onchange = () => change({ ...draft, name: name.value })
  $('#thUpload').onchange = (e) => {
    const f = e.target.files[0]
    e.target.value = ''
    if (f) run(() => drop(f))
  }
  $('#thStill').onchange = (e) =>
    run(() => select({ ...draft, background: { ...draft.background, still: e.target.checked } }))
  for (const el of $$('[data-option]'))
    el.onchange = () =>
      change({ ...draft, background: { ...draft.background, [el.dataset.option]: el.value } })
  for (const el of $$('[data-value]')) {
    const k = el.dataset.value
    const adjust = (commit) =>
      change(
        k === 'radius'
          ? { ...draft, radius: +el.value }
          : { ...draft, background: { ...draft.background, [k]: +el.value } },
        commit,
      )
    el.oninput = () => adjust(false)
    el.onchange = () => adjust(true)
  }
  dlg.oncancel = (e) => {
    e.preventDefault()
    if (!processing) close()
  }
  host.ondragover = (e) => {
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'copy'
  }
  host.ondrop = (e) => {
    e.preventDefault()
    e.stopPropagation()
    const f = e.dataTransfer.files[0]
    if (f) run(() => drop(f))
  }
  dlg.showModal()
  tab('Colors')
  sync()
  action('tabColors').focus()
  host.setAttribute('aria-busy', 'true')
  const load = async () => {
    try {
      const [built, lib] = await Promise.all([
        featured || api.themes('bundled'),
        api.themes('load').catch(() => null),
      ])
      if (!live()) return
      featured = built
      const chooser = $('#thPreset')
      chooser.innerHTML =
        '<option value="-1" disabled>Custom</option>' +
        featured.map((t, i) => `<option value="${i}">${esc(t.name)}</option>`).join('')
      chooser.disabled = false
      saved = lib?.saved || []
      cards('#thIncluded', featured)
      cards('#thSaved', saved, true)
      sync()
      if (!lib) say('Local library unavailable. You can still export a theme file.', true)
    } catch (e) {
      say(e.message, true)
    } finally {
      if (live()) {
        host.removeAttribute('aria-busy')
        ready = true
        if (file) await run(() => drop(file))
      }
    }
  }
  void load()
}
