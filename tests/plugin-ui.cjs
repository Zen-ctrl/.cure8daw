// Test-only Electron entry point. No production IPC, configured drives, model,
// sockets or installers. The scan results are fixed, including a filename hint
// to exercise Circuit with our own Atelier VST2. No vendor binary is involved.
if (process.type === 'renderer') {
  const { contextBridge, ipcRenderer } = require('electron')
  contextBridge.executeInMainWorld({
    func: () => {
      Object.defineProperty(navigator, 'requestMIDIAccess', { value: undefined })
      Object.defineProperty(navigator, 'mediaDevices', { value: undefined })
      window.AudioContext = class extends window.AudioContext {
        constructor(opts) {
          super({ ...opts, sinkId: { type: 'none' } })
        }
      }
    },
  })
  const api = { on() {} }
  for (const key of ['config', 'scan', 'inspect', 'plugin', 'stash', 'autosave', 'report'])
    api[key] = (...args) => ipcRenderer.invoke(key, ...args)
  for (const key of ['extensions', 'circuitFolders']) api[key] = async () => []
  for (const key of ['guard', 'ready', 'themes', 'queuedProject', 'changed', 'web', 'agents'])
    api[key] = async () => null
  contextBridge.exposeInMainWorld('studio', api)
} else {
  const { app, BrowserWindow, ipcMain } = require('electron')
  const { join, basename } = require('node:path')
  const { readFileSync } = require('node:fs')
  const { createHash } = require('node:crypto')
  const assert = require('node:assert/strict')
  const root = join(__dirname, '..')
  const [profile, edition] = process.argv.slice(-2)
  assert.match(basename(profile), /^cure8-plugin-ui-\w+$/)
  assert.ok(['Full', 'Lite'].includes(edition))
  app.setPath('userData', profile)
  app.setPath('sessionData', profile)
  app.disableHardwareAcceleration()
  const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
  const verify = (path, digest) => {
    assert.equal(hash(readFileSync(path)), digest, 'Unexpected test fixture. No plug-ins may run.')
    return path
  }
  const run = async () => {
    const bin = join(root, 'build-cache/atelier-native/windows-x64')
    verify(
      join(root, 'src/plugins/bin/cure8host.exe'),
      '800aec782d77d90c45dbf7837bf86e46480fdb2dd84412f77de8cd444bb30bb4',
    )
    const a = verify(
      join(bin, 'VST3/CURE8 Atelier.vst3/Contents/x86_64-win/CURE8 Atelier.vst3'),
      '162907f172e33371d8331857e93da922c7bd7a2b7662ca77cee38f8623031f03',
    )
    const b = verify(
      join(bin, 'VST2/CURE8 Atelier.dll'),
      '8b43a080884eadd7f899092d916b631a7686acff9601f717e19d8eebdc2f38c6',
    )
    const { inspectPlugin, registerPlugin, renderPlugin } = await import('../src/plugins/index.js')
    const { demo } = await import('../src/music.js')
    const { pluginNotes } = await import('../src/plugins/vx.js')
    const song = demo()
    assert.equal(song.tracks.length, 8)
    const generic = await registerPlugin(a)
    const panel = await registerPlugin(b)
    const fx = { id: 'effect', format: 'VST3', name: 'Identity', path: 'in-memory' }
    const results = [generic, { ...panel, name: 'JUNO-106' }, fx]
    const opened = new Set(),
      rendered = [],
      scans = [],
      errors = []
    let saved
    ipcMain.handle('config', () => ({
      windows: true,
      mac: false,
      system: 'win32',
      mode: 'off',
      bridge: { enabled: false },
      lite: edition === 'Lite',
    }))
    ipcMain.handle('scan', (e, mode) => {
      scans.push(mode)
      return results
    })
    ipcMain.handle('report', (e, info) => {
      if (info.error) errors.push(info.error)
    })
    ipcMain.handle('inspect', async (e, id) => {
      assert.ok(results.some((x) => x.id === id))
      opened.add(id)
      if (id === fx.id) return { name: fx.name, instrument: false, parameters: [], presets: [] }
      return inspectPlugin(id)
    })
    ipcMain.handle('plugin', async (e, id, opts) => {
      assert.ok(opened.has(id) && !opts.editor)
      let bytes
      if (id === fx.id) {
        assert.ok(opts.wav && !opts.notes)
        bytes = Buffer.from(opts.wav)
      } else {
        const [ti, ci] = id === generic.id ? [0, 1] : [3, 0]
        const selected = song.tracks[ti].clips[ci]
        const expected = pluginNotes({ clips: [{ ...selected, start: 0 }] })
        assert.deepEqual(opts.notes, expected)
        assert.equal(opts.duration, (selected.duration * 60) / song.bpm + 2.5)
        bytes = await renderPlugin(id, opts)
      }
      assert.ok(
        bytes.subarray(44).some((s) => s !== 0),
        'Silent print',
      )
      rendered.push(hash(bytes))
      return bytes
    })
    ipcMain.handle('stash', (e, bytes) => {
      assert.equal(hash(bytes), rendered.at(-1))
      return 'rendered-' + rendered.length
    })
    ipcMain.handle('autosave', (e, project) => {
      saved = project
    })
    const win = new BrowserWindow({
      show: false,
      frame: false,
      skipTaskbar: true,
      width: edition === 'Full' ? 1536 : 970,
      height: edition === 'Full' ? 958 : 650,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        preload: __filename,
        backgroundThrottling: false,
        partition: 'plugin-test',
      },
    })
    const wc = win.webContents
    wc.setAudioMuted(true)
    wc.session.setPermissionCheckHandler(() => false)
    wc.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    wc.session.webRequest.onBeforeRequest((details, done) => done({ cancel: /^https?:/.test(details.url) }))
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('preload-error', (_, __, err) => errors.push(String(err)))
    wc.on('console-message', (details) => {
      if (details.level === 'error') errors.push(details.message)
    })
    await win.loadFile(join(root, 'src/index.html'))
    assert.deepEqual(errors, [])
    try {
      await wc.executeJavaScript('(' + exercise.toString() + ')()')
    } catch (error) {
      throw Error(String(error) + ' ' + errors.join(' / '))
    }
    for (let n = 0; n < 90 && saved?.tracks.length !== 12; ++n)
      await new Promise((resolve) => setTimeout(resolve, 60))
    assert.equal(win.isVisible(), false)
    assert.ok(wc.isAudioMuted())
    assert.deepEqual(errors, [])
    assert.deepEqual(scans, ['machine'])
    assert.equal(rendered.length, 4)
    assert.notEqual(rendered[0], rendered[1])
    assert.equal(saved?.tracks.length, 12, 'autosaved arrangement')
    assert.deepEqual(
      saved.tracks.slice(8).map((t) => t.clips[0].start),
      [16, 16, 16, 0],
    )
    assert.deepEqual(
      saved.tracks.slice(8).map((t) => t.clips[0].audioId),
      ['rendered-1', 'rendered-2', 'rendered-3', 'rendered-4'],
    )
    assert.deepEqual(
      saved.tracks.filter((t) => t.mute).map((t) => t.clips[0].audioId),
      ['rendered-2'],
    )
    console.log('CURE8 UI ' + JSON.stringify({ edition, audio: rendered.map((h) => h.slice(0, 12)) }))
    win.destroy()
  }
  app
    .whenReady()
    .then(run)
    .then(
      () => app.exit(0),
      (error) => {
        console.error(error.stack)
        app.exit(1)
      },
    )
}

async function exercise() {
  const q = (s) => document.querySelector(s)
  const check = (pass, message) => {
    if (!pass) throw Error(message)
  }
  async function until(fn, what) {
    for (let n = 0; n < 480; ++n) {
      if (fn()) return
      const error = q('#dialog[open] .error')?.textContent
      if (error) throw Error(error)
      await new Promise((resolve) => setTimeout(resolve, 30))
    }
    throw Error(
      'Timeout ' + what + ' / ' + q('#dialog')?.innerText.slice(0, 280) + ' / ' + q('#toast')?.textContent,
    )
  }
  async function click(sel) {
    await until(() => {
      const el = q(sel)
      return el && !el.disabled && !el.closest('[inert]') && el.getClientRects().length
    }, sel)
    q(sel).click()
  }
  function pick(id, value) {
    const el = q(id)
    check(el && !el.disabled && el.getClientRects().length, 'Disabled ' + id)
    el.value = String(value)
    check(el.value === String(value), 'Missing source ' + id + ' / ' + value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  async function open() {
    await click('#arrange .lane.selected [data-do="trackmenu"]')
    await click('#menu [data-do="plugins"]')
  }
  async function print(ti, ci, output) {
    await until(() => q('#dialog #ctTrack'), 'Source chooser')
    const dlg = q('#dialog')
    check(dlg.scrollWidth <= dlg.clientWidth + 1, 'Horizontal overflow in source controls')
    pick('#ctTrack', ti)
    check(q('#ctClip').value === '', 'Previous clip leaked into another source')
    if (ci != null) pick('#ctClip', ci)
    const lane = q('#arrange .lane.selected')
    check(+lane.dataset.track === ti, 'Track did not switch')
    const block = lane.querySelector('.block.chosen')
    if (ci != null) check(block && +block.dataset.c === ci, 'Clip did not switch')
    const offset = block?.style.left || '0px'
    await click('#dialog [data-do="freeze"]')
    await until(
      () => !q('#dialog').open && +q('#arrange .lane.selected')?.dataset.track === output,
      'Render ' + output,
    )
    check(q('#arrange .lane.selected .block').style.left === offset, 'Incorrect timeline placement')
  }
  await open()
  await click('#dialog [data-do="scan:machine"]')
  await click('#dialog [data-do="inspect:0"]')
  await print(0, 1, 8)
  await open()
  await click('#dialog [data-do="circuit"]')
  await click('#circuitShelf [data-circuit-open]')
  await until(() => q('#circuit #ctTrack'), 'Circuit open')
  check(q('#dialog').scrollWidth <= q('#dialog').clientWidth + 1, 'Horizontal overflow in Circuit')
  check(
    q('#ctTrack').value === '' && q('#dialog [data-do="freeze"]').disabled,
    'Auto-selected the wrong MIDI source',
  )
  await click('#circuit [data-circuit="view"]')
  await print(3, 0, 9)
  await open()
  await click('#dialog [data-do="inspect:2"]')
  await print(8, 0, 10)
  await open()
  await click('#dialog [data-do="inspect:2"]')
  await print(9, null, 11)
}
