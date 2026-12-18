import { track, clip, note } from './music.js'
import { media, wav } from './sound.js'

// A stereo ostinato with alternating accents and a quiet last beat. The
// asymmetric shape lets us verify that both canvases actually flip in time.
function ostinato(ctx) {
  const rate = 44100
  const buf = ctx.createBuffer(2, 8 * rate, rate)
  const pitches = [53, 60, 65, 68, 63, 60, 67, 60, 49, 56, 65, 60, 68, 60, 63, 56]
  const accents = [1, 0.35, 0.64, 0.21, 0.76, 0.32, 0.48, 0.6]
  for (let ch = 0; ch < 2; ch++) {
    const samples = buf.getChannelData(ch)
    for (let i = 0; i < samples.length; i++) {
      const step = Math.floor((4 * i) / rate),
        t = i / rate - step / 4
      const phase = 2 * Math.PI * t * 440 * 2 ** ((pitches[step % 16] - 69) / 12)
      const amp = step >= 30 ? 0.04 : accents[step % 8] * (ch === step % 2 ? 1 : 0.65)
      const envelope = Math.min(1, 300 * t) * Math.exp(-(10 + (step % 5) * 3) * t)
      const tone =
        0.69 * Math.sin(phase) + 0.27 * Math.sin(2 * phase + 0.15 * ch) + 0.14 * Math.sin(3 * phase)
      samples[i] = amp * envelope * tone
    }
  }
  return buf
}

export async function checkTimeline({ s, act, assert, wait, capture, redraw, audio, stash }) {
  const $ = (q) => document.querySelector(q)
  const rect = (q) => $(q).getBoundingClientRect()
  const middle = (q) => rect(q).top + $(q).clientHeight / 2
  const settle = () =>
    new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  async function expectPlayback(start, message) {
    // A cold output device can take a few frames to start advancing its clock.
    for (let n = 0; n < 40 && audio.playing && audio.now() <= start; n++) await wait(25)
    assert(audio.playing && audio.begin === start && audio.now() > start, message)
    await settle()
  }
  function hit(selector, x, y) {
    const target = document.elementFromPoint(x, y)
    assert(
      target?.closest(selector),
      'Expected ' +
        selector +
        ' at ' +
        Math.round(x) +
        ', ' +
        Math.round(y) +
        ' but hit ' +
        (target?.id || target?.className),
    )
    return target
  }

  audio.stop(true)
  const buf = ostinato(audio.ensure())
  const audioId = await stash(wav(buf))
  media.set(audioId, buf)
  s.p.bpm = 120
  s.p.tracks.unshift(track('Orbit', 'audio', 4, [{ ...clip('Stereo plucks', 4, 16), audioId, offset: 0 }]))
  const pitches = [
    65, 67, 68, 72, 70, 68, 67, 66, 65, 60, 63, 65, 68, 70, 72, 75, 73, 72, 70, 68, 70, 72, 68, 67, 65, 64,
    65, 68, 67, 63, 65, 60,
  ]
  s.p.tracks[3].clips[0].notes = pitches.map((pitch, i) =>
    note(pitch, i / 2, i % 4 === 0 ? 0.46 : 0.37, 0.62 + ((i * 7) % 9) / 32),
  )
  Object.assign(s, {
    t: 3,
    c: 0,
    n: 2,
    tab: 'Clip',
    zoom: 1.6,
    rollZoom: 1,
    showAids: true,
    snap: true,
    grid: 0.25,
    snapMode: 'grid',
    pencil: false,
  })
  audio.invalidate(s.p)
  audio.beat = 6
  document.body.classList.remove('noside', 'fold')
  redraw()
  $('#arrange').scrollLeft = $('#arrange').scrollTop = 0
  await settle()
  assert(
    $('#aidDock') && $('#roll [data-do="snapscale"][aria-pressed=true]') && $('#keys.guided'),
    'Scale lock and theory aids must be visible',
  )

  // Use viewport hit tests and measure actual layout as well as the state.
  // The roll is rebuilt on zoom so always re-query after wheel dispatch.
  async function wheel(selector, origin, scale, width, deltaY) {
    const x = Math.round(rect(selector).left + origin + ($(selector).clientWidth - origin) * 0.42)
    const y = Math.round(middle(selector))
    const position = () => x - rect(selector).left - origin + $(selector).scrollLeft
    const old = width(),
      beat = position() / s[scale]
    const event = new WheelEvent('wheel', {
      clientX: x,
      clientY: y,
      deltaY,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })
    hit(selector, x, y).dispatchEvent(event)
    await settle()
    assert(
      event.defaultPrevented && (width() - old) * deltaY < 0,
      selector + ' Ctrl+wheel failed to change content width',
    )
    assert(Math.abs(position() - beat * s[scale]) < 1.6, selector + ' zoom lost the beat under the cursor')
  }
  const lane = parseFloat(getComputedStyle($('#arrange')).getPropertyValue('--lane'))
  for (const dy of [-100, 100]) {
    await wheel('#arrange', lane, 'px', () => $('#song').offsetWidth, dy)
    await wheel('#notes', 47, 'rpx', () => $('#rollGrid').offsetWidth, dy)
  }

  function grab(selector, x, y) {
    const point = { clientX: x, clientY: y, buttons: 1, bubbles: true, cancelable: true }
    hit(selector, x, y).dispatchEvent(new PointerEvent('pointerdown', point))
    assert(
      document.body.classList.contains('seeking') && !$('#timingTip').hidden,
      selector + ' did not start seeking',
    )
    return {
      move(dx) {
        point.clientX = x + dx
        window.dispatchEvent(new PointerEvent('pointermove', point))
      },
      release(cancel = false) {
        if (cancel)
          document.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
          )
        else window.dispatchEvent(new PointerEvent('pointerup', { ...point, buttons: 0 }))
        assert(
          !document.body.classList.contains('seeking') && $('#timingTip').hidden,
          selector + ' left scrubbing active',
        )
      },
    }
  }
  // Intentionally grab beside the one-pixel indicators.
  let drag = grab('#headHandle', rect('#headHandle').left + 8, middle('#ticks'))
  assert(audio.beat === 6, 'Grabbing the wide marker moved the playhead')
  drag.move(4 * s.px)
  drag.release()
  assert(audio.beat === 10 && !audio.playing, 'Paused marker drag')
  const grabLine = () => grab('#playhead', rect('#playhead').left + 3, rect('#arrange').top + 72)
  drag = grabLine()
  drag.move(-3 * s.px)
  assert(audio.beat === 7, 'Backward drag on the playhead line')
  drag.release(true)
  assert(audio.beat === 10 && !audio.playing, 'Escape did not restore the paused position')
  await act('play')
  await expectPlayback(10, 'Start playing at marker')
  drag = grabLine()
  const from = audio.beat
  drag.move(-2 * s.px)
  const to = audio.beat
  await wait(100)
  assert(
    !audio.playing && audio.now() === to && Math.abs(from - to - 2) < 0.14,
    'Playback must stay paused during drag',
  )
  drag.release()
  await expectPlayback(to, 'Resume from scrubbed beat')
  drag = grabLine()
  const interrupted = audio.beat
  drag.move(2 * s.px)
  drag.release(true)
  await expectPlayback(interrupted, 'Escape should return to playback at the original beat')
  await act('play')

  const rollX = rect('#notes').left + 47 - $('#notes').scrollLeft
  drag = grab('#rollTime', rollX + 4 * s.rpx, middle('#rollTime'))
  assert(audio.beat === 4, 'Clip ruler seek')
  drag.move(2 * s.rpx)
  drag.release()
  assert(audio.beat === 6, 'Clip ruler drag')
  drag = grab('#cliphead', rect('#cliphead').left + 2, middle('#notes'))
  drag.move(3 * s.rpx)
  assert(
    audio.beat === 9 &&
      Math.abs(rect('#headHandle').left - rect('#playhead').left) < 1 &&
      Math.abs(rect('#headHandle').left - rect('#ticks').left - 9 * s.px) < 1,
    'Clip line drag did not move both arrangement markers',
  )
  await capture('cueTimeline')
  drag.release()

  const block = '#arrange .lane[data-track="0"] .block[data-c="0"]'
  const selected = () => s.p.tracks[0].clips[0]
  function reverseMenu() {
    const x = rect(block).left + 32,
      y = middle(block)
    hit(block, x, y).dispatchEvent(
      new MouseEvent('contextmenu', { button: 2, clientX: x, clientY: y, bubbles: true, cancelable: true }),
    )
    const action = $('#menu [data-do="reverseClip"]')
    assert(action && s.t === 0 && s.c === 0, 'Right-click did not select the audio clip and offer reversal')
    action.click()
  }
  reverseMenu()
  await settle()
  assert(
    selected().reversed && selected().audioId === audioId,
    'Context reversal replaced the source or failed',
  )
  await act('undo')
  await settle()
  assert(!selected().reversed && selected().audioId === audioId, 'Undo reversal')
  reverseMenu()
  await settle()
  assert(
    selected().reversed &&
      $('#waveBar .waveReverse[aria-pressed=true]') &&
      document.querySelectorAll('.waveBadge').length === 2,
    'Reversed stereo clip inspector',
  )

  // The original ends quietly. The left edge should now contain much less
  // waveform ink than the right on both channels and on the arrangement.
  function checkInk(selector, channels) {
    const canvas = $(selector),
      { width: w, height: h } = canvas
    const pixels = canvas.getContext('2d').getImageData(0, 0, w, h).data
    const sums = []
    for (let ch = 0; ch < channels; ch++) {
      let start = 0,
        end = 0
      for (let y = Math.floor((ch * h) / channels); y < Math.floor(((ch + 1) * h) / channels); y++) {
        for (let x = 0; x < Math.floor(w / 16); x++) {
          start += pixels[4 * (y * w + x) + 3]
          end += pixels[4 * (y * w + w - x - 1) + 3]
        }
      }
      assert(end > start * 1.7, selector + ' failed to show reversed audio in channel ' + (ch + 1))
      sums.push(end)
    }
    if (channels === 2) assert(sums[0] !== sums[1], 'Stereo editor drew identical channels')
  }
  checkInk('#waveGrid canvas', 2)
  checkInk(block + ' canvas', 1)
  for (const dy of [-100, 100, -100])
    await wheel('#waveScroll', 0, 'wavePx', () => $('#waveGrid').offsetWidth, dy)
  const waveX = rect('#waveGrid').left
  drag = grab('#waveGrid', waveX + 7 * s.wavePx, middle('#waveScroll'))
  assert(audio.beat === 11, 'Waveform seek ignored clip start or scroll position')
  drag.move(3 * s.wavePx)
  assert(
    audio.beat === 14 &&
      Math.abs(rect('#waveHead').left - waveX - 10 * s.wavePx) < 1.1 &&
      Math.abs(rect('#playhead').left - rect('#ticks').left - 14 * s.px) < 1.1,
    'Waveform drag missed the target beat',
  )
  await capture('cueWave')
  drag.release()
  assert(!audio.playing && audio.beat === 14, 'Waveform drag restarted a paused song')
}
