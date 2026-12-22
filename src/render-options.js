import { bars } from './music.js'
import { encodeMix } from './sound.js'
import { formatLabels, mountExportFormat, validateExportFormat } from './export-format.js'

// Render options and instrument prints share the PCM encoder. Quick exports,
// recordings and other internal bounces retain their existing defaults.
export const defaultRender = Object.freeze({
  rate: 44100,
  bits: 16,
  channels: 2,
  dither: false,
  normalization: 'off',
  tail: 2.5,
})
const rates = [44100, 48000, 88200, 96000]
const depths = [16, 24, 32]
const tails = [0, 1, 2.5, 5, 10]
const peaks = { off: 'Keep mix level', '-1': 'Normalize peak to −1 dBFS', '-3': 'Normalize peak to −3 dBFS' }

function validate({ rate, bits, channels, dither, normalization, tail }) {
  if (
    !rates.includes(rate) ||
    !depths.includes(bits) ||
    ![1, 2].includes(channels) ||
    !tails.includes(tail) ||
    typeof dither !== 'boolean' ||
    (bits === 32 && dither) ||
    typeof normalization !== 'string' ||
    !Object.hasOwn(peaks, normalization)
  )
    throw Error('Choose valid WAV options.')
}

function fileSize(frames, { bits, channels }) {
  const bytes = frames * channels * (bits / 8)
  // The data size excludes RIFF's alignment byte, e.g. odd-length 24-bit mono.
  return (bits === 32 ? 58 : 44) + bytes + (bytes % 2)
}

export function renderPlan(project, options) {
  validate(options)
  if (options.format) validateExportFormat(options)
  const seconds = (bars(project) * 240) / project.bpm + options.tail
  const frames = Math.ceil(seconds * options.rate)
  const bytes = fileSize(frames, options) + (options.format === 'aiff' ? 10 : 0)
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 1800)
    throw Error('Render up to 30 minutes including the tail.')
  // Bound both the stereo offline buffer and the encoded bytes before allocating.
  if (frames > 86400000 || bytes > 512 * 1024 * 1024)
    throw Error(
      'This export needs too much memory. Try a lower sample rate or bit depth, or a shorter track.',
    )
  return { seconds, frames, bytes }
}

function header(frames, options) {
  const { rate, bits, channels } = options
  const stride = (bits / 8) * channels
  const float = bits === 32
  const bytes = new Uint8Array(fileSize(frames, options))
  const v = new DataView(bytes.buffer)
  const tag = (at, name) => {
    for (let i = 0; i < name.length; i++) v.setUint8(at + i, name.charCodeAt(i))
  }
  tag(0, 'RIFF')
  v.setUint32(4, bytes.length - 8, true)
  tag(8, 'WAVEfmt ')
  v.setUint32(16, float ? 18 : 16, true)
  v.setUint16(20, float ? 3 : 1, true)
  v.setUint16(22, channels, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * stride, true)
  v.setUint16(32, stride, true)
  v.setUint16(34, bits, true)
  if (float) {
    v.setUint16(36, 0, true)
    tag(38, 'fact')
    v.setUint32(42, 4, true)
    v.setUint32(46, frames, true)
  }
  const data = float ? 50 : 36
  tag(data, 'data')
  v.setUint32(data + 4, frames * stride, true)
  return { bytes, v, start: data + 8 }
}

const pause = () => globalThis.scheduler?.yield?.() ?? new Promise((resolve) => setTimeout(resolve, 0))
const clean = (x) => (Number.isFinite(x) ? x : 0)

export async function encodeExport(buffer, options, random = Math.random) {
  validate(options)
  const { channels, bits, dither, normalization } = options
  const frames = buffer.length
  if (
    buffer.sampleRate !== options.rate ||
    !Number.isInteger(frames) ||
    frames <= 0 ||
    frames > 86400000 ||
    fileSize(frames, options) > 512 * 1024 * 1024 ||
    ![1, 2].includes(buffer.numberOfChannels)
  )
    throw Error('The audio buffer does not match the requested WAV format.')
  if (channels === 2 && bits === 16 && !dither && normalization === 'off') return encodeMix(buffer)

  const left = buffer.getChannelData(0)
  const right = buffer.numberOfChannels === 1 ? left : buffer.getChannelData(1)
  const mono = channels === 1
  const sample = mono
    ? (i) => 0.5 * (clean(left[i]) + clean(right[i]))
    : (i) => clean((i & 1 ? right : left)[i >> 1])
  const count = frames * channels
  let gain = 1,
    deadline = performance.now() + 8
  if (normalization !== 'off') {
    let peak = 0
    for (let start = 0; start < count; start += 65536) {
      const end = Math.min(start + 65536, count)
      for (let i = start; i < end; i++) peak = Math.max(peak, Math.abs(sample(i)))
      if (performance.now() > deadline) {
        await pause()
        deadline = performance.now() + 8
      }
    }
    if (peak > 0) gain = 10 ** (Number(normalization) / 20) / peak
  }
  const { bytes, v, start } = header(frames, options)
  const max = bits === 16 ? 32767 : 8388607
  let at = start
  for (let offset = 0; offset < count; offset += 65536) {
    const end = Math.min(offset + 65536, count)
    for (let i = offset; i < end; i++) {
      const x = sample(i) * gain
      if (bits === 32) {
        // Preserve overs for downstream floating-point processing.
        v.setFloat32(at, x, true)
        at += 4
        continue
      }
      // Two independent uniform samples give triangular dither, ±1 LSB.
      const q = Math.round(x * max + (dither ? random() - random() : 0))
      const y = Math.max(-max - 1, Math.min(max, q))
      if (bits === 16) {
        v.setInt16(at, y, true)
        at += 2
      } else {
        bytes[at++] = y
        bytes[at++] = y >> 8
        bytes[at++] = y >> 16
      }
    }
    if (performance.now() > deadline) {
      await pause()
      deadline = performance.now() + 8
    }
  }
  return bytes
}

let last = defaultRender
export function resetRender() {
  last = defaultRender
}
export function openRenderOptions({ modal, opts, project, track, save }) {
  const sources = { wav: 'Full mix' }
  if (track) sources.stem = 'Selected track · ' + track.name
  modal(
    'Render options',
    `<section id="renderOptions">
    <div class="mixGrid">
      <label>Source<select id="mixSource">${opts(sources, 'wav')}</select></label>
      <label>Tail for echoes<select id="mixTail">${tails.map((t) => opts({ [t]: t === 1 ? '1 second' : t ? t + ' seconds' : 'No extra time' }, last.tail)).join('')}</select></label>
    </div>
    <div id="mixOptions"></div>
    <div id="mixSummary" role="status"></div>
    <div class="row">
      <button id="mixDefaults">Restore defaults</button>
      <span class="push"></span>
      <button id="mixCancel">Cancel</button>
      <button id="mixSave" class="primary">Export WAV</button>
    </div>
  </section>`,
  )
  const root = document.getElementById('renderOptions')
  const dialog = root.closest('dialog')
  const close = dialog.querySelector('[data-do="dismiss"]')
  const get = (name) => root.querySelector('#mix' + name)
  const controls = mountExportFormat(get('Options'), last)
  const read = () => ({ ...controls.read(), tail: +get('Tail').value })
  let active
  function preview() {
    if (active) return
    const selected = get('Source').value === 'stem'
    try {
      const settings = read()
      const { seconds, bytes } = renderPlan(
        selected ? { bpm: project.bpm, tracks: [track] } : project,
        settings,
      )
      const time = Math.ceil(seconds)
      const label = formatLabels[settings.format]
      const size = settings.bitrate
        ? 'About ' + ((seconds * settings.bitrate) / 8000).toFixed(1) + ' MB'
        : settings.format === 'flac'
          ? 'Lossless · size varies'
          : (bytes / 1000000).toFixed(1) + ' MB'
      get('Summary').textContent =
        `${label}  ·  ${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}  ·  ${size}`
      get('Save').textContent = 'Export ' + label
      get('Save').disabled = false
    } catch (error) {
      get('Summary').textContent = error.message
      get('Save').disabled = true
    }
  }
  function busy(value) {
    controls.setDisabled(value)
    for (const key of ['Defaults', 'Save', 'Source', 'Tail']) get(key).disabled = value
    close.disabled = value
    get('Cancel').disabled = false
    get('Cancel').textContent = value ? 'Stop' : 'Cancel'
  }
  root.onchange = preview
  get('Defaults').onclick = () => {
    last = defaultRender
    get('Tail').value = String(last.tail)
    controls.reset(last)
    preview()
  }
  get('Cancel').onclick = () => {
    if (!active) return dialog.close()
    if (!get('Cancel').disabled) {
      active.abort()
      get('Summary').textContent = 'Stopping after the current render step…'
    }
  }
  get('Save').onclick = async () => {
    if (active) return
    const settings = read(),
      op = get('Source').value
    active = new AbortController()
    const cancel = (e) => {
      e.preventDefault()
      get('Cancel').click()
    }
    dialog.addEventListener('cancel', cancel)
    busy(true)
    get('Summary').textContent = 'Rendering audio…'
    let message = '',
      lastProgress = -1
    try {
      const saved = await save(op, settings, {
        signal: active.signal,
        onProgress(fraction) {
          const percent = Math.round(fraction * 100)
          if (percent === lastProgress || active.signal.aborted) return
          lastProgress = percent
          get('Summary').textContent = 'Encoding ' + formatLabels[settings.format] + ' · ' + percent + '%'
        },
        saving() {
          get('Cancel').disabled = true
          get('Summary').textContent = 'Saving…'
        },
      })
      if (saved) {
        last = settings
        dialog.close()
      }
    } catch (error) {
      message = active.signal.aborted ? 'Export stopped.' : error.message || 'Export failed.'
    } finally {
      active = null
      dialog.removeEventListener('cancel', cancel)
      busy(false)
      preview()
      if (message) get('Summary').textContent = message
    }
  }
  preview()
}
