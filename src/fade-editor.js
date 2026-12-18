import { $, icon, escape as esc, paintClip } from './views.js'
import { setFade, clearFades, crossfade, overlapPairs } from './fades.js'
import { fadeArt, fadeTime } from './arrangement.js'
import { audio } from './sound.js'
import { clamp } from './music.js'

const modes = { power: 'Equal power', linear: 'Linear' }
const cap = (side) => (side === 'in' ? 'In' : 'Out')
function controls(side, length) {
  return `<div class="edge-edit" data-edge="${side}"><div class="row">
    <b>Fade ${side}</b><span class="push"></span><output></output></div>
    <input aria-label="Fade ${side} length" type="range" min="0" max="${length}" step="any">
    <div class="row"><input aria-label="Fade ${side} beats" type="number" min="0" max="${length}" step="any">
    <span class="muted">beats</span><span class="push"></span><select aria-label="Fade ${side} shape"><option value="power">Equal power</option><option value="linear">Linear</option></select></div>
    <div class="row fade-presets">${[
      [0, 'None'],
      [0.25, '¼'],
      [0.5, '½'],
      [1, '1'],
      [2, '2'],
    ]
      .map(
        ([v, l]) =>
          `<button data-size="${v}" ${v > length ? 'disabled' : ''} title="${v} beats">${l}</button>`,
      )
      .join('')}</div>
    </div>`
}
export function openFades(s, modal, edit) {
  const source = s.p.tracks[s.t],
    current = source?.clips[s.c]
  if (!current) throw Error('Select an audio or MIDI clip first.')
  if (source.frozen) throw Error('Unfreeze the track to edit fades.')
  const track = { ...source, clips: source.clips.map((c) => ({ ...c })) },
    clip = track.clips[s.c]
  const pairs = overlapPairs(track, clip)
  const bpm = s.p.bpm
  const channels = ['in', 'out']
  modal(
    'Clip fades',
    `<section id="fadeEditor" style="--tint:${source.color}">
    <div class="row fade-caption"><b class="cut">${esc(clip.name)}</b><span class="push"></span>${fadeTime(clip.duration, bpm)}</div>
    <div id="fadePreview"><canvas></canvas><div id="fadeDrawing"></div></div>
    <div class="row fade-link"><span>${icon('Blend')} Crossfade</span><span class="push"></span>
    ${Object.entries(modes)
      .map(([k, v]) => `<button data-pair="${k}" ${pairs.length ? '' : 'disabled'}>${v}</button>`)
      .join('')}</div>
    <div id="fadeAdvice" role="status"></div>
    <div class="fade-columns">${controls('in', clip.duration) + controls('out', clip.duration)}</div>
    <p>Equal power keeps different sounds full. Linear works well for two takes of the same sound. Editing one edge makes the two sides independent.</p>
    <div class="row"><button id="fadeListen">${icon('Play')} Listen</button>
      <button id="fadeClear">Clear fades</button><span class="push"></span><button id="fadeCancel">Cancel</button>
      <button id="fadeApply" class="primary">Apply</button></div>
  </section>`,
  )
  const dlg = $('#dialog'),
    panel = $('#fadeEditor'),
    audition = $('#fadeListen')
  const inputs = Object.fromEntries(
    channels.map((side) => {
      const row = panel.querySelector('[data-edge="' + side + '"]')
      return [
        side,
        {
          row,
          range: row.querySelector('input[type=range]'),
          beats: row.querySelector('input[type=number]'),
          curve: row.querySelector('select'),
          duration: row.querySelector('output'),
        },
      ]
    }),
  )
  const initial = { in: clip.curveIn || 'power', out: clip.curveOut || 'power' }
  let listening,
    timer,
    edited = false,
    edge = pairs[0]?.left === clip || (!clip.fadeIn && clip.fadeOut) ? 'out' : 'in'
  function stop() {
    if (!listening) return
    clearTimeout(timer)
    const { beat, playing } = listening
    listening = null
    audio.stop()
    audio.beat = beat
    if (playing) audio.play(s.p, beat)
    audition.innerHTML = icon('Play') + ' Listen'
  }
  function close() {
    stop()
    dlg.oncancel = null
    dlg.close()
    panel.remove()
  }
  dlg.oncancel = (e) => {
    e.preventDefault()
    close()
  }
  dlg.querySelector('[data-do="dismiss"]').onclick = (e) => {
    e.stopPropagation()
    close()
  }
  function show(changing = null) {
    $('#fadeDrawing').innerHTML = fadeArt(clip, false)
    const linked = pairs.filter(({ left, right }) => left.linkOut && left.linkOut === right.linkIn)
    for (const button of panel.querySelectorAll('[data-pair]'))
      button.classList.toggle(
        'on',
        linked.length > 0 && linked.every((p) => p.left.curveOut === button.dataset.pair),
      )
    $('#fadeAdvice').textContent = linked.length
      ? linked.map((p) => 'Linked · ' + fadeTime(p.duration, bpm)).join('    /    ')
      : pairs.length
        ? 'Blend the shared section of the two clips, or use the controls below for independent fades.'
        : 'For a crossfade, overlap the end of one clip with the start of another on this track.'
    for (const side of channels) {
      const { range, beats, curve, duration } = inputs[side]
      const value = clip['fade' + cap(side)] || 0
      range.value = value
      if (changing !== beats) beats.value = Math.min(clip.duration, +value.toFixed(5))
      curve.value = clip['curve' + cap(side)] || initial[side]
      const sec = (value * 60) / bpm
      duration.textContent =
        (clip['link' + cap(side)] ? 'Linked · ' : '') +
        (sec >= 1 ? +sec.toFixed(3) + ' s' : Math.round(sec * 1000) + ' ms')
    }
    $('#fadeApply').disabled = channels.some((k) => !inputs[k].beats.value || !inputs[k].beats.validity.valid)
  }
  function update(side, value, input) {
    stop()
    edge = side
    const { curve } = inputs[side]
    initial[side] = curve.value
    if (Number.isFinite(value) && value >= 0 && value <= clip.duration) {
      setFade(track, clip, side, value, curve.value)
      edited = true
    }
    show(input)
  }
  for (const side of channels) {
    const { row, range, beats, curve } = inputs[side]
    range.oninput = () => update(side, +range.value)
    beats.oninput = () => update(side, beats.valueAsNumber, beats)
    beats.onchange = () => {
      if (beats.value && !beats.validity.valid) update(side, clamp(beats.valueAsNumber, 0, clip.duration))
      else show(beats)
    }
    curve.onchange = () => update(side, +range.value)
    for (const b of row.querySelectorAll('[data-size]')) b.onclick = () => update(side, +b.dataset.size)
  }
  for (const b of panel.querySelectorAll('[data-pair]'))
    b.onclick = () => {
      stop()
      crossfade(track, clip, b.dataset.pair)
      edited = true
      edge = pairs[0].left === clip ? 'out' : 'in'
      show()
    }
  $('#fadeClear').onclick = () => {
    stop()
    clearFades(track, clip)
    edited = true
    show()
  }
  $('#fadeCancel').onclick = close
  $('#fadeApply').onclick = () => {
    close()
    if (edited && s.p.tracks[s.t]?.clips[s.c] !== current)
      throw Error('Selection changed. Reopen Fades to edit the current clip.')
    if (edited)
      edit('Edit clip fades', () => {
        source.clips = track.clips
      })
  }
  audition.onclick = () => {
    if (listening) return stop()
    const length = clip['fade' + cap(edge)] || 0
    const at = edge === 'in' ? clip.start : clip.start + clip.duration - length
    const beat = Math.max(0, at - 1)
    const solo = { ...track, solo: false, mute: false, clips: track.clips.map((c) => ({ ...c })) }
    listening = { beat: audio.now(), playing: audio.playing }
    audio.play({ ...s.p, tracks: [solo] }, beat)
    audition.innerHTML = icon('Square') + ' Stop'
    timer = setTimeout(stop, clamp(((length + 3) * 60000) / bpm, 1600, 12000))
  }
  paintClip($('#fadePreview canvas'), clip, source.color, (clip.duration * 60) / bpm)
  show()
}
