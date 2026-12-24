import { browserIO } from './io.js'
import { themes, extensions } from './library.js'
import { browserLibrary } from './file-library.js'

const system = /mac/i.test(navigator.platform)
  ? 'macOS'
  : /win/i.test(navigator.platform)
    ? 'Windows'
    : 'Linux'
const key = system === 'macOS' ? 'Cmd' : 'Ctrl'
const { version } = (globalThis.browser ?? globalThis.chrome).runtime.getManifest()
const desktop = () => {
  throw Error('This feature needs CURE8 desktop. Download your project to continue there.')
}
const idle = async () => null
const guide = (modal) =>
  modal(
    'CURE8 Browser Studio',
    `
  <div class="browserGuide">
    <h3>Start a session</h3>
    <p>Use + for a blank project or drop a .cure8, MIDI or audio file on the arrangement. Click the microphone to record a part or turn a take into MIDI.</p>
    <div class="row"><button data-do="new">New project</button><button data-do="open">Open file</button><button data-do="mic">Record or import</button></div>
    <h3>Find local files</h3>
    <p>Drop a folder into Studio or use Library to choose files. Search them in this tab and download organized copies as a ZIP. Native plug-ins and Logic packages appear for reference only. Your originals stay in place.</p>
    <h3>Play and edit</h3>
    <p>Press Space to play and Shift + Space for reverse. Drag the ruler to seek. Hold ${key} and scroll to zoom. Double-click an empty lane to add a clip.</p>
    <p>Try “Set tempo to 110 BPM” in Edit or “What chords are in F minor?” in Ask. Commands and theory tools run locally.</p>
    <h3>Keep a copy</h3>
    <p>Save downloads a new .cure8 file with your audio. Check the download before closing. Recovery copies stay in this browser profile and may disappear if you remove the extension or clear storage.</p>
    <div class="row"><button class="primary" data-do="save">Download project</button><button data-do="recover">Open recovery</button><button data-do="settings">Settings</button></div>
  </div>`,
  )

function bootError(error) {
  console.error(error)
  const notice = document.createElement('div')
  notice.className = 'browserError'
  notice.setAttribute('role', 'alert')
  notice.textContent =
    'Studio could not start. Check local storage permissions, then reload. ' + String(error).split('\n')[0]
  document.body.append(notice)
}

const io = browserIO()
window.studio = Object.freeze({
  ...io,
  library: browserLibrary(io.drop),
  themes,
  extensions,
  async atelierEngine() {
    const file = await fetch('../assets/atelier.wasm')
    if (!file.ok) throw Error('Could not read the bundled Atelier engine.')
    return new Uint8Array(await file.arrayBuffer())
  },
  async audioCodec() {
    const file = await fetch('../assets/audio-libav.wasm')
    if (!file.ok) throw Error('Could not read the bundled audio converter.')
    return new Uint8Array(await file.arrayBuffer())
  },
  browser: {
    guide,
    card: `<div class="card"><b>Browser Studio</b><p>Save downloads a .cure8 project with your audio. You can reopen it here or in the desktop app.</p><button data-do="help">Quick guide</button></div>`,
    web: {
      label() {},
      activate() {},
      context: () => ({ sharing: false, open: false }),
      prepare: desktop,
      run: desktop,
      show: desktop,
    },
  },
  config: async () => ({
    version,
    system,
    lite: true,
    mode: 'off',
    bridge: { enabled: false },
    windows: false,
    mac: false,
  }),
  on() {},
  ready: idle,
  queuedProject: idle,
  cancel: idle,
  window: idle,
  report: async (result) => {
    if (result.error) bootError(result.error)
  },
  updates: (action = 'update') => {
    if (!['install', 'update', 'remove'].includes(action)) throw Error('Choose a setup step.')
    const platform = /Firefox\//.test(navigator.userAgent) ? 'firefox' : 'chromium'
    const query = new URLSearchParams({ platform, version, action })
    window.open('https://cure8.media/downloads?' + query + '#setup', '_blank', 'noopener,noreferrer')
  },
  ai: async () => {
    throw Error(
      'Try “Set tempo to 110 BPM” in Edit or a key or scale question in Ask. Open the local commands guide for help.',
    )
  },
  agents: desktop,
  scan: desktop,
  inspect: desktop,
  separate: desktop,
  plugin: desktop,
  proteus: desktop,
  model: desktop,
  bridge: desktop,
  download: desktop,
  web: desktop,
})

const save = document.querySelector('#webButton')
save.removeAttribute('aria-expanded')
save.dataset.do = 'save'
save.title = 'Download .cure8 project'
save.textContent = 'Save'
const open = document.querySelector('#labButton')
open.dataset.do = 'open'
open.title = 'Open a project or import audio and MIDI'
document.querySelector('#projects [data-do=new]').title = 'New project tab'
document.querySelector('#themeButton').title = 'Theme studio'
document.querySelector('#findButton').title = 'Find anything · ' + key + '+F'
document.querySelector('#prompt').placeholder = 'Try “Set tempo to 110 BPM”'
import('../src/app.js').catch(bootError)
