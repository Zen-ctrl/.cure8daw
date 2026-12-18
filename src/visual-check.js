import { visualPanel as panel } from './visuals.js'
import { audio, media } from './sound.js'
import { track, clip, project, normalize } from './music.js'
export async function checkVisuals({ s, api, assert, act, capture, wait, config, ask, proposal, redraw }) {
  const $ = (q) => document.querySelector(q)
  const btn = (id) => $(`#visPanel [data-v="${id}"]`)
  function set(id, value) {
    const node = $(`#visPanel [data-opt="${id}"]`)
    node.value = value
    for (const name of ['input', 'change']) node.dispatchEvent(new Event(name, { bubbles: true }))
  }
  const until = async (ok, msg, limit = 3000) => {
    for (let i = 0; i < limit; i += 50) {
      if (ok()) return
      await wait(50)
    }
    assert(ok(), msg)
  }
  const before = JSON.stringify(s.p)
  await act('home')
  await act('visualToggle')
  assert(s.tab === 'Visuals' && !$('#visPanel').hidden, 'Open live visuals')
  const canvas = $('#vsStage canvas')
  await act('play')
  const graph = audio.graph
  await until(
    () => panel.reading?.pitchSource === 'midi' && panel.reading.rms > 0,
    'Silent master or missing MIDI visualization',
  )
  const at = audio.now(),
    count = panel.frames
  await wait(1100)
  console.log(
    'Visuals frames',
    panel.frames - count,
    'energy',
    panel.reading.rms,
    'chord',
    panel.reading.chord,
    canvas.width,
    canvas.height,
  )
  assert(panel.frames > count + 3 && audio.now() > at, 'Visual or playback stall')
  await capture('visualBoth')
  btn('hold').click()
  await wait(100)
  const frozen = panel.reading.at
  await wait(225)
  assert(audio.now() > frozen && panel.reading.at === frozen, 'Hold should only pause the visual')
  btn('hold').click()
  canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
  assert(s.visuals.x < 0.5, 'Move the live center')
  btn('previous').click()
  btn('generate').click()
  assert(s.visuals.palette !== 'aurora', 'Generator did not vary palette')
  btn('previous').click()
  assert(s.visuals.palette === 'aurora', 'Undo generated visual')
  btn('fifths').click()
  btn('expand').click()
  canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  assert(s.visuals.focus === 0, 'Pin C')
  await capture('visualFifths')
  btn('scene').click()
  set('scene', 'spectrum')
  set('source', 'track')
  set('glow', 0.77)
  assert(s.visuals.glow === 0.77 && s.visuals.source === 'track', 'Update controls')
  await wait(220)
  await capture('visualSpectrum')
  btn('settings').click()
  set('source', 'mix')
  set('scene', 'world')
  const oldSeed = s.visuals.seed
  btn('generate').click()
  assert(
    s.visuals.scene === 'world' && s.visuals.seed !== oldSeed,
    'New world must keep the flight and reseed',
  )
  btn('previous').click()
  assert(s.visuals.seed === oldSeed, 'Restore landscape')
  set('seed', 7824)
  set('pattern', 'manual')
  $('#visPanel [data-color=orchid]').click()
  await capture('visualWorld')
  btn('cinema').click()
  await wait(600)
  const cinemaKey = (key) =>
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  assert(
    canvas.clientWidth === innerWidth && canvas.clientHeight === innerHeight,
    'Cinema did not fill the window',
  )
  assert($('#vsCompact').checked, 'Compact video missing')
  btn('still').click()
  cinemaKey('v')
  await until(() => panel.recording, 'Recorder did not start')
  const firstFrame = panel.frames
  await wait(10200)
  console.log('World flight frames', panel.frames - firstFrame, canvas.width, canvas.height)
  assert(panel.frames - firstFrame > 48, 'World flight stalled')
  cinemaKey('v')
  await until(() => !panel.recording && !btn('video').disabled, 'Recorder did not stop', 5000)
  assert(await api.report({ verifyVisual: true }), 'Visual PNG or WebM was missing')
  cinemaKey('Escape')
  assert(!$('#vsStage').hasAttribute('popover') && s.visExpanded, 'Exit cinema without losing the workspace')
  set('scene', 'orbit')
  btn('both').click()
  await capture('visualOrbit')
  assert(
    audio.graph === graph && audio.playing && JSON.stringify(s.p) === before,
    'Live visuals changed playback or music',
  )
  if (config.bundled) {
    $('#prompt').value = 'Set the visualizer scene to spectrum and palette to glacier'
    s.edit = true
    await ask()
    const staged = proposal()?.staged.control
    console.log('Qwen visual response', JSON.stringify(staged))
    assert(
      staged?.action === 'visuals' && staged.scene === 'spectrum' && staged.palette === 'glacier',
      'Qwen visual command',
    )
    await act('apply')
    assert(
      s.visuals.scene === 'spectrum' && s.visuals.palette === 'glacier' && graph === audio.graph,
      'Qwen changed playback or failed to apply',
    )
    $('#prompt').value = 'Set the visualizer scene to world and palette to orchid'
    await ask()
    const flight = proposal()?.staged.control
    console.log('Qwen flight response', JSON.stringify(flight))
    assert(
      flight?.action === 'visuals' && flight.scene === 'world' && flight.palette === 'orchid',
      'Qwen world command',
    )
    await act('apply')
    assert(
      s.visuals.scene === 'world' && s.visuals.palette === 'orchid' && graph === audio.graph,
      'World change interrupted music',
    )
  }
  btn('settings').click()
  btn('expand').click()
  btn('keep').click()
  assert(
    s.p.visuals?.palette === s.visuals.palette && audio.graph === graph,
    'Saving a look interrupted playback',
  )
  assert(
    normalize(JSON.parse(JSON.stringify(s.p))).visuals.seed === s.visuals.seed,
    'Visual look failed native normalization',
  )
  await act('undo')
  assert(!s.p.visuals, 'Keep look undo')
  await act('performance')
  await wait(120)
  assert(!panel.reading && !$('#performance').hidden, 'Performance overlap')
  await act('performance')
  await act('fold')
  assert(!panel.reading, 'Folded visuals still running')
  await act('fold')
  await act('tabTheory')
  assert(!panel.reading && $('#visPanel').hidden && $('.wheel'), 'Theory regression')
  await act('stop')
  const test = project('A440'),
    audioId = crypto.randomUUID()
  const buf = audio.ensure().createBuffer(1, 48000 * 3, 48000),
    samples = buf.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = 0.32 * Math.sin((2 * Math.PI * 440 * i) / 48000)
  media.set(audioId, buf)
  test.tracks.push(track('Sine', 'audio', 0, [{ ...clip('A440', 0, 5), audioId, offset: 0 }]))
  try {
    $('[data-do=liveFifths]').click()
    audio.play(test, 0)
    await until(
      () =>
        panel.reading?.pitchSource === 'audio' && panel.reading.chroma[9] > 0.1 && panel.reading.rms > 0.01,
      'Expected audio pitch A',
    )
    console.log('Live recorded pitch A', panel.reading.chroma[9], panel.reading.rms)
  } finally {
    audio.stop(true)
    media.delete(audioId)
    await act('tabClip')
    redraw()
  }
  console.log('Visual tests passed')
}
