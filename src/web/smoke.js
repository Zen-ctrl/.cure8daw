import { $ } from '../views.js'
export async function checkEditor({ api, web, workspace, act, propose, wait, assert, capture, audio }) {
  const first = workspace.active,
    s = first.state,
    before = s.p.tracks.length,
    dirty = s.dirty
  const hz = [220, 261.625565, 329.62755]
  const pcm = Float32Array.from({ length: 44100 }, (_, i) =>
    hz.reduce((sum, f) => sum + 0.22 * Math.sin((2 * Math.PI * f * i) / 22050), 0),
  )
  const fitted = await api.pitchLoop(
    { channels: [pcm], sampleRate: 22050, bpm: 120, root: 5, minor: true, semitones: -4 },
    first.id,
  )
  assert(fitted.after.compatible && fitted.bytes.length >= 44100 * 4, 'Offline pitch worker')
  const data = () => workspace.active.web?.data
  const report = (webTest) => api.report({ webTest })
  const until = async (predicate, label, limit = 5000) => {
    const end = Date.now() + limit
    while (!(await predicate())) {
      if (Date.now() >= end) throw Error(label + ' · ' + JSON.stringify(data()))
      await wait(40)
    }
  }
  const review = async (op, fields = {}) => {
    const req = await propose({ action: 'browser', op, ...fields })
    assert(req.status === 'review', 'Browser command ran without review')
  }
  const click = (k) => document.querySelector('[data-web="' + k + '"]').click()
  const fixture = 'https://samples.cure8.test/'
  const loaded = async (url = fixture) =>
    until(() => !data()?.busy && data()?.url === url && !data()?.error, 'Page did not load')
  await web.show()
  await until(() => $('#toast').hidden, 'Previous toast did not expire', 6200)
  await capture('webHome')
  $('#webSearch').value = fixture
  $('#webStart').requestSubmit()
  await loaded()
  await until(() => report('visible'), 'Browser view missing')
  const result = await report('secure')
  assert(result.muted && result.isolated && result.bounds.y > 78 && result.visible, 'Guest security')
  assert(!web.context().sharing && !web.context().links && !web.context().title, 'Web context leaked')
  click('wide')
  await until(() => $('#webSurface').clientWidth > result.bounds.width, 'Expand browser')
  click('wide')
  await until(() => $('#webSurface').clientWidth <= result.bounds.width + 2, 'Restore split view')
  click('connect')
  await until(() => $('#dialog').open && $('#webConnect [data-web="pair"]'), 'Browser connection controls')
  assert(!(await report('visible')), 'Browser covers extension setup')
  click('done')
  await report('popup')
  await until(() => data().popup, 'Popup did not request review')
  assert(data().url === fixture, 'Popup changed page without consent')
  click('deny')
  await until(() => !data().popup, 'Popup did not close')
  click('share')
  await until(async () => !(await report('visible')), 'Guest overlaps dialog')
  click('allow')
  await until(() => data().links.length === 3, 'Visible links')
  assert(!JSON.stringify(web.context()).includes('https://'), 'Full links should stay in the editor')
  await review('scroll', { pages: 1 })
  await act('apply')
  await until(() => data().links.length === 0, 'Scrolled links were not refreshed')
  await review('scroll', { pages: -1 })
  await act('apply')
  await until(() => data().links.length === 3, 'Visible links did not return')
  await review('follow', { index: 3 })
  await report('change')
  let failed = false
  try {
    await act('apply')
  } catch (e) {
    failed = /changed/i.test(e.message)
  }
  assert(failed && data().url === fixture, 'Stale approval followed a new link')
  await report('restore')
  await review('follow', { index: 3 })
  await act('apply')
  await loaded(fixture + 'more')
  await review('back')
  await act('apply')
  await loaded()
  await act('play')
  await wait(200)
  const beat = audio.now()
  await report('failure')
  await until(() => data().error, 'Failure panel')
  await wait(250)
  assert(audio.playing && audio.now() > beat, 'Web failure interrupted playback')
  await act('stop')
  await act('home')
  click('reload')
  await loaded()
  await until(() => report('visible'), 'Failed page did not recover')
  for (const [op, kind] of [
    ['wav', 'audio'],
    ['midi', 'midi'],
  ]) {
    if (op === 'midi') {
      await until(() => data().links.length === 3, 'Download links')
      await review('download', { index: 2 })
      assert(data().files.length === 1, 'Download started before review')
      await act('apply')
    } else await report(op)
    await until(() => data().files.some((f) => f.kind === kind && f.status === 'ready'), op + ' download')
  }
  await capture('webFiles')
  $('#findButton').click()
  await until(async () => !(await report('visible')), 'Guest overlaps global search')
  $('#findExit').click()
  await until(() => report('visible'), 'Guest did not return after search')
  await act('play')
  const originalAnchor = audio.anchor,
    graph = audio.graph,
    timer = audio.timer
  const row = $('#webFiles .ready[data-download="' + data().files.find((f) => f.kind === 'audio').id + '"]')
  const grid = $('#arrange .lane .grid'),
    dataTransfer = new DataTransfer()
  const x = grid.getBoundingClientRect().left + 8 * s.px
  for (const [el, type] of [
    [row, 'dragstart'],
    [grid, 'dragover'],
    [grid, 'drop'],
    [row, 'dragend'],
  ])
    el.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true, clientX: x }))
  await until(() => s.p.tracks.length === before + 1 && !$('#projects').inert, 'Audio drag')
  const added = s.p.tracks.at(-1).clips[0]
  assert(
    audio.playing && originalAnchor === audio.anchor && graph === audio.graph && timer === audio.timer,
    'Audio drag restarted transport',
  )
  await act('stop')
  assert(added?.audioId && added.start === 8, 'Audio drop position ' + added?.start)
  await act('undo')
  assert(s.p.tracks.length === before, 'Web audio undo')
  const index = web.context().downloads.find((f) => f.kind === 'midi').index
  await review('import', { index })
  await act('apply')
  assert(s.p.tracks.length === before + 1 && s.p.tracks.at(-1).clips[0].notes.length === 3, 'MIDI import')
  await act('undo')
  assert(s.p.tracks.length === before, 'Web MIDI undo')
  const live = await report('live')
  await review('hide')
  await act('new')
  assert(!web.context().open && !web.context().downloads, 'Project web state leaked')
  await web.show()
  assert(!data().files.length && !data().url && !data().sharing, 'Project download isolation')
  await act('apply')
  assert(web.context().open, 'An approval crossed projects')
  if (live) {
    await review('search', { query: 'circle of fifths music theory' })
    await act('apply')
    await wait(1200)
    await until(() => !data().busy, 'Real search timed out', 32000)
    await wait(750)
    console.log(
      'Live web',
      JSON.stringify({
        host: data().url ? new URL(data().url).hostname : '',
        title: data().title,
        error: data().error,
        visible: await report('visible'),
      }),
    )
    await capture('webGoogle')
  }
  await act('closeDoc')
  await until(
    () => workspace.active === first && data().files.length === 2 && web.context().open,
    'Project web restore',
  )
  await until(() => report('visible'), 'Guest restore')
  click('share')
  click('allow')
  await until(() => !data().sharing && !$('#dialog').open, 'Revoke sharing')
  await web.hide()
  await wait(120)
  s.dirty = dirty
  await api.changed(dirty, first.id)
  console.log('Web tests passed')
}
