import { demo, track, clip } from './music.js'
import { audio, media, wav } from './sound.js'

export async function checkClipEditing({ s, assert, wait, capture, act, redraw, stash }) {
  const $ = (selector) => document.querySelector(selector)
  const button = (selector) => $(selector).click()
  const change = (selector, value) => {
    const node = $(selector)
    node.value = value
    node.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const key = (key, opts = {}) =>
    document.dispatchEvent(new KeyboardEvent('keydown', { key, ...opts, bubbles: true, cancelable: true }))
  const block = (i = 0, j = 1) => $(`#arrange .lane[data-track="${i}"] .block[data-c="${j}"]`)
  function drag(el, dx, opts = {}, cancel = false) {
    assert(el, 'Drag target missing')
    const box = el.getBoundingClientRect()
    const point = {
      bubbles: true,
      clientX: box.left + Math.min(15, box.width / 2),
      clientY: box.top + box.height / 2,
      ...opts,
    }
    el.dispatchEvent(new PointerEvent('pointerdown', point))
    point.clientX += dx
    window.dispatchEvent(new PointerEvent('pointermove', point))
    assert(!$('#timingTip').hidden, 'No live placement guide')
    if (cancel) key('Escape')
    else window.dispatchEvent(new PointerEvent('pointerup', point))
    assert($('#timingTip').hidden, 'Drag left a placement guide behind')
  }
  const p = demo()
  p.name = 'Afterimage · Transitions'
  p.bpm = 120
  audio.stop(true)
  const takes = []
  for (let j = 0; j < 2; j++) {
    const buf = audio.ensure().createBuffer(1, 144000, 24000)
    const data = buf.getChannelData(0)
    for (let i = 0; i < data.length; i++) {
      const t = i / 24000
      const f = [174.614, 261.625, 207.65, 155.563][(Math.floor(t * 2) + j) % 4]
      data[i] =
        0.42 * Math.sin(t * f * 2 * Math.PI) * Math.exp(-4 * (t % 0.5)) * (1 + 0.45 * Math.sin(t * 11)) +
        0.09 * Math.sin(t * f * 4 * Math.PI)
    }
    const audioId = await stash(wav(buf))
    media.set(audioId, buf)
    takes.push({ ...clip(j ? 'Room take B' : 'Room take A', j ? 12.13 : 0, 12), audioId, offset: 0 })
  }
  p.tracks.unshift(track('Room takes', 'audio', 5, takes))
  p.tracks[1].clips[1].start = 16.21
  Object.assign(s, { p, t: 0, c: 1, n: -1, zoom: 2.4, tab: 'Clip', snapMode: 'grid', overlapMode: 'power' })
  redraw()
  $('#arrange').scrollLeft = 0
  $('#arrange').scrollTop = 0
  await wait(100)
  const takesNow = () => s.p.tracks[0].clips
  const b = () => takesNow()[1]
  const a = () => takesNow()[0]
  const linked = () => a().linkOut && a().linkOut === b().linkIn
  change('#snapMode', 'smart')
  key('g', { ctrlKey: true })
  assert(s.snapMode === 'off', 'Snap shortcut')
  key('g', { ctrlKey: true })
  assert(s.snapMode === 'smart', 'Snap should restore previous mode')
  change('#snapMode', 'grid')
  change('#snapSize', '1')
  assert(s.grid === 1, 'Quarter-note snap interval')
  const move = (opts, cancel) => drag(block(), -4.05 * s.px, opts, cancel)
  move({}, true)
  assert(b().start === 12.13, 'Escape moved a clip')
  change('#overlapMode', 'avoid')
  move()
  assert(b().start === 12.13, 'Avoid moved a clip')
  move({ shiftKey: true, altKey: true })
  assert(Math.abs(b().start - 8.08) < 0.001 && !b().fadeIn, 'Free+layer overrides')
  await act('undo')
  change('#overlapMode', 'power')
  move()
  assert(b().start === 8 && a().fadeOut === 4 && b().fadeIn === 4 && linked(), 'Audio crossfade on-grid')
  drag(block(), s.px * 5)
  assert(!b().fadeIn && !a().fadeOut, 'Unlinked fade was not cleared')
  key('z', { ctrlKey: true })
  assert(linked() && b().fadeIn === 4 && a().fadeOut === 4, 'One-step crossfade undo')
  drag(block().querySelector('[data-fade="in"]'), -s.px)
  assert(Math.abs(b().fadeIn - 3) < 0.001 && !linked() && a().fadeOut === 4, 'Manual fade independence')
  await act('undo')
  button('#fadeButton')
  button('#fadeClear')
  button('#fadeListen')
  await wait(80)
  assert(audio.playing, 'Fade preview did not play')
  button('#dialog [data-do="dismiss"]')
  assert(!audio.playing && linked() && !$('#dialog').open, 'Preview cancellation')
  key('f', { ctrlKey: true, shiftKey: true })
  button('[data-pair="linear"]')
  button('#fadeApply')
  assert(linked() && b().curveIn === 'linear' && a().curveOut === 'linear', 'Apply linked curve')
  await act('undo')
  assert(b().curveIn === 'power', 'Undo linked curve')
  drag(block(1), -3.97 * s.px)
  const piano = () => s.p.tracks[1].clips[1]
  assert(piano().start === 12 && piano().fadeIn === 4, 'MIDI clip snap and crossfade')
  const n = () => piano().notes[0]
  const at = n().start
  const note = () => $('#notes .note:not(.ghost)[data-n="0"]')
  drag(note(), 1.08 * s.rpx, {}, true)
  assert(n().start === at, 'Note drag cancellation')
  drag(note(), 1.08 * s.rpx)
  assert(n().start === Math.round(at + 1.08), 'Piano roll grid')
  await act('undo')
  await wait(1400)
  await capture('clipSnap')
  drag(block().querySelector('[data-fade="out"]'), -2 * s.px)
  button('#fadeButton')
  assert($('#fadeAdvice').textContent.includes('Linked'), 'Linked overlap advice')
  await wait(1100)
  await capture('clipFades')
  button('#fadeCancel')
  const square = block().querySelector('[data-fade="out"]')
  for (let k = 0; k < 2; k++) {
    square.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    window.dispatchEvent(new PointerEvent('pointerup'))
    assert(square.isConnected, 'Click removed fade handle')
  }
  square.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  assert(!b().fadeOut && linked(), 'Double-click should reset one edge')
  await act('undo')
  assert(b().fadeOut && linked(), 'Undo did not restore manual fade')
  console.log('Clip editing tests passed')
}
