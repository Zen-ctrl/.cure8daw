import { app, BrowserWindow, dialog, ipcMain, session, shell, Menu, clipboard } from 'electron'
import { join, basename, dirname, extname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { readFile, mkdir, writeFile, stat, realpath } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { Worker } from 'node:worker_threads'
import { createBrowserHost } from './web/host.js'
import { registerSeparation } from './stem-client.js'
import { registerAgents } from './agents/main.js'
import { Documents } from './documents.js'
import { printStore } from './instrument-print.js'
import { createThemeStore } from './theme-store.js'
import { createExtensionStore } from './extensions/store.js'
import { atomic, pack, packParts, unpack, readLimited } from './files.js'
import { askAI, stopAI, bundled, validateConnection } from './assistant.js'
import { createBridge } from './bridge.js'
import { isVX } from './plugins/vx.js'
import { findBank, readBank } from './plugins/banks.js'
import { previewComposer } from './plugins/composer-zip.js'
import { scanPlugins, registerPlugin, inspectPlugin, renderPlugin } from './plugins/index.js'
import { createDesktopLibrary } from './library-desktop.js'
import { circuitModel, checkCircuitAudio } from './plugins/circuit.js'
import { createCircuitFolders } from './plugins/circuit-folders.js'
import { desktopAudioExporter } from './audio-exports-desktop.js'
const packaged = app.isPackaged ? JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')) : null
const lite = packaged ? packaged.cure8Edition === 'lite' : process.argv.includes('--lite')
const circuitPreview = packaged?.cure8CircuitPreview === true
import { install, remove, optional, installed } from './models.js'
import {
  desktopRuntime,
  engineInstalled,
  enginePath,
  installEngine,
  removeEngine,
  serverName,
} from './runtime.js'
const src = dirname(fileURLToPath(import.meta.url)),
  root = dirname(src),
  runtime = join(app.isPackaged ? process.resourcesPath : root, 'runtime')
const page = join(src, 'index.html'),
  testing = process.argv.includes('--self-test')
if (circuitPreview && !testing && !app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', join(app.getPath('appData'), 'CURE8 Circuit Preview'))
  app.setPath('sessionData', app.getPath('userData'))
}
if (!testing && app.isPackaged && !app.requestSingleInstanceLock()) app.exit(0)
const sampleTest = testing && !app.isPackaged && process.argv.includes('--live-sample')
if (testing) app.setPath('userData', join(app.getPath('temp'), 'cure8-selftest-' + randomUUID()))
const data = app.getPath('userData'),
  cache = join(data, 'ImportCache'),
  models = join(data, 'Models')
const windows = process.platform === 'win32'
const mac = process.platform === 'darwin'
const immutableModel = !lite && !windows
const disabledModel = join(data, 'bundled-model-disabled')
const engineDir = lite && desktopRuntime.available ? enginePath(data) : runtime
const engineReady = () => (lite ? engineInstalled(data) : existsSync(join(runtime, serverName)))
const smallDir = lite ? models : runtime
const smallEnabled = () => installed(smallDir) && (!immutableModel || !existsSync(disabledModel))
const documents = new Documents(data)
let browser
const prefs = join(data, 'model.json'),
  recovery = join(data, 'Recovery.cure8')
const formats = [
  'cure8',
  'als',
  'alc',
  'flp',
  'logicx',
  'logic',
  'lso',
  'fsc',
  'zip',
  'mid',
  'midi',
  'kar',
  'rmi',
  'mmp',
  'mmpz',
  'mpt',
]
const audioExt = ['wav', 'mp3', 'flac', 'ogg', 'opus', 'webm', 'm4a', 'aac', 'aif', 'aiff', 'aifc', 'caf']
const ext = (f) => extname(f).slice(1).toLowerCase()
let locked = false,
  w,
  downloader,
  settings = { mode: lite ? 'off' : 'bundled' },
  granted = new Map()
const send = (topic, value) => {
  if (w && !w.isDestroyed()) w.webContents.send(topic, value)
}
const show = async (properties, name, extensions) =>
  (await dialog.showOpenDialog(w, { properties, filters: extensions ? [{ name, extensions }] : [] }))
    .filePaths[0]
const saveAs = async (name, format) =>
  (
    await dialog.showSaveDialog(w, {
      defaultPath: name.replace(/[<>:"/\\|?*]/g, '_') + '.' + format,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    })
  ).filePath
const confirm = (message, detail, button = 'Continue') =>
  dialog.showMessageBoxSync(w, {
    type: 'warning',
    buttons: ['Cancel', button],
    defaultId: 0,
    cancelId: 0,
    message,
    detail,
  }) === 1
const allowClose = () =>
  !documents.dirty ||
  confirm(
    'Discard unsaved edits in all tabs?',
    'Save each project you want to keep before closing cure8daw.',
    'Discard all',
  )
let sessionToken = '',
  sessionId = 0
const requests = new Map()
const bridge = createBridge(
  (method, params) =>
    new Promise((resolve, reject) => {
      if (!w || w.isDestroyed() || requests.size >= 12) return reject(Error('Editor unavailable or busy.'))
      const id = randomUUID()
      const timer = setTimeout(() => {
        requests.delete(id)
        reject(Error('Editor timed out. Check state before retrying.'))
      }, 20000)
      requests.set(id, { resolve, reject, timer })
      send('agentRequest', { id, method, params, sessionId })
    }),
)
function retire() {
  sessionId++
  for (const r of requests.values()) {
    clearTimeout(r.timer)
    r.reject(Error('Control session ended.'))
  }
  requests.clear()
  return bridge.stop()
}
const bridgeStatus = () => {
  const { enabled, port } = bridge.info()
  return { enabled, port, sessionId }
}
const config = () => ({
  ...settings,
  path: ['server', 'harness'].includes(settings.mode) ? settings.path : undefined,
  tokenSet: !!sessionToken,
  lite,
  circuitPreview,
  bridge: bridgeStatus(),
  engine: engineReady(),
  system: { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }[process.platform] || process.platform,
  windows,
  mac,
  arch: process.arch,
  immutableModel,
  engineMB: desktopRuntime.available ? Math.ceil(desktopRuntime.archiveBytes / 1e6) : 0,
  bundled: smallEnabled(),
  qwen4: installed(models, true),
  version: app.getVersion(),
  recovery: existsSync(recovery),
})
async function choose(next) {
  const { token, ...saved } = next
  await mkdir(data, { recursive: true })
  // Session credentials are never serialized. A keyed connection must be re-enabled after restart.
  await atomic(prefs, JSON.stringify(token ? { ...saved, mode: 'off', lastMode: saved.mode } : saved))
  stopAI()
  settings = saved
  sessionToken = token || ''
  return config()
}
function parse(file) {
  return new Promise((ok, bad) => {
    const worker = new Worker(new URL('./import-worker.js', import.meta.url), {
      workerData: [file, cache],
      resourceLimits: { maxOldGenerationSizeMb: 1024 },
    })
    const timer = setTimeout(() => {
      worker.terminate()
      bad(Error('Import timed out.'))
    }, 90000)
    worker.once('message', (r) => {
      clearTimeout(timer)
      r.error ? bad(Error(r.error)) : ok(r.data)
    })
    worker.once('error', (e) => {
      clearTimeout(timer)
      bad(e)
    })
    worker.once('exit', (code) => {
      clearTimeout(timer)
      if (code) bad(Error('Import worker stopped.'))
    })
  })
}
// Keep offline pitch processing off the editor, browser and audio threads.
function pitchLoop(data) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./web/pitch-worker.js', import.meta.url), {
      workerData: data,
      resourceLimits: { maxOldGenerationSizeMb: 192 },
    })
    const timer = setTimeout(() => {
      void worker.terminate()
      reject(Error('Loop correction timed out.'))
    }, 30000)
    worker.once('message', (r) => {
      clearTimeout(timer)
      r.error ? reject(Error(r.error)) : resolve(r)
    })
    worker.once('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    worker.once('exit', () => {
      clearTimeout(timer)
      reject(Error('Pitch processor stopped.'))
    })
  })
}
async function openProject(file, tab = 'home', recovering = false) {
  if (!file) return
  if (audioExt.includes(ext(file))) return importAudio(file, tab)
  let packageFolder = false
  if ((await stat(file)).isDirectory()) {
    const { folderProject } = await import('./imports/logic.js')
    file = await folderProject(await realpath(file))
    packageFolder = (await stat(file)).isDirectory()
  }
  if (!packageFolder && !formats.includes(ext(file)))
    throw Error('Choose an Ableton, FL Studio, Logic, LMMS, MIDI or .cure8 project.')
  const existing = !recovering && documents.owner(file)
  if (existing) return { existing }
  let project,
    bank = new Map()
  if (ext(file) === 'cure8') {
    const r = unpack(await readLimited(file))
    project = r.project
    bank = r.media
  } else {
    await mkdir(cache, { recursive: true })
    project = await parse(file)
    const known = new Map()
    let total = 0
    for (const t of project.tracks)
      for (const c of t.clips)
        if (c.audioPath) {
          const path = c.audioPath
          c.fileName ||= basename(path)
          delete c.audioPath
          if (!c.offline && audioExt.includes(ext(path)) && !path.startsWith('\\\\')) {
            if (!known.has(path))
              try {
                const bytes = await readLimited(path, Math.min(128 * 1024 * 1024, 384 * 1024 * 1024 - total)),
                  id = randomUUID()
                total += bytes.length
                known.set(path, id)
                bank.set(id, bytes)
              } catch {
                known.set(path, null)
              }
            c.audioId = known.get(path)
          }
          c.offline = !c.audioId
        }
  }
  const opened = documents.open(project, bank, ext(file) === 'cure8' && !recovering ? file : '')
  if (!recovering && ext(file) !== 'cure8') opened.imported = basename(file)
  return opened
}
async function importAudio(file, tab) {
  if (!file) return
  if (!audioExt.includes(ext(file))) throw Error('Choose an audio file.')
  const bytes = await readLimited(file, 128 * 1024 * 1024),
    id = documents.stash(tab, bytes)
  return { audio: { id, bytes, name: basename(file) } }
}
let takeExports = null
async function saveFile(name, format, bytes) {
  if (testing && takeExports && ['wav', 'mid'].includes(format)) {
    takeExports[format] = Buffer.from(bytes)
    return true
  }
  const file = await saveAs(name, format)
  if (!file) return false
  if (ext(file) !== format) throw Error('Choose a .' + format + ' filename.')
  await atomic(file, Buffer.from(bytes))
  return true
}
function handle(name, fn) {
  ipcMain.handle(name, (e, ...args) => {
    if (e.senderFrame !== w.webContents.mainFrame || !e.senderFrame.url.startsWith(pathToFileURL(page).href))
      throw Error('Unknown sender.')
    return fn(...args)
  })
}
handle('themes', createThemeStore({ data, show, saveAs }))
handle('extensions', createExtensionStore({ data, show, saveAs }))
handle('atelierEngine', () => readFile(join(root,'assets','atelier.wasm')))
handle('audioCodec', () => readFile(join(root, 'assets', 'audio-libav.wasm')))
registerSeparation({
  handle,
  show,
  audioExt,
  documents,
  showDocs: () =>
    shell.showItemInFolder(
      join(app.isPackaged ? process.resourcesPath : root, 'pipeline', windows ? 'WINDOWS.md' : 'README.md'),
    ),
})
const stopAgents = registerAgents({
  handle,
  data,
  sidecar: app.isPackaged ? join(process.resourcesPath, 'agents') : join(src, 'agents', 'sidecar'),
  ...(testing && !app.isPackaged && process.env.CURE8_LAYA_TEST
    ? { folder: process.env.CURE8_LAYA_TEST }
    : {}),
})
handle('web', async (op, id, x) => {
  try {
    return await browser.handle(op, id, x)
  } catch (e) {
    return { webError: e.message || 'Could not complete the browser action.' }
  }
})
handle('window', (action) => {
  if (action === 'min') w.minimize()
  if (action === 'max') {
    if (w.isMaximized()) w.unmaximize()
    else w.maximize()
  }
  if (action === 'close') w.close()
})
handle('guard', (on) => {
  locked = !!on
})
handle('changed', (v, id) => {
  documents.get(id).dirty = !!v
})
handle('project', async (type, id) => {
  if (type === 'new' || type === 'demo') return { id: documents.create() }
  if (type === 'folder') return openProject(await show(['openDirectory'], 'Project folder'), id)
  return openProject(await show(['openFile'], 'Music projects and audio', [...formats, ...audioExt]), id)
})
handle('drop', (file, id) => openProject(file, id))
handle('pitchLoop', async (data, id) => {
  documents.get(id)
  const { bytes, before, after } = await pitchLoop(data)
  return { id: documents.stash(id, Buffer.from(bytes)), bytes, before, after }
})
handle('audio', async (id) => importAudio(await show(['openFile'], 'Audio', audioExt), id))
handle('voiceFile', async () => {
  const file = await show(['openFile'], 'Voice or instrument recording', audioExt)
  if (!file) return null
  if (!audioExt.includes(ext(file))) throw Error('Choose a voice or instrument recording.')
  return { name: basename(file), bytes: await readLimited(file, 128 * 1024 * 1024) }
})
handle('load', (key) => documents.media.get(key))
handle('instrumentPrint', printStore({
  owner: (id) => documents.get(id),
  media: documents.media,
  encode: (bytes) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
  measure: (p, bank) => packParts(p, bank).reduce((sum, part) => sum + part.length, 0),
}))
handle('checkSketch', (project, ids, frames) => {
  if (!Array.isArray(ids) || ![0, 2].includes(ids.length) || !Number.isInteger(frames) || frames < 1 || frames > 14400000)
    throw Error('Invalid voice sketch size.')
  // Preflight the actual save layout with size-only entries for pending WAVs.
  const bank = new Map(documents.media)
  for (const id of ids) {
    if (typeof id !== 'string' || id.length !== 36 || bank.has(id)) throw Error('Invalid sketch reference.')
    bank.set(id, { length: 44 + frames * 4 })
  }
  const parts = packParts(project, bank)
  if (parts.reduce((sum, part) => sum + part.length, 0) > 512 * 1024 * 1024 - 4096)
    throw Error('Not enough project space for these parts. Save a smaller arrangement first.')
})
handle('stash', (bytes, id) => {
  if (!bytes?.byteLength || bytes.byteLength > 268435456) throw Error('Recording too large.')
  return documents.stash(id, Buffer.from(bytes))
})
handle('share', (tab, keys) => documents.share(tab, keys))
handle('closeDoc', (id) => {
  const doc = documents.get(id)
  if (doc.dirty) {
    const answer = dialog.showMessageBoxSync(w, {
      type: 'question',
      message: 'Save changes before closing this tab?',
      detail: 'Discard closes the project without saving recent edits.',
      buttons: ['Save', 'Cancel', 'Discard'],
      defaultId: 0,
      cancelId: 1,
    })
    if (answer === 1) return null
    if (answer === 0) return 'save'
  }
  browser?.closeTab(id)
  return documents.close(id)
})
handle('save', async (p, as, id) => {
  const d = documents.get(id)
  const file = (!as && d.path) || (await saveAs(p.name, 'cure8'))
  if (!file) return
  if (ext(file) !== 'cure8') throw Error('Use the .cure8 extension.')
  await documents.save(id, file, p)
  return basename(file)
})
handle('autosave', (p, id) => documents.autosave(id, p))
handle('recentRecovery', () => documents.recoveries())
handle('recover', async (key) => {
  if (!key) key = (await documents.recoveries())[0]?.key
  const f = documents.files.get(key)
  if (f) return openProject(f, undefined, true)
})
handle('render', (name, bytes) => saveFile(name, 'wav', bytes))
handle('audioExport', desktopAudioExporter({
  saveAs,
  async chooseFolder(count) {
    const result = await dialog.showOpenDialog(w, {
      title: 'Save up to ' + count + ' converted audio files',
      buttonLabel: 'Save copies here',
      properties: ['openDirectory', 'createDirectory'],
    })
    return result.filePaths[0]
  },
}))
handle('visualExport', async (name, format, bytes) => {
  if (
    typeof name !== 'string' ||
    !['png', 'webm'].includes(format) ||
    !(bytes instanceof Uint8Array) ||
    bytes.byteLength > 96 * 1024 * 1024 ||
    bytes.byteLength < 16
  )
    throw Error('Invalid visual export.')
  const expected = format === 'png' ? [137, 80, 78, 71, 13, 10, 26, 10] : [26, 69, 223, 163]
  if (expected.some((b, i) => bytes[i] !== b)) throw Error('Visual file type mismatch.')
  if (testing) {
    await writeFile(join(process.cwd(), 'smoke-visual.' + format), bytes)
    return true
  }
  return saveFile(name.slice(0, 120), format, bytes)
})
handle('midi', async (p) => saveFile(p.name, 'mid', (await import('./imports/index.js')).exportMidi(p)))
handle('config', () => config())
handle('bridge', async (op, port = 0) => {
  if (op === 'copy') {
    const info = bridge.info()
    if (!info.enabled) throw Error('Start the bridge first.')
    clipboard.writeText(info.token)
  } else if (op === 'stop') await retire()
  else if (op === 'start') {
    if (port !== 0 && (!Number.isInteger(port) || port < 1024 || port > 65535))
      throw Error('Enter a port from 1024 to 65535, or 0 for automatic.')
    await retire()
    await bridge.start(port)
  } else throw Error('Unknown bridge action.')
  return bridgeStatus()
})
handle('agentReply', (id, result) => {
  const item = requests.get(id)
  if (!item) return
  requests.delete(id)
  clearTimeout(item.timer)
  if (result.error) item.reject(Error(String(result.error).slice(0, 420)))
  else item.resolve(result.value)
})
handle('model', async (mode, extra = {}) => {
  if (downloader) throw Error('Finish the download before changing models.')
  if (mode === 'off') return choose({ mode: 'off' })
  if (mode === 'server' || mode === 'harness') return choose(validateConnection({ ...extra, mode }))
  if (mode === 'removeEngine' && lite) {
    if (
      engineReady() &&
      confirm(
        'Remove the optional CPU engine?',
        'Model weights and music are kept. You can reinstall the engine later.',
        'Remove',
      )
    ) {
      stopAI()
      await new Promise((done) => setTimeout(done, 350))
      await removeEngine(data)
      if (['file', 'bundled'].includes(settings.mode)) return choose({ mode: 'off' })
    }
    return config()
  }
  if (mode === 'remove' && immutableModel) {
    if (
      confirm(
        'Disable built-in Qwen for this account?',
        'This read-only app contains the model. Use Lite to keep it off disk. Your projects and external models are untouched.',
        'Disable',
      )
    ) {
      await mkdir(data, { recursive: true })
      await atomic(disabledModel, 'disabled')
      if (settings.mode === 'bundled') return choose({ mode: 'off' })
    }
    return config()
  }
  if (mode === 'file') {
    const path = await show(['openFile'], 'GGUF model', ['gguf'])
    if (path) return choose({ mode, path, name: basename(path) })
  }
  if (mode === 'large' && installed(models, true))
    return choose({ mode: 'file', path: join(models, optional), name: 'Qwen4 35B · Q2' })
  if (mode === 'remove' || mode === 'remove4') {
    const big = mode === 'remove4'
    if (
      confirm(
        'Remove ' + (big ? 'Qwen4' : 'Qwen3 0.6B') + '?',
        'Only the managed model weights will be deleted. This leaves your music, custom models and the inference runtime in place.',
        'Remove',
      )
    ) {
      stopAI()
      await remove(big ? models : smallDir, big)
      if ((!big && settings.mode === 'bundled') || (big && settings.path === join(models, optional)))
        return choose({ mode: 'off' })
    }
  }
  if (mode === 'bundled' && installed(smallDir)) {
    if (immutableModel && existsSync(disabledModel)) {
      const { unlink } = await import('node:fs/promises')
      await unlink(disabledModel)
    }
    return choose({ mode })
  }
  return config()
})
handle('download', async (big) => {
  if (big === 'engine') {
    if (!lite || engineReady()) return config()
    if (!desktopRuntime.available)
      throw Error('Use a local model server or the Full edition on this platform.')
    if (downloader) throw Error('A download is already running.')
    if (
      !confirm(
        'Install the local CPU engine?',
        'Download the llama.cpp runtime for ' +
          config().system +
          ' (' +
          config().engineMB +
          ' MB) from GitHub, verify it and install it in the app data folder. Model weights are separate.',
        'Install',
      )
    )
      return config()
    downloader = new AbortController()
    try {
      await installEngine(data, downloader.signal, (n) => send('progress', String(n)))
      return config()
    } finally {
      downloader = null
    }
  }
  if (downloader) throw Error('Download already in progress.')
  if (!big && immutableModel)
    throw Error('Built-in weights are part of the Full app. Reinstall the package to repair them.')
  if (installed(big ? models : smallDir, !!big)) return config()
  if (
    !confirm(
      big ? 'Install Qwen4 35B Q2 on this PC?' : 'Download Qwen3 0.6B?',
      big
        ? 'Downloads 27.7 GB in two files from Unsloth on Hugging Face. 48 GB RAM recommended. Loading on lower-memory systems may be slow.'
        : 'Downloads 639 MB from Qwen on Hugging Face.',
      'Download',
    )
  )
    return config()
  downloader = new AbortController()
  try {
    const path = await install(big ? models : smallDir, !!big, downloader.signal, (n) => send('progress', n))
    return choose(big ? { mode: 'file', path, name: 'Qwen4 35B · Q2' } : { mode: 'bundled' })
  } finally {
    downloader = null
  }
})
handle('ai', (payload) => {
  if (downloader) throw Error('Wait for the download to finish.')
  if (settings.mode === 'off') throw Error('Connect a model or agent in Settings.')
  if (['file', 'bundled'].includes(settings.mode) && !engineReady())
    throw Error('Open Connections and install the local CPU engine to use these weights.')
  const selected =
    settings.mode === 'bundled' ? { mode: 'bundled', weights: join(smallDir, bundled) } : settings
  return askAI(engineDir, { ...selected, token: sessionToken }, payload)
})
handle('cancel', () => {
  stopAI()
  downloader?.abort()
})
let plugins = [],
  vxFile,
  vxBank
let copyingLibrary = false
const library = createDesktopLibrary({
  pick: async (folders) => {
    const options = { properties: [folders ? 'openDirectory' : 'openFile', 'multiSelections'] }
    if (!folders) options.filters = [{
      name: 'Music and plug-ins',
      extensions: [...formats.filter((s) => s !== 'zip'), ...audioExt, 'vst', 'vst2', 'vst3', 'dll', 'so'],
    }]
    if (folders && mac) options.properties.push('treatPackageAsDirectory')
    return (await dialog.showOpenDialog(w, options)).filePaths
  },
  destination: () => show(['openDirectory', 'createDirectory'], 'Location for organized copies'),
  confirm,
  openProject,
  reveal: (path) => shell.showItemInFolder(path),
  review: async (path) => {
    const item = await registerPlugin(path)
    granted.delete(item.id)
    plugins = [item, ...plugins.filter((p) => p.id !== item.id)]
    return plugins
  },
})
handle('library', async (op, arg, tab) => {
  if (op !== 'organize') return library(op, arg, tab)
  if (copyingLibrary) throw Error('Wait until the current copy finishes.')
  copyingLibrary = true
  try {
    return await library(op, arg, tab)
  } finally {
    copyingLibrary = false
  }
})
handle('proteus', async (op) => {
  if (!windows) throw Error('Proteus VX requires Windows.')
  if (op === 'archive') return shell.openExternal('https://archive.org/details/proteus-vx_202103')
  if (op === 'copy') {
    if (!vxBank || vxBank.preview) throw Error('Choose an installed EXB bank first.')
    clipboard.writeText(vxBank.path)
    return
  }
  if (op === 'choose') {
    const file = await show(['openFile'], 'Proteus X bank or ProteusVX.zip', ['exb', 'zip'])
    if (!file) return vxBank
    vxBank = ext(file) === 'zip' ? await previewComposer(file) : await readBank(file)
    return vxBank
  }
  if (op === 'default' || op === 'current') {
    if (op === 'default' || !vxBank) {
      const found = await findBank()
      if (found) vxBank = found
      return found
    }
    return vxBank
  }
  throw Error('Unknown Proteus action.')
})
const circuitFolders = createCircuitFolders(data)
handle('circuitFolders', () => circuitFolders.folders())
handle('scan', async (mode) => {
  if (!windows && !mac) throw Error('VST3 hosting requires macOS or Windows.')
  let extras = []
  if (mode === 'machine') {
    if (!windows) throw Error('Choose a VST3 folder to scan on Mac.')
    if (!confirm('Look for plug-ins on this computer?',
      'Search common VST2 and VST3 locations on local drives and your saved folders. Files stay on this computer. This search does not run plug-ins.',
      'Scan drives')) return plugins
    extras = await circuitFolders.folders()
  } else if (mode === 'circuit') {
    const result = await dialog.showOpenDialog(w, {
      title: windows ? 'Choose a plug-in folder or a drive for Circuit' : 'Choose local instrument folders',
      properties: ['openDirectory', 'multiSelections'],
    })
    if (result.canceled || !result.filePaths.length) return plugins
    extras = await circuitFolders.add(result.filePaths)
  } else if (mode === 'circuitForget') {
    extras = await circuitFolders.clear()
  } else if (mode === 'circuitRefresh') {
    extras = await circuitFolders.folders()
  } else if (mode === 'vx') {
    if (!windows) throw Error('Proteus VX requires Windows.')
    const path = await show(['openFile'], 'ProteusVX.dll', ['dll'])
    if (!path) return plugins
    if (!/^proteus[ _-]?vx\.dll$/i.test(basename(path)))
      throw Error('Choose the installed ProteusVX.dll instrument.')
    vxFile = path
  } else if (mode) {
    const path = await show(
      [mode === 'dir' ? 'openDirectory' : 'openFile'],
      'VST plug-ins',
      mode === 'dir' ? undefined : mac ? ['vst3'] : ['dll', 'vst3'],
    )
    if (!path) return plugins
    extras = [path]
  }
  if (!mode) extras.push(...await circuitFolders.folders())
  if (vxFile) extras.unshift(vxFile)
  plugins = await scanPlugins(extras, { machine: mode === 'machine' })
  granted.clear()
  if (mode === 'vx' && !plugins.some((p) => isVX(p) && p.path.toLowerCase() === vxFile.toLowerCase())) {
    vxFile = undefined
    throw Error('Could not read a local 32-bit Proteus VX VST2 instrument. Check the installation.')
  }
  if (vxFile)
    plugins.sort(
      (a, b) =>
        Number(b.path.toLowerCase() === vxFile.toLowerCase()) -
        Number(a.path.toLowerCase() === vxFile.toLowerCase()),
    )
  return plugins
})
function trustedPlugin(id) {
  const item = plugins.find((x) => x.id === id)
  if (!item) throw Error('Scan for this plug-in again.')
  if (
    !granted.has(id) &&
    !confirm(
      'Load ' + item.name + '?',
      'Open only plug-ins you trust. This native code runs with your account permissions in a separate process.\n\n' +
        item.path,
      'Load plug-in',
    )
  )
    return
  return item
}
handle('inspect', async (id) => {
  if (!windows && !mac) throw Error('VST3 hosting requires macOS or Windows.')
  const item = trustedPlugin(id)
  if (!item) return
  const result = await inspectPlugin(id)
  if (!plugins.includes(item)) throw Error('The plug-in selection changed. Load it again.')
  // A reviewed plug-in can be generic (null) or have a Circuit profile.
  granted.set(id, circuitModel(item, result))
  return result
})
handle('plugin', async (id, opts) => {
  if (!windows && !mac) throw Error('VST3 hosting requires macOS or Windows.')
  const circuit = granted.get(id)
  if (opts?.editor && windows) {
    const item = plugins.find((p) => p.id === id)
    if (!isVX(item) && !(item?.format === 'VST2' && circuit))
      throw Error('Choose a reviewed Circuit VST2 or Proteus VX instrument.')
    if (!trustedPlugin(id)) return null
  } else if (!granted.has(id)) throw Error('Load the plug-in first.')
  const bytes = await renderPlugin(id, opts)
  if (circuit) checkCircuitAudio(bytes)
  return bytes
})
handle('updates', (action = 'update') => {
  if (action === 'locate') {
    if (!app.isPackaged) throw Error('This copy is running from source.')
    if (windows) return shell.openExternal('ms-settings:appsfeatures')
    const target = mac ? resolve(app.getPath('exe'), '../../..') : process.env.APPIMAGE
    if (!target || !existsSync(target) || !(mac ? /\.app$/i : /\.AppImage$/i).test(target))
      throw Error('Use the file manager to find the installed copy.')
    return shell.showItemInFolder(target)
  }
  if (!['install', 'update', 'remove'].includes(action)) throw Error('Choose a setup step.')
  const os = { darwin: 'macos', win32: 'windows', linux: 'linux' }[process.platform]
  const query = new URLSearchParams({ edition: lite ? 'lite' : 'full', platform: os + '-' + process.arch, version: app.getVersion(), action })
  return shell.openExternal('https://cure8.media/downloads?' + query + '#setup')
})
const launchQueue = []
// Finder sends open-file before the first renderer exists and on subsequent opens.
if (!testing && process.platform === 'darwin') {
  app.on('open-file', (event, file) => {
    if (!formats.includes(ext(file))) return
    event.preventDefault()
    if (launchQueue.length < 16) launchQueue.push(file)
    send('launch')
  })
}
if (!testing && app.isPackaged)
  app.on('second-instance', (_event, argv, cwd) => {
    if (w && !w.isDestroyed()) {
      if (w.isMinimized()) w.restore()
      w.focus()
    }
    for (const arg of argv.slice(1)) {
      if (!arg.startsWith('-') && formats.includes(ext(arg)) && launchQueue.length < 16)
        launchQueue.push(resolve(cwd, arg))
    }
    if (launchQueue.length) send('launch')
  })
handle('queuedProject', async () => (launchQueue.length ? openProject(launchQueue.shift()) : null))
handle('ready', async () => {
  if (sampleTest) return 'sampleTest'
  if (testing && process.argv.includes('--desktop-test')) return 'desktop-test'
  if (testing) return !app.isPackaged && process.argv.includes('--bench') ? 'bench' : 'test'
  const f = process.argv
    .slice(app.isPackaged ? 1 : 2)
    .find((x) => formats.includes(ext(x)) && !x.startsWith('-'))
  if (f) return openProject(resolve(f))
})
let testHarness
handle('report', async (result) => {
  if (!testing) return
  if (result.sketchOnly) return !app.isPackaged && process.argv.includes('--voice-sketch-test')
  if (result.sketchProject) {
    const copy = pack(result.sketchProject, documents.media)
    const reopened = unpack(copy)
    await writeFile(join(process.cwd(), 'smoke-sketch.cure8'), copy)
    return { tracks: reopened.project.tracks.length, assets: reopened.media.size }
  }
  if (result.layoutOnly) return !app.isPackaged && process.argv.includes('--layout-test')
  if (result.proteusOnly) return !app.isPackaged && process.argv.includes('--proteus-test')
  if (result.proteusLibrary) {
    // This test can only read preset metadata. No trust grant or DLL execution.
    const zip = process.env.CURE8_PROTEUS_ZIP
    return zip ? await previewComposer(zip) : null
  }
  if (result.takeOnly) return !app.isPackaged && process.argv.includes('--take-test')
  if (result.extensionsOnly) return !app.isPackaged && process.argv.includes('--extensions-test')
  if (result.cueOnly) return !app.isPackaged && process.argv.includes('--cue-test')
  if (result.aidOnly) return !app.isPackaged && process.argv.includes('--aid-test')
  if (result.visualOnly) return !app.isPackaged && process.argv.includes('--visual-test')
  if (result.verifyVisual)
    return (
      (await stat(join(process.cwd(), 'smoke-visual.webm'))).size > 10000 &&
      (await stat(join(process.cwd(), 'smoke-visual.png'))).size > 10000
    )
  if (sampleTest && result.sampleTest) {
    const { probe } = await import('../tests/live-chrome.js')
    return probe(result, documents, browser)
  }
  if (result.webTest) {
    const { checkBrowser } = await import('./web/check.js')
    return checkBrowser(browser, result.webTest, !app.isPackaged && process.env.CURE8_LIVE_WEB === '1')
  }
  if (result.pipelineJob && !app.isPackaged) return process.env.CURE8_TEST_JOB
  if (result.bridgeTest) {
    const { port, token, enabled } = bridge.info()
    if (!enabled) throw Error('Expected an active test bridge.')
    const method = result.bridgeTest
    if (!['state', 'execute', 'tools', 'mcp'].includes(method)) throw Error('Unexpected test route.')
    const r = await fetch('http://127.0.0.1:' + port + (method === 'mcp' ? '/mcp' : '/v1/' + method), {
      method: result.body ? 'POST' : 'GET',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': '2025-11-25',
      },
      body: result.body ? JSON.stringify(result.body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(7000),
    })
    return { status: r.status, json: await r.json() }
  }
  if (result.mock) {
    if (result.mock === 'end') {
      testHarness?.close()
      return
    }
    const { createServer } = await import('node:http')
    const token = randomUUID()
    testHarness = createServer(async (req, res) => {
      if (req.headers.authorization !== 'Bearer ' + token || req.url !== '/v1/assist')
        return res.writeHead(401).end()
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks))
      if (
        !body.tools?.setTrack ||
        !body.tools?.visuals ||
        !body.context.theoryAids?.scaleNotes?.length ||
        !body.context.visuals?.scene ||
        !body.context.project.bpm
      )
        return res.writeHead(422).end()
      res.setHeader('content-type', 'application/json')
      res.end(
        JSON.stringify(
          body.mode === 'ask'
            ? { answer: 'Test reply' }
            : body.prompt === 'Open the orbit visualizer'
              ? { action: 'visuals', scene: 'orbit', layout: 'both' }
              : {
                  commands: [
                    { action: 'setTrack', track: 1, pan: 0.35 },
                    { action: 'view', tab: 'Mix' },
                  ],
                },
        ),
      )
    })
    await new Promise((ok) => testHarness.listen(0, '127.0.0.1', ok))
    return { port: testHarness.address().port, token }
  }
  if (result.localSetup && lite && process.env.CURE8_TEST_ENGINE_ARCHIVE && process.env.CURE8_TEST_GGUF) {
    const { stageEngine } = await import('./runtime.js')
    await stageEngine(process.env.CURE8_TEST_ENGINE_ARCHIVE, data, new AbortController().signal, () => {})
    if (!engineReady()) throw Error('Engine setup failed.')
    const chosen = { mode: 'file', path: process.env.CURE8_TEST_GGUF }
    try {
      const reply = await askAI(engineDir, chosen, {
        prompt: 'Add four bars of drums',
        edit: true,
        context: {},
        tools: { drums: 'Generate drums.' },
      })
      return reply.action === 'drums' || reply.commands?.[0]?.action === 'drums'
    } finally {
      stopAI()
      await new Promise((ok) => setTimeout(ok, 500))
      await removeEngine(data)
    }
  }
  if (result.importFixture) {
    const source = {
      logic: process.env.CURE8_TEST_LOGIC,
      fl: process.env.CURE8_TEST_FLP,
      live: process.env.CURE8_TEST_SET,
    }[result.importFixture]
    if (!source) return
    const fixture = await openProject(source)
    if (!fixture?.imported || !fixture.id || documents.get(fixture.id).path)
      throw Error('Imported source has a save path')
    return fixture
  }
  if (result.convertFixture) {
    const { id, project } = result.convertFixture
    if (documents.get(id).path) throw Error('Expected imported document')
    await mkdir(data, { recursive: true })
    const dest = join(data, randomUUID() + '.cure8')
    await documents.save(id, dest, project)
    const restored = unpack(await readLimited(dest))
    return {
      tracks: restored.project.tracks.length,
      clips: restored.project.tracks.flatMap((t) => t.clips).length,
      assets: restored.media.size,
    }
  }
  if (result.startTakeExport) {
    takeExports = {}
    return true
  }
  if (result.verifyTakeExport) {
    const { project, raw } = result.verifyTakeExport
    const originals = documents.media
    const exported = takeExports
    takeExports = null
    const original = originals.get(raw)
    if (!original || !exported?.wav?.equals(original) || exported.mid?.toString('ascii', 0, 4) !== 'MThd')
      throw Error('Take export mismatch')
    const native = pack(project, originals)
    const reopened = unpack(native)
    const played = result.verifyTakeExport.played === true
    const paired = result.verifyTakeExport.paired === true
    if (reopened.media.size !== (played || paired ? 1 : 2) || !reopened.media.get(raw)?.equals(original))
      throw Error('Take did not round trip')
    const base = paired ? 'smoke-paired' : played ? 'smoke-voice' : 'smoke-take'
    const filename = join(process.cwd(), base + '.mid')
    await writeFile(filename, exported.mid)
    await writeFile(join(process.cwd(), base + '.wav'), original)
    await writeFile(join(process.cwd(), base + '.cure8'), native)
    const midi = await parse(filename)
    return {
      notes: midi.tracks.flatMap((t) => t.clips.flatMap((c) => c.notes)).map((n) => n.pitch),
      versions: reopened.project.tracks.map((t) => t.clips[0].takeRole),
    }
  }
  if (result.midiCheck) {
    const filename = join(data, 'self-test.mid')
    await mkdir(data, { recursive: true })
    await writeFile(filename, (await import('./imports/index.js')).exportMidi(result.midiCheck))
    const round = await parse(filename)
    if (process.env.CURE8_TEST_SET) {
      const result = await parse(process.env.CURE8_TEST_SET)
      console.log('Import via worker', result.tracks.length, result.tracks.flatMap((t) => t.clips).length)
    }
    return round.tracks.flatMap((t) => t.clips.flatMap((c) => c.notes)).length
  }
  console.log('CURE8 TEST', JSON.stringify(result))
  if (result.capture) {
    const webCapture = result.capture.startsWith('web')
    if (
      webCapture ||
      result.capture.startsWith('theme') ||
      result.capture.startsWith('extension') ||
      result.capture.startsWith('clip') ||
      result.capture.startsWith('layout') ||
      result.capture.startsWith('proteus') ||
      result.capture.startsWith('take') ||
      result.capture.startsWith('cue') ||
      result.capture.startsWith('visual') ||
      result.capture.startsWith('aid') ||
      ['find', 'theory', 'audioToMidi', 'mic', 'freeze', 'logicImport'].includes(result.capture)
    ) {
      w.webContents.invalidate()
      await new Promise((done) => setTimeout(done, 960))
    }
    await new Promise((done) => setTimeout(done, 200))
    await writeFile(
      join(process.cwd(), 'smoke-' + result.capture.replace(/[^a-z]/gi, '') + '.png'),
      webCapture
        ? await (await import('./web/check.js')).capturePanel(w, browser)
        : (await w.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG(),
    )
  }
  if (result.finished) {
    browser?.dispose()
    stopAgents()
    stopAI()
    app.exit(result.error ? 1 : 0)
  }
})
app.on('before-quit', () => {
  browser?.dispose()
  stopAgents()
  void retire()
  stopAI()
  downloader?.abort()
})
app.on('window-all-closed', () => app.quit())
app.whenReady().then(async () => {
  // AppImage's standard launcher can append --no-sandbox automatically on
  // machines where user namespaces are blocked. Never open content that way.
  if (
    process.platform === 'linux' &&
    (app.commandLine.hasSwitch('no-sandbox') ||
      app.commandLine.hasSwitch('disable-seccomp-filter-sandbox') ||
      app.commandLine.hasSwitch('disable-namespace-sandbox') ||
      process.env.ELECTRON_DISABLE_SANDBOX === '1')
  ) {
    const reason =
      'CURE8 requires the Linux browser sandbox. Remove sandbox-disabling launch options. If the AppImage added one automatically, use a desktop with working user namespaces or ask your administrator about an app-specific policy.'
    if (testing) console.error(reason)
    else dialog.showErrorBox('CURE8 could not start safely', reason)
    app.exit(78)
    return
  }
  await documents.rotate()
  if (!testing)
    try {
      const s = JSON.parse(await readFile(prefs, 'utf8'))
      if (['server', 'harness'].includes(s.mode)) settings = validateConnection({ ...s, token: '' })
      else if (s.mode === 'off')
        settings = { mode: 'off', lastMode: s.lastMode, port: s.port, path: s.path, model: s.model }
      else if (['file', 'bundled'].includes(s.mode)) settings = s
      else settings = { mode: 'off' }
    } catch {}
  if (settings.mode === 'bundled' && !smallEnabled()) settings = { mode: 'off' }
  const local = (wc) => wc === w?.webContents && wc.getURL().startsWith(pathToFileURL(page).href)
  session.defaultSession.setPermissionCheckHandler(
    (wc, p) => local(wc) && ['media', 'midi', 'midiSysex', 'speaker-selection', 'audioCapture'].includes(p),
  )
  session.defaultSession.setPermissionRequestHandler((wc, p, cb, detail) => {
    if (testing) console.log('permission', p, local(wc))
    cb(
      local(wc) &&
        ['media', 'midi', 'midiSysex', 'speaker-selection'].includes(p) &&
        !detail.mediaTypes?.includes('video'),
    )
  })
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: 'appMenu' },
        {
          label: 'Edit',
          submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }],
        },
        { role: 'windowMenu' },
      ]),
    )
  } else Menu.setApplicationMenu(null)
  w = new BrowserWindow({
    width: 1536,
    height: 958,
    minWidth: 970,
    minHeight: 650,
    frame: false,
    show: false,
    backgroundColor: '#101110',
    icon: join(root, 'assets/icon.png'),
    webPreferences: {
      preload: join(src, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  })
  browser = createBrowserHost({
    window: w,
    send,
    documents,
    parse,
    audioExt,
    downloadRoot: join(testing ? data : app.getPath('downloads'), 'cure8daw'),
    extension: app.isPackaged ? join(process.resourcesPath, 'browser-extension') : join(root, 'extension'),
    fixture: sampleTest
      ? {
          install() {},
          testPair: process.argv.includes('--test-handoff')
            ? async (opts) => (await import('../tests/live-handoff.js')).handoff(opts)
            : null,
        }
      : testing
        ? await import('./web/check.js')
        : null,
  })
  w.on('closed', () => browser?.dispose())
  w.webContents.on('render-process-gone', () => browser?.dispose())
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  if (testing) {
    w.setContentSize(1512, 945)
    w.webContents.on('console-message', (d) => console.log(d.message, d.lineNumber))
    setTimeout(
      () => {
        console.error('Smoke test timeout')
        app.exit(2)
      },
      sampleTest ? 240000 : 300000,
    ).unref()
  } else {
    w.once('ready-to-show', () => {
      w.maximize()
      w.show()
    })
  }
  w.on('close', (e) => {
    if (!testing && (locked || copyingLibrary || !allowClose())) {
      e.preventDefault()
      if (locked || copyingLibrary) send('command', 'busy')
    }
  })
  await w.loadFile(page)
})
