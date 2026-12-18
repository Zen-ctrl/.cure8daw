import { loadAppearance } from './theme-panel.js'
export async function checkThemes({ assert, capture, wait, api, act, audio }) {
  const $ = (s) => document.querySelector(s),
    all = (s) => Array.from(document.querySelectorAll(s))
  const style = document.documentElement.style
  const field = (k) => $('[data-field="' + k + '"]').click()
  const idle = async () => {
    for (let i = 0; i < 400 && $('#themeStudio[aria-busy=true]'); i++) await wait(25)
    assert(!$('#themeStudio[aria-busy=true]'), 'Timed out loading the library')
    if ($('#thNotice.th-error')) throw Error($('#thNotice').textContent)
  }
  const click = async (id) => {
    const el = $('[data-th="' + id + '"]')
    assert(el && !el.disabled, 'Theme control unavailable ' + id)
    el.click()
    await idle()
  }
  const edit = (sel, value) => {
    const el = $(sel)
    el.value = value
    for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, { bubbles: true }))
  }
  const open = async () => {
    $('#themeButton').click()
    await idle()
    assert($('#themeStudio') && all('[data-field]').length === 22, 'Open color fields')
  }
  await act('play')
  const anchor = audio.anchor
  await open()
  assert(all('#thIncluded .th-card').length === 14, 'Bundled theme files missing')
  const before = style.getPropertyValue('--green')
  edit('.cw-hex', '#a892fe')
  assert(style.getPropertyValue('--green') === '#a892fe', 'Applying hex to accent')
  await click('undo')
  assert(style.getPropertyValue('--green') === before, 'Undo color')
  await click('redo')
  field('green')
  await click('lock')
  await click('all')
  await click('shuffle')
  assert(style.getPropertyValue('--green') === '#a892fe', 'Locked accent')
  await click('light')
  assert(
    document.documentElement.dataset.theme === 'light' && style.getPropertyValue('--green') === '#a892fe',
    'Light mode preserves locks',
  )
  await click('light')
  await click('one')
  await click('lock')
  field('notes')
  edit('.cw-hex', '#28dddd')
  assert(style.getPropertyValue('--notes') === '#28dddd', 'Custom notes')
  await click('auto')
  assert(!style.getPropertyValue('--notes'), 'Restore track colors')
  await click('tabLibrary')
  await click('included:3')
  assert(document.documentElement.dataset.theme === 'light', 'Light theme')
  await wait(1150)
  await capture('themeLight')
  await click('included:4')
  assert(
    !$('#themeBackdrop').hidden && $('#themeBackdrop div').style.backgroundImage.includes('gif;base64,'),
    'GIF wallpaper',
  )
  await capture('themeLibrary')
  await click('tabColors')
  field('green')
  await capture('themeStudio')
  await click('tabWallpaper')
  edit('[data-option=scope]', 'timeline')
  edit('[data-value=strength]', '68')
  assert(
    $('#themeBackdrop').style.width &&
      /^#[0-9a-f]{6}52$/i.test(style.getPropertyValue('--timeline')) &&
      style.getPropertyValue('--sidebar').length === 7,
    'Wallpaper placement',
  )
  await wait(600)
  await capture('themeWall')
  $('#thStill').click()
  await idle()
  assert($('#themeBackdrop div').style.backgroundImage.includes('webp;base64,'), 'Pause animation')
  edit('#themeName', 'Test copy')
  await click('save')
  assert((await api.themes('load')).saved[0]?.name === 'Test copy', 'Save to library')
  await click('apply')
  assert(!$('#themeStudio') && (await api.themes('active')).background.still, 'Persist active theme')
  assert(audio.playing && audio.anchor === anchor, 'Theme preview interrupted playback')
  await act('stop')
  await loadAppearance()
  await open()
  await click('tabLibrary')
  await click('included:5')
  assert($('#themeBackdrop div').style.backgroundImage.includes('png;base64,'), 'Static wallpaper')
  await click('close')
  assert(
    $('#themeBackdrop div').style.backgroundImage.includes('webp;base64,'),
    'Cancel and restore paused animation',
  )
  await open()
  await click('tabLibrary')
  await click('delete:0')
  await click('yes')
  assert(!(await api.themes('load')).saved.length, 'Delete saved palette')
  await click('reset')
  await click('apply')
  assert($('#themeBackdrop').hidden && style.getPropertyValue('--green') === before, 'Default palette')
  const dt = new DataTransfer()
  const basic = { format: 'cure8theme', version: 1, name: 'Example', colors: { green: '#7788ff' } }
  dt.items.add(new File([JSON.stringify(basic)], 'Example.cure8theme'))
  window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, cancelable: true }))
  await idle()
  assert(
    $('#themeName')?.value === 'Example' && style.getPropertyValue('--green') === '#7788ff',
    'Drop standalone theme',
  )
  await click('close')
  const picture = new DataTransfer()
  const bytes = Uint8Array.fromBase64('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==')
  picture.items.add(new File([bytes], 'example.gif', { type: 'image/gif' }))
  window.dispatchEvent(new DragEvent('drop', { dataTransfer: picture, cancelable: true }))
  await idle()
  assert($('#thInfo')?.textContent.includes('GIF') && !$('#themeBackdrop').hidden, 'Drop custom GIF')
  await click('close')
  document.body.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'T',
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    }),
  )
  await idle()
  assert($('#themeStudio') && $('#dialog').open, 'Theme shortcut')
  await click('close')
  console.log('Theme tests passed', all('#themeStudio').length)
}

export async function checkLayouts({ api, act, assert, wait, capture, audio }) {
  const themes = await api.themes('bundled')
  const $ = (s) => document.querySelector(s)
  const dock = () => document.documentElement.dataset.layout
  const check = async (name, file) => {
    const theme = themes.find((t) => t.name === name)
    assert(theme, 'Missing theme ' + name)
    await api.themes('apply', theme)
    await loadAppearance()
    await wait(1750)
    assert(dock() === (theme.layout || 'studio'), 'Read back layout ' + name)
    if (!$('body').classList.contains('noside'))
      assert(
        $('aside').offsetLeft > $('#workspace').offsetLeft === ['broadcast', 'sleeve'].includes(dock()),
        'Dock order',
      )
    assert(
      $('#arrangeArea').offsetTop > $('#detail').offsetTop === (dock() === 'foundry'),
      'Arrangement order',
    )
    assert($('#workspace').offsetWidth > 480, 'Workspace disappeared')
    await capture(file)
  }
  if (document.body.classList.contains('noside')) await act('side')
  const original = await api.themes('active')
  try {
    await act('play')
    const clock = audio.anchor
    await check('Relay FM', 'layoutRelay')
    assert(
      $('#fmScope').dataset.ready && $('#fmTime').textContent !== '00:00.00',
      'Broadcast monitor did not run',
    )
    $('#themeButton').click()
    for (let i = 0; i < 250 && (!$('#thLayout') || $('#themeStudio[aria-busy=true]')); i++) await wait(30)
    const el = $('#thLayout')
    const chooser = $('#thPreset')
    for (const [id, layout] of [
      ['Marigold', 'sleeve'],
      ['Index', 'index'],
      ['Foundry', 'foundry'],
      ['Relay FM', 'broadcast'],
    ]) {
      const i = themes.findIndex((t) => t.name === id)
      chooser.value = String(i)
      chooser.dispatchEvent(new Event('change', { bubbles: true }))
      for (let tries = 0; tries < 100 && $('#themeStudio[aria-busy=true]'); tries++) await wait(30)
      assert(dock() === layout && $('#thLayout').value === layout, 'Preset switch ' + id)
    }
    el.value = 'studio'
    el.dispatchEvent(new Event('change', { bubbles: true }))
    assert(dock() === 'studio', 'Live layout preview')
    $('[data-th=close]').click()
    await wait(150)
    assert(!$('#themeStudio') && dock() === 'broadcast', 'Cancel layout preview')
    for (const theme of themes.slice(9)) await check(theme.name, 'layout' + theme.name.split(' ').at(-1))
    await check('Studio', 'layoutStudio')
    assert(audio.playing && audio.anchor === clock, 'Layout change restarted transport')
    console.log('Layout tests passed', themes.length)
  } finally {
    await act('stop')
    await api.themes('apply', original || themes[0])
    await loadAppearance()
  }
}
