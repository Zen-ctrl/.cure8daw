import { tones, voices } from './mascot-voice.js'
import { studioBuddy } from './mascot-art.js'

const key = 'cure8.mascot.v1'
const photoKey = key + '.image'
const fresh = () => ({
  enabled: false,
  play: false,
  tone: 'professional',
  voice: 'standard',
  custom: '',
  appearance: 'studio',
  position: 'right',
  x: 0.88,
  y: 0.7,
  paused: false,
})
const positions = { right: 'Right side', left: 'Left side', center: 'Center', floating: 'Floating' }
const appearance = { studio: 'Studio synth', upload: 'My image' }
const maxBytes = 512 * 1024
const clamp = (v, max) => Math.max(0, Math.min(max, v))
const previewText = {
  listening: 'Listening to the mix…',
  waiting: 'Checking the groove…',
  idea: 'Give the snare one beat of space.',
  error: 'That part is silent. Check its mute button.',
}

function read() {
  const prefs = fresh()
  try {
    const data = JSON.parse(localStorage.getItem(key))
    if (data && typeof data === 'object') {
      for (const k of ['enabled', 'play', 'paused']) prefs[k] = data[k] === true
      for (const k of ['x', 'y']) if (Number.isFinite(data[k])) prefs[k] = clamp(data[k], 1)
      for (const [k, items] of Object.entries({
        tone: tones,
        voice: voices,
        position: positions,
        appearance,
      }))
        if (typeof data[k] === 'string' && Object.hasOwn(items, data[k])) prefs[k] = data[k]
      if (typeof data.custom === 'string') prefs.custom = data.custom.slice(0, 180)
    }
  } catch {}
  return prefs
}

// Even a corrupted local preference can only become a small raster data image.
function checked(data) {
  if (typeof data !== 'string' || data.length > Math.ceil(maxBytes / 3) * 4 + 24) return ''
  const parts = /^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data)
  if (!parts) return ''
  try {
    const bytes = atob(parts[2])
    if (bytes.length > maxBytes) return ''
    const valid = {
      png: bytes.startsWith('\x89PNG\r\n\x1a\n'),
      jpeg: bytes.startsWith('\xff\xd8\xff'),
      gif: bytes.startsWith('GIF87a') || bytes.startsWith('GIF89a'),
      webp: bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP',
    }
    return valid[parts[1]] ? data : ''
  } catch {
    return ''
  }
}

async function fromFile(file) {
  const message = 'Choose a PNG, JPG, GIF or WebP up to 512 KB.'
  if (!/^image\/(png|gif|jpeg|webp)$/.test(file.type) || !file.size || file.size > maxBytes)
    throw Error(message)
  const data = checked(
    await new Promise((ok, fail) => {
      const reader = new FileReader()
      reader.onload = () => ok(reader.result)
      reader.onerror = () => fail(Error('Could not read this image.'))
      reader.readAsDataURL(file)
    }),
  )
  if (!data) throw Error(message)
  const img = new Image()
  img.src = data
  try {
    await img.decode()
  } catch {
    throw Error('This image could not be decoded. Try a different file.')
  }
  if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth > 2048 || img.naturalHeight > 2048)
    throw Error('Use an image no wider or taller than 2,048 pixels.')
  return data
}

export function createMascot({ modal, dlg, esc, openWizard }) {
  let state = read(),
    data = null,
    clear = null
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const prefs = () => ({
    enabled: state.enabled,
    play: state.play,
    tone: state.tone,
    voice: state.voice,
    custom: state.voice === 'custom' ? state.custom : '',
  })
  const dismiss = () => clear?.()
  const image = () => {
    if (data === null) {
      try {
        data = checked(localStorage.getItem(photoKey))
      } catch {
        data = ''
      }
    }
    return data
  }
  const save = () => {
    try {
      localStorage.setItem(key, JSON.stringify(state))
      return true
    } catch {
      return false
    }
  }

  function draw(container, id) {
    container.dataset.paused = String(state.paused || motion.matches)
    if (state.appearance !== 'upload' || !image()) {
      container.innerHTML = studioBuddy(id)
      return
    }
    const img = new Image()
    img.draggable = false
    img.alt = ''
    container.replaceChildren(img)
    if (state.paused || motion.matches) {
      // A frozen raster also pauses animated GIF, APNG and WebP playback.
      img.hidden = true
      img.onload = () => {
        if (img.parentElement !== container) return
        const canvas = document.createElement('canvas')
        const scale = 180 / Math.max(img.naturalWidth, img.naturalHeight)
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
        img.replaceWith(canvas)
      }
    }
    img.onerror = () => {
      if (img.parentElement === container) container.innerHTML = studioBuddy(id)
    }
    img.src = image()
  }

  function say(mode, message, host = null, timeout = 0) {
    dismiss()
    if (!state.enabled || !Object.hasOwn(previewText, mode)) return
    const inside = host && dlg.open && dlg.contains(host)
    if ((host && !inside) || (!inside && dlg.open)) return
    const root = document.createElement('aside')
    root.id = 'mascot'
    root.dataset.mode = mode
    root.setAttribute('aria-label', 'Studio companion')
    root.innerHTML = `<div class="mcSpeech">
      <span id="mascotMessage" role="status" translate="no"></span>
      <div class="mcTools">
        <button id="mascotPause" type="button"></button>
        <button id="mascotDisable" type="button">Turn off</button>
      </div>
    </div>
    <button id="mascotFace" class="mcCharacter" type="button" aria-label="${inside ? 'Show or hide message' : 'Open Critiquing Wizard'}. Drag or use arrow keys to move."></button>
    <button id="mascotHide" type="button" title="Hide for now" aria-label="Hide for now">×</button>`
    const get = (id) => root.querySelector('#mascot' + id)
    root.onclick = (e) => e.stopPropagation()
    const face = get('Face')
    const redraw = () => {
      draw(face, 'mcActive')
      get('Pause').textContent = state.paused ? 'Resume motion' : 'Pause motion'
      get('Pause').hidden = motion.matches
    }
    redraw()
    // Attach directly to the dialog to stay out of the temporarily inert analysis form.
    ;(inside ? dlg : document.body).append(root)
    if (inside && root.showPopover) {
      root.popover = 'manual'
      try {
        root.showPopover()
      } catch {
        root.removeAttribute('popover')
      }
    }
    get('Message').textContent = String(message || previewText[mode]).slice(0, 360)
    const place = () => {
      root.dataset.place = state.position
      const dx = Math.max(0, innerWidth - root.offsetWidth - 16)
      const dy = Math.max(0, innerHeight - root.offsetHeight - 16)
      const floating = state.position === 'floating'
      const x = floating ? state.x : state.position === 'left' ? 0 : state.position === 'center' ? 0.5 : 1
      const y = floating ? state.y : state.position === 'center' ? 0.5 : 0.82
      const left = 8 + dx * x
      let top = 8 + dy * y
      if (inside) {
        // The preview transport remains usable even when a position saved on
        // a larger monitor would put the bubble right on top of its buttons.
        const controls = [...dlg.querySelectorAll('#critPlay, #critStopPreview')]
          .map((el) => (el.closest('label') || el).getBoundingClientRect())
          .filter((rect) => rect.width && left < rect.right && left + root.offsetWidth > rect.left)
        if (controls.some((rect) => top < rect.bottom && top + root.offsetHeight > rect.top)) {
          const above = Math.min(...controls.map((rect) => rect.top)) - root.offsetHeight - 8
          const below = Math.max(...controls.map((rect) => rect.bottom)) + 8
          top = above >= 8 ? above : Math.min(8 + dy, below)
        }
      }
      root.style.left = left + 'px'
      root.style.top = top + 'px'
    }
    function move(x, y) {
      state.position = 'floating'
      state.x = clamp((x - 8) / Math.max(1, innerWidth - root.offsetWidth - 16), 1)
      state.y = clamp((y - 8) / Math.max(1, innerHeight - root.offsetHeight - 16), 1)
      place()
    }
    let timer,
      drag,
      suppress = false
    const endTimer = () => clearTimeout(timer)
    const expire = () => {
      endTimer()
      if (!inside || mode === 'idea' || mode === 'error')
        timer = setTimeout(dismiss, timeout || (mode === 'idea' ? 20000 : 14000))
    }
    root.onmouseenter = root.onfocusin = endTimer
    root.onmouseleave = root.onfocusout = expire
    face.onpointerdown = (e) => {
      if (e.button !== 0) return
      suppress = false
      drag = { x: e.clientX, y: e.clientY, left: root.offsetLeft, top: root.offsetTop, pointer: e.pointerId }
      face.setPointerCapture(e.pointerId)
    }
    face.onpointermove = (e) => {
      if (!drag || e.pointerId !== drag.pointer) return
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y
      if (!suppress && Math.hypot(dx, dy) < 5) return
      suppress = true
      move(drag.left + dx, drag.top + dy)
    }
    face.onpointerup =
      face.onpointercancel =
      face.onlostpointercapture =
        () => {
          if (drag && suppress) save()
          drag = null
        }
    face.onkeydown = (e) => {
      const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
      if (!direction) return
      e.stopPropagation()
      e.preventDefault()
      move(root.offsetLeft + direction[0] * 20, root.offsetTop + direction[1] * 20)
      save()
    }
    face.onclick = (e) => {
      if (suppress && e.detail) {
        suppress = false
        return
      }
      if (inside) {
        root.classList.toggle('mcCompact')
        place()
      } else {
        dismiss()
        openWizard()
      }
    }
    get('Hide').onclick = dismiss
    get('Pause').onclick = () => {
      state.paused = !state.paused
      save()
      redraw()
    }
    get('Disable').onclick = () => {
      state.enabled = false
      save()
      dismiss()
    }
    root.onkeydown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        e.preventDefault()
        dismiss()
      }
    }
    const observer = new MutationObserver(() => {
      if (inside && !dlg.open) {
        const restore =
          mode === 'idea' && root.isConnected && host.isConnected && !root.classList.contains('mcCompact')
        dismiss()
        if (restore) say('idea', message, null, 8000)
      } else if (!root.isConnected || (inside ? !host.isConnected : dlg.open)) dismiss()
    })
    observer.observe(dlg, { attributes: true, attributeFilter: ['open'], childList: true, subtree: !!inside })
    const resize = new ResizeObserver(place)
    resize.observe(root)
    if (inside) {
      resize.observe(dlg)
      for (const control of dlg.querySelectorAll('#critPlay, #critStopPreview')) resize.observe(control)
      dlg.addEventListener('scroll', place)
    }
    window.addEventListener('resize', place)
    motion.addEventListener('change', redraw)
    clear = () => {
      clear = null
      observer.disconnect()
      resize.disconnect()
      if (inside) dlg.removeEventListener('scroll', place)
      window.removeEventListener('resize', place)
      motion.removeEventListener('change', redraw)
      root.remove()
      endTimer()
    }
    place()
    expire()
  }

  function settings() {
    dismiss()
    const options = (entries) =>
      Object.entries(entries)
        .map(([id, label]) => `<option value="${id}">${esc(label)}</option>`)
        .join('')
    modal(
      'Mascot settings',
      `<section id="mascotSettings">
      <div class="mcSettingsTop">
        <div class="mcSample" data-mode="idea">
          <div class="mcCharacter" aria-hidden="true"></div>
          <button type="button" id="mascotPreview">Preview</button>
        </div>
        <div class="mcChecks">
          <label><input type="checkbox" id="mascotEnabled"> Show the mascot</label>
          <label><input type="checkbox" id="mascotPlay"> Play the passage during review</label>
          <label><input type="checkbox" id="mascotPaused"> Pause motion</label>
          <p id="mascotHint" aria-live="polite">Drag the character or focus it and use the arrow keys to move it.</p>
        </div>
      </div>
      <div class="mcColumns">
        <label>Character<select id="mascotAppearance">${options(appearance)}</select></label>
        <label>Position<select id="mascotPosition">${options(positions)}</select></label>
      </div>
      <div id="mascotPhoto">
        <label>Local image · PNG, JPG, GIF or WebP up to 512 KB<input type="file" accept="image/png,image/jpeg,image/gif,image/webp" id="mascotFile"></label>
        <button type="button" id="mascotForget">Forget image</button>
      </div>
      <div class="mcColumns">
        <label>Tone<select id="mascotTone">${options(tones)}</select></label>
        <label>Writing style<select id="mascotVoice">${options(voices)}</select></label>
      </div>
      <label id="mascotPrompt">Describe the writing style
        <textarea id="mascotCustom" maxlength="180" rows="2" placeholder="Keep it short and use studio terms."></textarea>
        <span>Up to 180 characters. This instruction may go to the model you connect. Leave out private details.</span>
      </label>
      <p>Choices save on this device. The picture stays here. Turn the mascot off any time or reset to remove your saved choices.</p>
      <div id="mascotStatus" role="status"></div>
      <div class="row"><button type="button" id="mascotReset">Reset all</button><button id="mascotDone" type="button" class="primary">Done</button></div>
    </section>`,
    )
    const root = dlg.querySelector('#mascotSettings')
    root.onclick = (e) => e.stopPropagation()
    const el = (id) => root.querySelector('#mascot' + id)
    const sample = root.querySelector('.mcSample')
    const status = (text) => {
      el('Status').textContent = text
    }
    const commit = () => status(save() ? '' : 'Storage unavailable. Changes apply for this session only.')
    const toggles = { Enabled: 'enabled', Play: 'play', Paused: 'paused' }
    const menus = { Position: 'position', Tone: 'tone', Voice: 'voice', Appearance: 'appearance' }
    let request = 0
    const refresh = () => {
      for (const [id, k] of Object.entries(toggles)) el(id).checked = state[k]
      for (const [id, k] of Object.entries(menus)) el(id).value = state[k]
      el('Custom').value = state.custom
      el('Prompt').hidden = state.voice !== 'custom'
      el('Photo').hidden = state.appearance !== 'upload'
      el('Forget').disabled = !image()
      if (state.appearance === 'upload' && !image())
        el('Hint').textContent = 'Choose an image below to replace the studio synth.'
      else
        el('Hint').textContent = motion.matches
          ? 'Motion is reduced by your device settings.'
          : 'Drag the character or focus it and use the arrow keys to move it.'
      draw(sample.querySelector('.mcCharacter'), 'mcDemo')
    }
    for (const [id, k] of Object.entries(toggles))
      el(id).onchange = (e) => {
        state[k] = e.target.checked
        commit()
        refresh()
      }
    for (const [id, k] of Object.entries(menus))
      el(id).onchange = (e) => {
        if (k === 'appearance') request++
        state[k] = e.target.value
        commit()
        refresh()
      }
    el('Custom').oninput = (e) => {
      state.custom = e.target.value.slice(0, 180)
      commit()
    }
    el('Preview').onclick = () => {
      const modes = ['idea', 'listening', 'waiting', 'error']
      const next = modes[(modes.indexOf(sample.dataset.mode) + 1) % modes.length]
      sample.dataset.mode = next
      el('Hint').textContent = previewText[next]
    }
    el('File').onchange = async (e) => {
      const file = e.target.files[0]
      e.target.value = ''
      if (!file) return
      const version = ++request
      status('Reading image…')
      const valid = () => version === request && root.isConnected && dlg.open
      try {
        const next = await fromFile(file)
        if (!valid()) return
        try {
          localStorage.setItem(photoKey, next)
        } catch {
          throw Error('Could not store this image. Try a smaller file.')
        }
        data = next
        state.appearance = 'upload'
        commit()
        refresh()
      } catch (e) {
        if (valid()) status(e.message)
      }
    }
    function forget(all) {
      request++
      data = ''
      state.appearance = 'studio'
      if (all) state = fresh()
      status('')
      try {
        localStorage.removeItem(photoKey)
        if (all) localStorage.removeItem(key)
        else commit()
      } catch {
        status('The saved data could not be removed. Check device storage.')
      }
      refresh()
    }
    el('Forget').onclick = () => forget(false)
    el('Reset').onclick = () => forget(true)
    el('Done').onclick = () => dlg.close()
    refresh()
  }
  return { settings, prefs, say, dismiss }
}
