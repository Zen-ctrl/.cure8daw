import { clip, note, project, track } from './music.js'

export async function checkCues({ s, act, assert, wait, redraw, audio, keyDown, keyUp }) {
  const $ = (q) => document.querySelector(q)
  // The revision counter is a read-only getter on the active tab.
  const { revision, ...original } = s
  const p = project('Transport check')
  const phrase = [note(66, 0, 1, 0.81), note(67, 0.5, 0.5), note(61, 2, 0.5), note(60, 7, 0.75)]
  p.tracks.push(track('Keys', 'piano', 0, [clip('Harmony', 0, 8, phrase)]))

  function choose(selector, value) {
    const field = $(selector)
    assert(field, 'Missing piano roll control ' + selector)
    field.value = value
    field.dispatchEvent(new Event('change', { bubbles: true }))
  }
  async function take(expected) {
    await act('arm')
    await act('record')
    assert(s.record && !s.recordingMic, 'Armed MIDI capture')
    // Note-off still arrives on the original pitch after a snapped note-on.
    keyDown(66, 0.68)
    keyUp(66)
    await act('record')
    const notes = s.p.tracks[0].clips[1]?.notes
    assert(
      !s.record && notes?.length === 1 && notes[0].pitch === expected && notes[0].velocity === 0.68,
      'Recorded pitch with scale lock ' + (s.snap ? 'enabled' : 'disabled'),
    )
    await act('undo')
    assert(s.p.tracks[0].clips.length === 1, 'Undo MIDI take')
  }
  function space(shiftKey = false) {
    const key = new KeyboardEvent('keydown', {
      key: ' ',
      code: 'Space',
      shiftKey,
      bubbles: true,
      cancelable: true,
    })
    document.body.dispatchEvent(key)
    assert(key.defaultPrevented, 'Transport shortcut ignored')
  }
  async function reverseAt(beat, message) {
    for (let i = 0; i < 60 && audio.preparing; i++) await wait(20)
    assert(
      audio.playing && audio.backward && audio.begin === beat && $('#transport [data-do=backplay].live'),
      message,
    )
  }

  // Use a short, deterministic arrangement so this also exercises the real
  // backwards render without having to bounce the entire demo.
  try {
    await act('stop')
    Object.assign(s, {
      p,
      t: 0,
      c: 0,
      n: -1,
      arm: -1,
      tab: 'Clip',
      showAids: true,
      snap: false,
      zoom: 2,
      grid: 0.25,
      snapMode: 'grid',
    })
    redraw()
    choose('#rollRoot', '0')
    assert(s.p.root === 0 && s.p.scale === 'Minor', 'Changing the root changed the scale')
    choose('#rollScale', 'Major')
    assert(
      s.p.root === 0 &&
        s.p.scale === 'Major' &&
        $('#rollRoot').value === '0' &&
        $('#rollScale').value === 'Major',
      'Roll dropdowns did not retain C major',
    )
    const before = JSON.stringify(s.p)
    await act('snapscale')
    assert(
      s.snap && $('#aidDock [data-do=fitScale]') && JSON.stringify(s.p) === before,
      'Lock must leave existing notes unchanged and offer Fit clip',
    )
    await act('fitScale')
    assert(
      s.p.tracks[0].clips[0].notes.map((n) => n.pitch).join(',') === '65,67,62,60',
      'Fit clip lost the overlapping G or chose the wrong free pitch',
    )
    await act('undo')
    assert(
      JSON.stringify(s.p) === before,
      'One undo should restore every original pitch, timing and velocity',
    )

    await take(67)
    await act('snapscale')
    await take(66)
    await act('undo') // scale
    await act('undo') // root

    await act('stop')
    space(true)
    await reverseAt(8, 'Shift+Space should start backwards from the end')
    const box = $('#arrange')
    box.scrollLeft = 0
    const origin = parseFloat(getComputedStyle(box).getPropertyValue('--lane'))
    const point = {
      clientX: box.getBoundingClientRect().left + origin + 4 * s.px,
      clientY: $('#ticks').getBoundingClientRect().top + 8,
      bubbles: true,
      cancelable: true,
    }
    $('#ticks').dispatchEvent(new PointerEvent('pointerdown', { ...point, buttons: 1 }))
    assert(
      !audio.playing && audio.now() === 4,
      'Ruler grab should suspend reverse playback and cue beat four',
    )
    window.dispatchEvent(new PointerEvent('pointerup', point))
    await reverseAt(4, 'Seeking changed the playback direction')
    space()
    const parked = audio.now()
    assert(
      !audio.playing && !audio.backward && parked > 0 && parked <= 4,
      'Space should pause reverse playback',
    )
    space()
    await reverseAt(parked, 'Space should resume from the parked beat in reverse')
    await act('stop')
    assert(!audio.playing && !audio.backward && audio.now() === 0, 'Stop should rewind')
    space()
    assert(audio.playing && !audio.backward && audio.begin === 0, 'Space after stop must start forward')
    await act('backplay')
    assert(audio.playing && audio.backward, 'Backwards button should change direction while playing')
    await act('backplay')
    assert(!audio.playing && !audio.backward, 'Backwards button should pause')
    console.log('Transport tests passed')
  } finally {
    audio.stop(true)
    Object.assign(s, original)
    audio.invalidate(s.p)
    redraw()
  }
}
