// Reuse the existing post-limiter meter without touching the audio graph.
const bands = new Uint8Array(128),
  samples = new Float32Array(256)
const pair = (v) => String(Math.floor(v)).padStart(2, '0')
let last = -Infinity,
  playing,
  lastTime
export function updateBroadcast(ms, audio, bpm) {
  const active = !!(audio.playing || audio.backward)
  if (document.body.classList.contains('noside') || (active === playing && ms - last < 52)) return
  const ticks = Math.max(0, Math.floor((audio.now() * 6000) / bpm))
  const canvas = document.querySelector('#fmScope')
  if (!active && !playing && ticks === lastTime && canvas.dataset.ready) return
  last = ms
  lastTime = ticks
  playing = active
  canvas.dataset.ready = 'true'
  document.querySelector('#fmTime').textContent =
    pair(ticks / 6000) + ':' + pair((ticks / 100) % 60) + '.' + pair(ticks % 100)
  document.querySelector('#fmDisc').classList.toggle('spinning', active)
  const meter = active && audio.graph?.meter
  let peak = 0
  if (meter) {
    meter.getByteFrequencyData(bands)
    meter.getFloatTimeDomainData(samples)
    for (const x of samples) peak = Math.max(peak, Math.abs(x))
  } else bands.fill(0)
  document.querySelector('#fmDb').textContent =
    peak > 1e-5 ? (20 * Math.log10(peak)).toFixed(1) + ' dB' : '−∞ dB'
  const g = canvas.getContext('2d')
  g.clearRect(0, 0, 448, 72)
  const style = getComputedStyle(canvas)
  const high = style.getPropertyValue('--green'),
    low = style.getPropertyValue('--meter')
  g.fillStyle = style.getPropertyValue('--line')
  for (let i = 0; i < 56; i++) g.fillRect(i * 8, 68, 6, 4)
  for (let i = 0; i < 56; i++) {
    const h = Math.round((Math.max(bands[i * 2], bands[i * 2 + 1]) / 255) * 12)
    if (h) {
      g.fillStyle = low
      g.fillRect(i * 8, 72 - h * 6, 6, h * 6)
      g.fillStyle = high
      g.fillRect(i * 8, 72 - h * 6, 6, 4)
    }
  }
  for (let i = 1; i < 12; i++) g.clearRect(0, i * 6 - 2, 448, 2)
}
