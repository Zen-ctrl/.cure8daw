// Isolated Electron self-test profile. No device access or live downloads.
export async function checkExtensions({ s, act, api, assert, capture, wait, select, extensions }) {
  const q = (selector) => document.querySelector(selector)
  const button = (op, id) => q('[data-ex="' + op + '"]' + (id ? '[data-id="' + id + '"]' : ''))
  const click = (op, id) => {
    const b = button(op, id)
    assert(b && !b.disabled, 'Missing extension button ' + op + ' ' + (id || ''))
    b.click()
  }
  const change = (selector, value) => {
    const field = q(selector)
    assert(field, 'Missing ' + selector)
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  async function until(fn, label) {
    for (let i = 0; i < 150; i++) {
      if (fn()) return
      await wait(25)
    }
    throw Error(label + ' · ' + (q('.exStatus')?.textContent || 'No extension panel'))
  }
  await act('stop')
  const t = s.p.tracks.findIndex((row) => row.instrument !== 'drums' && row.clips[0]?.notes.length)
  assert(t >= 0, 'Demo has no pitched clip')
  select(t, 0)
  const original = JSON.stringify(s.p.tracks[t].clips)
  const count = s.p.tracks[t].clips.length
  const id = 'answer-back'
  await act('extensions')
  const initial = await api.extensions('list')
  assert(q('#extensionsButton') && button('run', id), 'Missing installed tool')
  assert(initial.length === 8 && initial.every((row) => row.enabled), 'Included tools missing')
  assert(extensions.search().length === 8, 'Included tools missing from Find')
  await capture('extensionLibrary')
  change('#exSearch', 'Answer Back')
  assert(document.querySelectorAll('.exCard').length === 1, 'Extension search missed')
  click('run', id)
  await until(() => button('preview'), 'Installed tool unavailable')
  click('preview')
  assert(!button('apply').disabled, 'Preview failed')
  change('[data-control="shift"]', 7)
  assert(button('apply').disabled, 'Old preview was not cleared')
  click('preview')
  assert(q('#exPreview').textContent.includes('7 semitones'), 'Wrong preview value')
  assert(JSON.stringify(s.p.tracks[t].clips) === original, 'Preview changed the project')
  await capture('extensionPreview')
  click('apply')
  assert(!q('#dialog').open && s.p.tracks[t].clips.length === count + 1, 'Extension failed to commit')
  assert(
    s.p.tracks[t].clips.at(-1).notes[0].pitch === s.p.tracks[t].clips[0].notes[0].pitch + 7,
    'Wrong transposition',
  )
  await act('undo')
  assert(JSON.stringify(s.p.tracks[t].clips) === original, 'Undo left a partial change')
  await act('find')
  change('#findQuery', 'Answer Back')
  await until(
    () => [...document.querySelectorAll('.findHit')].some((el) => el.textContent.includes('Answer Back')),
    'Missing Ctrl+K entry',
  )
  const hit = [...document.querySelectorAll('.findHit')].find((el) => el.textContent.includes('Answer Back'))
  hit.click()
  await until(() => button('toggle'), 'Opening from Find failed')
  click('toggle')
  await until(() => button('toggle')?.textContent === 'Enable', 'Disable failed')
  assert(
    extensions.search().length === 7 && !extensions.search().some((x) => x.action.endsWith(':' + id)),
    'Disabled tool in search',
  )
  click('toggle')
  await until(() => button('preview'), 'Enable failed')
  click('remove')
  assert(q('[data-control]').disabled, 'Controls stayed active during removal')
  click('keep')
  assert(!q('[data-control]').disabled, 'Cancel did not restore controls')
  click('remove')
  click('confirm')
  await until(() => button('restore') && !button('run', id), 'Remove failed')
  assert((await api.extensions('list')).length === 7, 'Removal was not preserved')
  click('restore')
  await until(() => button('run', id) && !button('restore'), 'Restore failed')
  click('run', id)
  click('remove')
  click('confirm')
  await until(() => button('restore'), 'Remove before manual install failed')
  click('tab', 'discover')
  click('review', id)
  await until(() => button('install'), 'Review unavailable')
  assert((await api.extensions('list')).length === 7, 'Review installed without confirmation')
  click('install')
  await until(() => button('preview'), 'Manual install failed')
  click('tab', 'create')
  change('#exEngine', 'local')
  change('#exName', 'Pocket shift')
  click('example', '0')
  await capture('extensionBuilder')
  click('generate')
  await until(() => button('install'), 'Local draft failed')
  click('edit')
  const json = JSON.parse(q('#exJson').value)
  assert(json.commands.length === 2 && json.controls.length === 2, 'Draft missing controls')
  change('#exJson', JSON.stringify({ ...json, commands: [{ action: 'file', op: 'open' }] }))
  click('validate')
  await until(() => q('.exError'), 'Invalid command accepted')
  assert(!button('install') && (await api.extensions('list')).length === 8, 'Unexpected draft installation')
  await act('dismiss')
  console.log('Extension install, preview, undo, search, removal, creation and validation passed')
}
