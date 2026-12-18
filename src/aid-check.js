import { describeIdea } from './aid-data.js'
export async function checkAids({
  s,
  act,
  assert,
  wait,
  capture,
  redraw,
  config,
  controlContext,
  runControl,
  ask,
  chat,
  audio,
}) {
  const $ = (q) => document.querySelector(q)
  const click = (action) => {
    const b = $('[data-do="' + action + '"]')
    assert(b, 'Missing control ' + action)
    b.click()
  }
  function drag(i, beats, steps) {
    const el = $('.note[data-n="' + i + '"]')
    const box = el.getBoundingClientRect()
    const point = { bubbles: true, clientX: box.x + 2, clientY: box.y + box.height / 2 }
    el.dispatchEvent(new PointerEvent('pointerdown', point))
    point.clientX += s.rpx * beats
    point.clientY -= s.nh * steps
    if (beats || steps) window.dispatchEvent(new PointerEvent('pointermove', point))
    window.dispatchEvent(new PointerEvent('pointerup', point))
  }
  const context = () => controlContext({}, true).theoryAids
  const notes = () => s.p.tracks[s.t].clips[s.c].notes
  audio.stop(true)
  Object.assign(s, {
    t: 2,
    c: 0,
    n: -1,
    tab: 'Clip',
    pencil: false,
    progression: [0, 3, 4],
    snap: false,
    zoom: 1.6,
  })
  const pitches = [
    65, 67, 68, 72, 70, 68, 67, 66, 65, 60, 63, 65, 68, 70, 72, 75, 73, 72, 70, 68, 70, 72, 68, 67, 65, 64,
    65, 68, 67, 63, 65, 60,
  ]
  s.p.tracks[2].clips[0].notes = pitches.map((pitch, i) => ({
    pitch,
    start: i / 2,
    duration: i % 4 === 0 ? 0.46 : 0.37,
    velocity: 0.62 + ((i * 7) % 9) / 32,
  }))
  document.body.classList.remove('noside', 'fold')
  redraw()
  const before = JSON.stringify(s.p)
  assert(!$('#aidDock') && !s.showAids, 'Guide opened by default')
  click('toggleAids')
  await wait(100)
  const middlePitch = () => 127 - ($('#notes').scrollTop + $('#notes').clientHeight / 2) / s.nh
  console.log('Guide opened at pitch', middlePitch(), s.nh)
  assert(Math.abs(middlePitch() - 68) < 2, 'Opening theory aids moved the viewport away from the melody')
  click('toggleAids')
  assert(Math.abs(middlePitch() - 68) < 2, 'Closing theory aids moved the viewport away from the melody')
  click('toggleAids')
  drag(2, 0, 0)
  assert($('#aidDock .aidTip') && $('#keys.guided') && $('.aid-tonic') && $('.aid-outside'), 'Scale overlay')
  assert(
    context().outside === 2 && context().selected.degree === 3,
    'Expected F minor and two chromatic notes',
  )
  assert(!s.snap && $('#aidHarmonyPitch') && $('.aidFits'), 'Harmony controls')
  click('aidHear')
  await capture('aidNotes')
  assert(
    $('#aidDock').clientHeight >= $('#aidDock').scrollHeight - 1,
    'Inline tip clipped on standard window',
  )
  const source = notes()[2],
    pitch = Number($('#aidHarmonyPitch').value)
  click('aidAdd')
  const pair = notes().at(-1)
  assert(
    notes().length === 33 &&
      pair.pitch === pitch &&
      pair.start === source.start &&
      pair.duration === source.duration &&
      pair.velocity === source.velocity,
    'Add one harmony',
  )
  await act('undo')
  assert(JSON.stringify(s.p) === before, 'Harmony undo')
  drag(2, 0, 0)
  assert($('#aidHarmonyPitch') && s.n === 2, 'Pointer selection')
  click('aidNext')
  assert(s.n === 7 && $('.aidNear') && context().selected.pitch === 66, 'Chronological outside selection')
  click('aidUse:65')
  assert(context().outside === 1 && notes()[7].pitch === 65, 'Move one pitch')
  await act('undo')
  click('snapscale')
  drag(7, 0.25, 0)
  assert(notes()[7].pitch === 66 && notes()[7].start === 3.75, 'Sideways motion retuned a chromatic pitch')
  await act('undo')
  drag(7, 0, 1)
  assert(notes()[7].pitch === 67 && context().outside === 1 && !$('.note.sel.aid-outside'), 'Pitch drag')
  await act('undo')
  click('snapscale')
  await runControl({ action: 'theory', op: 'nextOutside' })
  click('aidAsk:note')
  assert(!s.edit && $('#prompt').value.includes('selected note'), 'Ask prefill')
  await ask()
  const answer = chat().at(-1).text
  assert(answer.includes(context().selected.name + ' is outside F minor'), 'Note answer ' + answer)
  click('aidTips')
  assert(localStorage.getItem('cure8.theoryTips.v1') === 'off' && !$('.aidTip'), 'Tip opt-out')
  click('aidIdeas')
  assert(
    $('#aidOverview') && !$('.aidReason') && document.querySelectorAll('.aidIdea').length === 3,
    'Chord ideas when tips off',
  )
  await act('settings')
  const pref = $('#dialog [data-do=aidTips]')
  assert(pref.getAttribute('aria-pressed') === 'false', 'Settings out of sync')
  pref.click()
  await act('dismiss')
  assert($('.aidReason') && localStorage.getItem('cure8.theoryTips.v1') === 'on', 'Show tips again')
  click('seventh')
  const choices = context().nextChords
  assert(choices.length === 3 && choices[0].tones.length === 4, 'Seventh ideas')
  click('aidAsk:next')
  await ask()
  const text = chat().at(-1).text
  assert(
    choices.some((c) => text.startsWith(describeIdea(c))),
    'Unexpected chord answer ' + text,
  )
  if (config.bundled) console.log('Qwen theory response', text)
  else console.log('Offline theory response', text)
  await capture('aidChords')
  $('.aidListen').click()
  $('.aidIdea [data-do^="chord"]').click()
  assert(s.progression.length === 4 && s.progression[3] === choices[0].degree - 1, 'Append chord idea')
  await act('progression')
  assert(
    JSON.stringify(
      notes()
        .slice(-4)
        .map((n) => n.pitch),
    ) === JSON.stringify(choices[0].pitches),
    'Insert changed chord inversion',
  )
  await act('undo')
  await act('tabTheory')
  click('aidOverview')
  assert(!$('#aidOverview') && $('.harmonyStrip.degrees .chord'), 'Return to palette')
  await runControl({ action: 'theory', op: 'chordIdeas' })
  await runControl({ action: 'theory', op: 'aids' })
  assert($('#aidDock') && JSON.stringify(s.p) === before, 'Inspection mutated music')
  click('toggleAids')
  assert(!$('#aidDock') && !$('.aid-outside') && !$('#keys.guided'), 'Overlay not removed')
  Object.assign(s, { t: 5, c: 0, n: 0, snap: true })
  redraw()
  const old = notes()[0].pitch
  drag(0, 0, 1)
  assert(notes()[0].pitch === old + 1, 'Scale snap changed drum mapping')
  await act('undo')
  await act('toggleAids')
  assert(
    !$('#keys.guided') && !$('.aid-outside') && $('#aidDock').textContent.includes('kit sounds'),
    'Drum overlay',
  )
  console.log('Theory aids tests passed')
}
