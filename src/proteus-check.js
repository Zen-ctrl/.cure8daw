import { proteusPanel } from './proteus.js'
import { wav } from './sound.js'
import { playableMidi } from './plugins/vx.js'

export async function checkVX({ s, modal, dlg, api, assert, act, capture, wait, freeze, locked }) {
  const $ = (sel) => dlg.querySelector(sel)
  const btn = (id) => $('[data-vx="' + id + '"]')
  const done = async () => {
    for (let i = 0; i < 300 && dlg.inert; i++) await wait(10)
    assert(!dlg.inert, 'Editor operation hung')
  }
  await act('plugins')
  assert($('[data-do=proteus]'), 'Missing Proteus link')
  await act('proteus')
  assert($('#vx') && $('#vxTrack')?.options.length, 'Missing Proteus panel')
  dlg.close()
  const fromArchive = await api.report({ proteusLibrary: true })
  const bank = fromArchive || {
    name: 'QA',
    presets: Array.from({ length: 130 }, (_, number) => ({
      number,
      name: 'Test ' + number,
      lsb: number >> 7,
      msb: 0,
      program: number & 127,
    })),
    preview: true,
  }
  if (fromArchive) assert(bank.presets.length === 1024, 'Incomplete zip')
  const selected = s.p.tracks.findIndex(playableMidi)
  const source = s.p.tracks[selected],
    length = s.p.tracks.length
  const fixture = { id: 'test', name: 'Test VST', architecture: 'x86', format: 'VST2' }
  // Drive the complete UI and commit path without granting access to the
  // vendor binary. Native fixture processing is covered by host.test.js.
  let request
  const fake = async (id, options) => {
    request = options
    if (cancel) return null
    const buffer = new AudioBuffer({ numberOfChannels: 2, length: 4410, sampleRate: 44100 })
    for (let i = 0; i < 4410; i++) buffer.getChannelData(0)[i] = 0.1 * Math.sin(i * 0.04)
    return wav(buffer)
  }
  let cancel = true
  const show = (item) =>
    proteusPanel({
      modal,
      dlg,
      api,
      bank,
      item,
      tracks: s.p.tracks,
      selected,
      scan: async () => fixture,
      render: (vx) => locked(() => freeze(vx, fake)),
    })
  show()
  assert(btn('render').disabled, 'Missing instrument must disable Render')
  const list = $('#vxList')
  list.value = '129'
  list.dispatchEvent(new Event('change'))
  assert($('#vxProgram').value === '1' && $('#vxLSB').value === '1', 'Read EXB address')
  btn('save').click()
  btn('favorites').click()
  assert(list.length === 1 && list.value === '129', 'Bookmarks filter')
  btn('favorites').click()
  btn('save').click()
  const query = $('#vxQuery')
  query.value = fromArchive ? 'piano' : 'test 129'
  query.dispatchEvent(new Event('input'))
  assert(list.length > 0 && list.length < bank.presets.length, 'Filter patches')
  await wait(1600)
  await capture('proteusBank')
  btn('scan').click()
  await done()
  $('#vxChannel').value = '10'
  btn('render').click()
  await done()
  assert(
    !source.mute &&
      s.p.tracks.length === length &&
      request.channel === 10 &&
      request.editor &&
      request.address.program === 1 &&
      request.notes.length,
    'Canceled render or routing',
  )
  cancel = false
  btn('render').click()
  await done()
  assert(
    source.mute && s.p.tracks.length === length + 1 && s.p.tracks.at(-1).clips[0].audioId,
    'Insert stereo render',
  )
  await act('undo')
  assert(!s.p.tracks[selected].mute && s.p.tracks.length === length, 'Undo should restore the original')
  console.log('Proteus tests passed', bank.presets.length, 'presets · simulated audio')
}
