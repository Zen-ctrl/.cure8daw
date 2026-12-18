const clamp = (n) => Math.min(1, Math.max(0, n))
const angle = (h) => ((h % 360) + 360) % 360
const hexRGB = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16))
const rgbHex = (rgb) => '#' + rgb.map((n) => n.toString(16).padStart(2, '0')).join('')

export function normalizeHex(value) {
  const match = typeof value === 'string' && /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim())
  if (!match) return null
  const text = match[1].toLowerCase()
  return '#' + (text.length === 3 ? text.replace(/./g, '$&$&') : text)
}

// Hue is in degrees. Saturation and value are fractions of full intensity.
export function hsvHex(h, s, v) {
  const sector = angle(h) / 60
  return rgbHex(
    [5, 3, 1].map((offset) => {
      const k = (sector + offset) % 6
      return Math.round(255 * clamp(v) * (1 - clamp(s) * clamp(Math.min(k, 4 - k))))
    }),
  )
}

export function hexHsv(value, previous = [0, 0, 0]) {
  const hex = normalizeHex(value)
  if (!hex) return null
  const [r, g, b] = hexRGB(hex)
  const max = Math.max(r, g, b)
  const spread = max - Math.min(r, g, b)
  // Keep the chosen hue on grey and both coordinates at black so the picker
  // can return to the same color after desaturating or dimming to zero.
  if (!spread) return [previous[0], max ? 0 : previous[1], max / 255]
  const sector = max === r ? (g - b) / spread : max === g ? 2 + (b - r) / spread : 4 + (r - g) / spread
  return [angle(60 * sector), spread / max, max / 255]
}

export function wheelPoint(x, y, previousHue = 0, tolerance = 0) {
  const radius = Math.hypot(x, y)
  if (radius <= tolerance) return [previousHue, 0]
  return [angle((Math.atan2(y, x) * 180) / Math.PI), radius >= 1 - tolerance ? 1 : radius]
}

export function colorWheel(container, onChange) {
  const el = document.createElement('div')
  el.className = 'cw'
  el.innerHTML = `
    <div class="cw-disk" tabindex="0" role="slider" aria-label="Hue and saturation"
      aria-valuemin="0" aria-valuemax="359"
      aria-description="Left and right change hue. Up and down change saturation. Hold Shift for larger steps."
      title="← → Hue   ↑ ↓ Saturation   Shift for larger steps">
      <span class="cw-ring"></span>
    </div>
    <div class="cw-controls">
      <label class="cw-code">
        <span class="cw-swatch"></span>
        <input class="cw-hex" type="text" aria-label="Hex color" autocomplete="off" spellcheck="false"
          title="Hex color, for example #F9BA72 or #ABC">
        <span>HEX</span>
      </label>
      <label class="cw-bright">
        <span>Brightness</span><span class="cw-pct" aria-hidden="true"></span>
        <input class="cw-value" aria-label="Brightness" type="range" min="0" max="100" step="1">
      </label>
      <div class="cw-rgb">
        ${['Red', 'Green', 'Blue']
          .map(
            (name) =>
              `<label>${name[0]}<input type="number" min="0" max="255" step="1" inputmode="numeric" aria-label="${name}"></label>`,
          )
          .join('')}
      </div>
    </div>`
  container.replaceChildren(el)
  const listeners = new AbortController()
  const listen = (target, event, callback) =>
    target.addEventListener(event, callback, { signal: listeners.signal })
  const disk = el.querySelector('.cw-disk')
  const ring = el.querySelector('.cw-ring')
  const hex = el.querySelector('.cw-hex')
  const brightness = el.querySelector('.cw-value')
  const percent = el.querySelector('.cw-pct')
  const channels = [...el.querySelectorAll('.cw-rgb input')]
  let hsv = [0, 0, 1],
    color = '#ffffff',
    pointer = null,
    editing = null,
    beforeEdit = null

  function paint() {
    const [h, s, v] = hsv
    const degrees = Math.round(h) % 360
    const radians = (h * Math.PI) / 180
    const value = Math.round(v * 100)
    el.style.setProperty('--cw-color', color)
    ring.style.left = 50 + 50 * s * Math.cos(radians) + '%'
    ring.style.top = 50 + 50 * s * Math.sin(radians) + '%'
    disk.setAttribute('aria-valuenow', degrees)
    disk.setAttribute('aria-valuetext', `${degrees} degrees, ${Math.round(100 * s)}% saturation`)
    brightness.style.setProperty('--cw-stop', hsvHex(h, s, 1))
    brightness.value = value
    percent.textContent = v && !value ? '<1%' : value + '%'
    brightness.setAttribute('aria-valuetext', percent.textContent)
    if (editing !== hex) hex.value = color.toUpperCase()
    hexRGB(color).forEach((n, i) => {
      if (editing !== channels[i]) channels[i].value = n
    })
  }
  function publish(commit) {
    color = hsvHex(...hsv)
    paint()
    onChange(color, commit)
  }
  function move(e) {
    const r = disk.getBoundingClientRect()
    if (!r.width || !r.height) return
    const x = (2 * (e.clientX - r.left)) / r.width - 1
    const y = (2 * (e.clientY - r.top)) / r.height - 1
    // Pixel-rounded pointers must be able to hit neutral and 100% saturation.
    hsv = [...wheelPoint(x, y, hsv[0], 2 / r.width), hsv[2] || 1]
    publish(false)
  }
  listen(disk, 'pointerdown', (e) => {
    if (e.button !== 0 || pointer != null) return
    e.preventDefault()
    disk.focus({ preventScroll: true })
    pointer = e.pointerId
    if (e.isTrusted) disk.setPointerCapture(pointer)
    move(e)
  })
  listen(disk, 'pointermove', (e) => {
    if (pointer === e.pointerId) move(e)
  })
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    listen(disk, event, (e) => {
      if (pointer !== e.pointerId) return
      pointer = null
      publish(true)
    })
  }
  listen(disk, 'keydown', (e) => {
    const step = e.shiftKey ? 10 : 1
    let [h, s, v] = hsv
    if (e.key === 'ArrowLeft') h -= step
    else if (e.key === 'ArrowRight') h += step
    else if (e.key === 'ArrowUp') s += step / 100
    else if (e.key === 'ArrowDown') s -= step / 100
    else if (e.key === 'PageUp') h += 30
    else if (e.key === 'PageDown') h -= 30
    else if (e.key === 'Home') h = 0
    else if (e.key === 'End') h = 359
    else return
    e.preventDefault()
    e.stopPropagation()
    hsv = [angle(h), clamp(s), v || 1]
    publish(true)
  })
  listen(brightness, 'input', () => {
    hsv[2] = +brightness.value / 100
    publish(false)
  })
  listen(brightness, 'change', () => {
    hsv[2] = +brightness.value / 100
    publish(true)
  })

  function read(input) {
    if (input === hex) return normalizeHex(input.value)
    if (!input.value || !input.validity.valid) return null
    const rgb = hexRGB(color)
    rgb[channels.indexOf(input)] = input.valueAsNumber
    return rgbHex(rgb)
  }
  for (const input of [hex, ...channels]) {
    function finish(cancel = false) {
      const next = cancel ? null : read(input)
      const revert = !next && editing === input
      const changed = revert ? hsv !== beforeEdit : next && (editing === input || next !== color)
      if (revert) hsv = beforeEdit
      editing = null
      input.removeAttribute('aria-invalid')
      if (next && next !== color) hsv = hexHsv(next, hsv)
      if (changed) publish(true)
      else paint()
    }
    listen(input, 'input', () => {
      if (editing !== input) beforeEdit = hsv
      editing = input
      const next = read(input)
      input.setAttribute('aria-invalid', !next)
      if (!next || (input === hex && input.value.replace('#', '').trim().length < 6)) return
      hsv = hexHsv(next, hsv)
      publish(false)
    })
    listen(input, 'change', () => finish())
    listen(input, 'blur', () => {
      if (editing === input) finish()
    })
    listen(input, 'keydown', (e) => {
      if (e.key !== 'Enter' && !(e.key === 'Escape' && editing === input)) return
      e.preventDefault()
      e.stopPropagation()
      finish(e.key === 'Escape')
      input.select()
    })
  }
  paint()
  return {
    set(value) {
      const next = normalizeHex(value)
      if (!next || next === color) return
      editing?.removeAttribute('aria-invalid')
      editing = null
      color = next
      hsv = hexHsv(color, hsv)
      paint()
    },
    destroy() {
      listeners.abort()
      el.remove()
    },
  }
}
