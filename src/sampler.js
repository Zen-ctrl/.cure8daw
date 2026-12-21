import { clipWindow } from './reverse-clip.js'
import { pitchName } from './music.js'

// Copy only the chosen frames. Project recordings may be minutes long and
// shared by other tabs. Never reverse or normalize the underlying buffer.
export function sampleRegion(ctx, buffer, start, end, reverse = false, normalize = false) {
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end > buffer.length ||
    end <= start ||
    end - start > buffer.sampleRate * 15 ||
    ![1, 2].includes(buffer.numberOfChannels)
  )
    throw Error('Choose a mono or stereo region up to 15 seconds long.')
  const out = ctx.createBuffer(buffer.numberOfChannels, end - start, buffer.sampleRate)
  let peak = 0
  for (let i = 0; i < out.numberOfChannels; i++) {
    const dest = out.getChannelData(i)
    dest.set(buffer.getChannelData(i).subarray(start, end))
    if (reverse) dest.reverse()
    for (const x of dest) peak = Math.max(peak, Math.abs(x))
  }
  if (!Number.isFinite(peak) || peak < 1 / 32767) throw Error('The selected region is silent or unreadable.')
  if (normalize)
    for (let i = 0; i < out.numberOfChannels; i++) {
      const samples = out.getChannelData(i)
      for (let f = 0; f < samples.length; f++) samples[f] *= 0.96 / peak
    }
  return out
}
export function clipSample(ctx, { clip, buffer }, bpm) {
  let { start, end, reversed } = clipWindow(buffer, clip, (clip.duration * 60) / bpm)
  end = Math.min(end, buffer.length)
  const max = 15 * buffer.sampleRate
  if (reversed) start = Math.max(start, end - max)
  else end = Math.min(start + max, end)
  return sampleRegion(ctx, buffer, start, end, reversed)
}
export function samplerMarkup(hasClip) {
  return `<div id="samplerPanel">
  <div class="row">${hasClip ? '<button id="sampleClip">Use selected audio</button>' : ''}<span id="sampleName" class="cut">Load a sound or drop a file here</span><span class="push"></span><output id="sliceTime"></output></div>
  <canvas width="1200" height="144" aria-label="Drag the nearest edge to trim the recording"></canvas>
  <div class="sampleControls">
   <label>Start<input type="range" id="sliceStart" min="0" max="1000" value="0"></label>
   <label>End<input type="range" id="sliceEnd" min="0" max="1000" value="1000"></label>
   <button id="sliceReset">Full region</button>
  </div>
  <div class="sampleControls">
    <select aria-label="Playback" id="sampleMode"><option value="gate">Follow note length</option><option value="shot">One shot</option><option value="loop">Loop while held</option></select>
    <label><input type="checkbox" id="sampleReverse"> Reverse</label>
    <label><input type="checkbox" id="sampleLevel"> Normalize</label>
  </div>
  <div class="sampleControls">
    <label>Attack <output id="attackTime">2 ms</output><input type="range" id="sampleAttack" min="0" max="500" value="2"></label>
    <label>Release <output id="releaseTime">35 ms</output><input type="range" id="sampleRelease" min="0" max="1500" value="35"></label>
  </div>
  <div id="sampleKeys" aria-label="Preview notes"></div>
 </div>`
}
export function samplerEditor({ root, getAudio, stop, load, clip, bpm, preview, guard }) {
  const q = (sel) => root.querySelector(sel)
  const canvas = q('canvas'),
    ctx = canvas.getContext('2d'),
    a = q('#sliceStart'),
    b = q('#sliceEnd')
  let buffer,
    peaks = [],
    drag = null
  function refresh() {
    q('#attackTime').textContent = q('#sampleAttack').value + ' ms'
    q('#releaseTime').textContent = q('#sampleRelease').value + ' ms'
    const w = canvas.width,
      h = canvas.height
    ctx.clearRect(0, 0, w, h)
    if (!buffer) {
      ctx.fillStyle = '#a6acaa'
      ctx.font = '24px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('Choose a note, loop or drum hit', w / 2, h / 2 + 8)
      return
    }
    const lo = (+a.value / buffer.length) * w,
      hi = (+b.value / buffer.length) * w
    const sec = (v) => (+v / buffer.sampleRate).toFixed(3)
    q('#sliceTime').textContent = sec(a.value) + ' – ' + sec(b.value) + ' s'
    ctx.fillStyle = '#20362f'
    ctx.fillRect(lo, 0, hi - lo, h)
    for (let x = 0; x < peaks.length; x++) {
      ctx.fillStyle = x * 2 >= lo && x * 2 < hi ? '#91e6c1' : '#57605c'
      const size = Math.max(1, peaks[x] * h * 0.94)
      ctx.fillRect(x * 2, (h - size) / 2, 2, size)
    }
    ctx.fillStyle = '#fff'
    ctx.fillRect(lo, 0, 3, h)
    ctx.fillRect(hi - 3, 0, 3, h)
  }
  function reset() {
    a.value = 0
    b.value = b.max
    stop()
    refresh()
  }
  function keys() {
    const start = Math.min(115, +q('#bankRoot').value)
    q('#sampleKeys').innerHTML = Array.from({ length: 13 }, (_, i) => {
      const key = start + i
      return `<button data-listen="${key}" class="${[1, 3, 6, 8, 10].includes(key % 12) ? 'accidental' : ''} ${key === +q('#bankRoot').value ? 'baseNote' : ''}" title="Play ${pitchName(key)}">${pitchName(key)}</button>`
    }).join('')
  }
  function setBuffer(next, name) {
    buffer = next
    q('#sampleName').textContent = name
    a.max = b.max = String(buffer.length)
    const channels = Array.from({ length: next.numberOfChannels }, (_, i) => next.getChannelData(i))
    const width = canvas.width / 2
    peaks = Array.from({ length: width }, (_, x) => {
      const start = Math.floor((x * buffer.length) / width),
        end = Math.ceil(((x + 1) * buffer.length) / width)
      let peak = 0
      for (const data of channels) for (let j = start; j < end; j++) peak = Math.max(peak, Math.abs(data[j]))
      return peak
    })
    reset()
  }
  function trim(handle) {
    if (!buffer) return
    if (handle === a) a.value = Math.min(+a.value, +b.value - 1)
    else b.value = Math.max(+a.value + 1, +b.value)
    stop()
    refresh()
  }
  function move(e) {
    if (!buffer || !drag) return
    const r = canvas.getBoundingClientRect()
    drag.value = Math.round((buffer.length * (e.clientX - r.left)) / r.width)
    trim(drag)
  }
  canvas.onpointerdown = (e) => {
    if (!buffer || e.button !== 0) return
    const frame = (e.offsetX * buffer.length) / canvas.clientWidth
    drag = Math.abs(frame - a.value) < Math.abs(frame - b.value) ? a : b
    canvas.setPointerCapture(e.pointerId)
    move(e)
  }
  canvas.onpointermove = move
  canvas.onlostpointercapture = () => {
    drag = null
  }
  q('#samplerPanel').oninput = (e) => {
    if (e.target === a || e.target === b) trim(e.target)
    else {
      stop()
      refresh()
    }
  }
  q('#sliceReset').onclick = reset
  q('#bankRoot').addEventListener('change', keys)
  q('#sampleKeys').onclick = (e) => {
    const button = e.target.closest('[data-listen]')
    if (button) guard(() => preview(+button.dataset.listen))
  }
  if (clip)
    q('#sampleClip').onclick = () =>
      guard(() => {
        const audio = clipSample(getAudio(), clip, bpm)
        setBuffer(
          audio,
          (clip.clip.name || 'Selected audio') +
            ((clip.clip.duration * 60) / bpm > 15 ? ' · First 15 seconds' : ''),
        )
        q('#bankStatus').textContent = 'Ready'
      })
  root.ondragover = (e) => {
    e.preventDefault()
    e.stopPropagation()
  }
  root.ondrop = (e) => {
    e.preventDefault()
    e.stopPropagation()
    const file = e.dataTransfer.files[0]
    if (file) guard(() => load(file))
  }
  keys()
  refresh()
  return {
    setBuffer,
    source() {
      if (!buffer) throw Error('Choose a recording first.')
      return sampleRegion(
        getAudio(),
        buffer,
        +a.value,
        +b.value,
        q('#sampleReverse').checked,
        q('#sampleLevel').checked,
      )
    },
    settings() {
      return {
        attackMs: +q('#sampleAttack').value,
        releaseMs: +q('#sampleRelease').value,
        mode: q('#sampleMode').value,
      }
    },
  }
}
