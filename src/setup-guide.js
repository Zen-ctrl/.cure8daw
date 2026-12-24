// Keep just the last two different launches in this local profile. This is
// independent of project recovery and makes no assumptions about other disks.
const storageKey = 'cure8.launches'
const valid = (v) =>
  typeof v === 'string' && /^\d+\.\d+\.\d+(?:-[\w.-]+)? (Full|Lite|Browser)$/.test(v) && v.length <= 60
export function launches(config, browser, storage) {
  const current = config.version + ' ' + (browser ? 'Browser' : config.lite ? 'Lite' : 'Full')
  if (!valid(current)) return []
  try {
    storage ??= globalThis.localStorage
    const prior = JSON.parse(storage.getItem(storageKey) || '[]')
    const history = [
      current,
      ...(Array.isArray(prior) ? prior : []).filter((v) => valid(v) && v !== current),
    ].slice(0, 2)
    storage.setItem(storageKey, JSON.stringify(history))
    return history
  } catch {
    return [current]
  }
}
export function setupSteps(profile, action, update = []) {
  const { windows, mac, browser, firefox, label } = profile
  const backup = browser
    ? 'Download each project as a .cure8 file. Confirm your files are in Downloads. Removing an extension can erase recovery copies and settings in this browser profile.'
    : 'Save open projects and copy important .cure8 files and source recordings outside the app folder. Export custom tools and themes. Quit other copies of CURE8.'
  if (action === 'update') return [...update]
  if (action === 'install') {
    const intro =
      'Choose ' +
      label +
      ' on the download page. If you already have an older version, use Update to keep the right copy.'
    if (browser)
      return [
        intro,
        'Extract the entire ZIP into a permanent folder. Keep manifest.json at the top of that folder.',
        firefox
          ? 'Open about:debugging#/runtime/this-firefox. Choose Load Temporary Add-on and select manifest.json. Repeat after restarting Firefox.'
          : 'Open the extensions manager in Chrome, Edge or Brave. Enable Developer mode, click Load unpacked and select the extracted folder.',
        'Pin CURE8 Studio. Click its icon and open a saved copy to check playback.',
      ]
    return [
      intro,
      windows
        ? 'Run Setup, confirm the edition, and follow the location and installation prompts. Windows builds are unsigned. Check the download checksum first.'
        : mac
          ? 'Open the disk image and drag cure8daw into Applications. Eject it and open the app from Applications. This beta is not notarized, so macOS may block launch.'
          : 'Keep the AppImage in a permanent folder. In its file permissions, allow execution. Open the file on a system with the browser sandbox enabled.',
      'Check the version in Settings. Choose the correct audio devices, then open a copy of a project.',
    ]
  }
  if (action !== 'remove') throw Error('Choose Install, Update or Remove.')
  if (browser)
    return [
      backup,
      firefox
        ? 'Open about:debugging#/runtime/this-firefox. Find CURE8 Studio under Temporary Extensions. Choose Remove, or restart Firefox.'
        : 'Close studio tabs. In the extensions manager, find CURE8 Studio in this profile, click Remove and confirm. A separate desktop bridge has its own entry.',
      'After removing the extension, you can move its extracted folder to the trash. Check for projects saved there first. Other browser profiles are separate.',
    ]
  return [
    backup,
    windows
      ? 'To upgrade, run the new installer directly. To remove, open Windows Installed apps, then quit CURE8. Find CURE8 DAW, check the edition and version, and choose Uninstall.'
      : mac
        ? 'Use Show in Finder to identify this app. Quit CURE8. In Applications, move only the intended cure8daw.app to the Trash. Eject any mounted installer.'
        : 'Use Show file to identify this AppImage. Quit CURE8 and move that AppImage to the trash. Remove shortcuts that point to it.',
    windows
      ? 'Follow the uninstaller prompts. Check for old standalone copies or shortcuts separately. Keep settings, models and projects unless you specifically want to remove them.'
      : 'Keep user data and recordings. Check for other copies before removing shortcuts or older downloads. Reinstall from Downloads if you need to return.',
  ]
}

export function showSetup({ config, profile, update, api, modal, esc, fail }) {
  const [, previous] = launches(config, profile.browser)
  modal(
    'CURE8 setup',
    `<section id="setupGuide" class="manualText">
    <h3>${esc(profile.label)} · ${esc(config.version)}</h3>
    <p>${previous ? 'Previously opened in this profile · ' + esc(previous) : 'Only this running copy is identified. Check older copies before replacing one.'}</p>
    <div class="row"><button data-path="install">Install</button><button data-path="update">Update</button><button data-path="remove">Uninstall</button></div>
    <article aria-live="polite"><b></b><progress></progress><p></p></article>
    <div class="row"><button id="setupBack">Back</button><button id="setupNext" class="primary">Next</button>
    <span class="push"></span><button id="setupLocate"></button><button id="setupOnline">Online guide</button></div>
    </section>`,
  )
  const el = document.getElementById('setupGuide'),
    get = (id) => el.querySelector(id)
  let path = 'update',
    index = 0
  const locate = get('#setupLocate')
  locate.textContent = profile.windows ? 'Open installed apps' : profile.mac ? 'Show in Finder' : 'Show file'
  function paint() {
    const steps = setupSteps(profile, path, update)
    for (const btn of el.querySelectorAll('[data-path]'))
      btn.setAttribute('aria-pressed', String(path === btn.dataset.path))
    get('article b').textContent = 'Step ' + (index + 1) + ' of ' + steps.length
    get('progress').max = steps.length
    get('progress').value = index + 1
    get('article p').textContent = steps[index]
    get('#setupBack').disabled = !index
    get('#setupNext').textContent = index === steps.length - 1 ? 'Done' : 'Next'
    locate.hidden = profile.browser || path !== 'remove' || !index
  }
  el.onclick = async (e) => {
    try {
      const target = e.target
      if (target.dataset.path) {
        path = target.dataset.path
        index = 0
      } else if (target === locate) return await api.updates('locate')
      else if (target.id === 'setupOnline') return await api.updates(path)
      else if (target.id === 'setupBack') index = Math.max(0, index - 1)
      else if (target.id === 'setupNext') {
        if (++index === setupSteps(profile, path, update).length) return el.closest('dialog').close()
      } else return
      paint()
    } catch (error) {
      fail(error)
    }
  }
  paint()
}
