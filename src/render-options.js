import { bars } from './music.js'
import { encodeMix } from './sound.js'

// Internal bounces, recordings and the quick exports keep the existing codec.
// These choices apply only to a mix or track exported through Render options.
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
  const seconds = (bars(project) * 240) / project.bpm + options.tail
  const frames = Math.ceil(seconds * options.rate)
  const bytes = fileSize(frames, options)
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
export function openRenderOptions({ modal, btn, opts, project, track, save }) {
  const field = (id, title, choices, value) =>
    `<label>${title}<select id="${id}">${opts(choices, value)}</select></label>`
  const sources = { wav: 'Full mix' }
  if (track) sources.stem = 'Selected track · ' + track.name
  modal(
    'Render options',
    `<section id="renderOptions">
    ${field('mixSource', 'Source', sources, 'wav')}
    <div class="mixGrid">
    ${field('mixRate', 'Sample rate', Object.fromEntries(rates.map((r) => [r, r / 1000 + ' kHz'])), last.rate)}
    ${field('mixDepth', 'Bit depth', { 16: '16-bit PCM', 24: '24-bit PCM', 32: '32-bit float' }, last.bits)}
    ${field('mixChannels', 'Channels', { 2: 'Stereo', 1: 'Mono' }, last.channels)}
    <label>Tail<select id="mixTail">${tails.map((t) => opts({ [t]: t === 1 ? '1 second' : t ? t + ' seconds' : 'No extra time' }, last.tail)).join('')}</select></label>
    ${field('mixDither', 'Dither', { off: 'Off', tpdf: 'Triangular (TPDF)' }, last.dither ? 'tpdf' : 'off')}
    ${field('mixPeak', 'Output level', peaks, last.normalization)}
    </div>
    <p id="mixHint"></p>
    <div id="mixSummary" role="status"></div>
    <div class="row">
      <button id="mixDefaults">Restore defaults</button>
      <span class="push"></span>
      ${btn('dismiss', null, '', 'Cancel')}
      <button id="mixSave" class="primary">Export WAV</button>
    </div>
  </section>`,
  )
  const root = document.getElementById('renderOptions')
  const dialog = root.closest('dialog')
  const get = (name) => root.querySelector('#mix' + name)
  const read = () => ({
    rate: +get('Rate').value,
    bits: +get('Depth').value,
    channels: +get('Channels').value,
    dither: get('Dither').value === 'tpdf',
    normalization: get('Peak').value,
    tail: +get('Tail').value,
  })
  function preview() {
    const float = get('Depth').value === '32'
    get('Dither').disabled = float
    if (float) get('Dither').value = 'off'
    get('Hint').textContent =
      (float
        ? 'Floating point keeps extra headroom. Dither is off.'
        : 'Dither adds very quiet noise to smooth the last bit of a final export. Use it only once.') +
      ' The tail leaves room for echoes and reverb.'
    const selected = get('Source').value === 'stem'
    try {
      const { seconds, bytes } = renderPlan(
        selected ? { bpm: project.bpm, tracks: [track] } : project,
        read(),
      )
      const time = Math.ceil(seconds)
      get('Summary').textContent =
        `WAV  ·  ${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}  ·  ${(bytes / 1000000).toFixed(1)} MB`
      get('Save').disabled = false
    } catch (error) {
      get('Summary').textContent = error.message
      get('Save').disabled = true
    }
  }
  root.onchange = preview
  get('Defaults').onclick = () => {
    last = defaultRender
    openRenderOptions({ modal, btn, opts, project, track, save })
  }
  get('Save').onclick = async () => {
    if (dialog.inert) return
    const settings = read()
    const op = get('Source').value
    const prevent = (e) => e.preventDefault()
    dialog.addEventListener('cancel', prevent)
    dialog.inert = true
    get('Save').textContent = 'Rendering…'
    try {
      if (await save(op, settings)) {
        last = settings
        dialog.close()
      }
    } catch (error) {
      get('Summary').textContent = error.message || 'Export failed.'
    } finally {
      get('Save').textContent = 'Export WAV'
      dialog.inert = false
      dialog.removeEventListener('cancel', prevent)
    }
  }
  preview()
}
