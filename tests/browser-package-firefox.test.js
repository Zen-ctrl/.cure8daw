import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { access, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { gunzipSync } from 'node:zlib'
import { editor, manifest } from '../browser-studio/build.mjs'

const binary = process.env.CURE8_TEST_FIREFOX

// Firefox BiDi treats moz-extension pages as privileged. Exercise the launcher
// and editor from the test copy itself and report the result in the URL hash.
// The test needs neither privileged browser access nor a local HTTP server.
async function probe() {
  const check = (value, message) => { if (!value) throw Error(message) }
  const click = (action) => document.querySelector('[data-do="' + action + '"]').click()
  const until = async (condition, message) => {
    for (let i = 0; i < 100; i++) {
      if (condition()) return
      await new Promise(resolve => setTimeout(resolve, 80))
    }
    throw Error(message)
  }
  const errors = []
  window.addEventListener('securitypolicyviolation', event => errors.push(event.violatedDirective))
  window.addEventListener('error', event => errors.push(event.message))
  window.addEventListener('unhandledrejection', event => errors.push(String(event.reason)))
  try {
    await until(() => document.querySelector('#arrange .block'), 'Arrangement did not open')
    click('play')
    await until(() => document.querySelector('#bar [data-do=play].live'), 'Transport did not start')
    click('stop')
    await until(() => !document.querySelector('#bar [data-do=play].live'), 'Transport did not stop')
    click('tabTheory')
    await until(() => document.querySelector('#editor')?.innerText.includes('Circle of fifths'), 'Theory did not load')
    click('tabScore')
    await until(() => document.querySelector('#editor')?.innerText.includes('Group rests') &&
      document.querySelector('#editor svg'), 'Score did not load')
    click('mic')
    await until(() => document.querySelector('#micPart'), 'Microphone setup did not open')
    document.querySelector('#dialog').close()
    const ctx = new AudioContext()
    try {
      await ctx.audioWorklet.addModule('../src/mic-worklet.js')
    } finally {
      await ctx.close()
    }
    const { analyzeTake } = await import('../src/take-analysis.js')
    const input = new AudioBuffer({ length: 44100, sampleRate: 44100, numberOfChannels: 1 })
    const pcm = input.getChannelData(0)
    for (let i = 0; i < pcm.length; i++) pcm[i] = 0.3 * Math.sin(2 * Math.PI * 220 * i / 44100)
    const take = await analyzeTake(input, 120)
    check(take.notes[0]?.pitch === 57, 'Worker did not recognize A3')
    // A restored IndexedDB Blob can go stale after clearing recovery. Check
    // the actual Firefox download, not just the request to start saving.
    const { project, track, clip } = await import('../src/music.js')
    const { wav } = await import('../src/sound.js')
    const api = window.studio
    const { id } = await api.project('new')
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File(['Native fixture'], 'Studio.vst3'))
    dataTransfer.items.add(new File([wav(input)], 'Melody.wav'))
    window.dispatchEvent(new DragEvent('drop', { dataTransfer, cancelable: true }))
    await until(() => document.querySelectorAll('#libRows .libRow').length === 2, 'Library drop did not open')
    check(document.querySelector('#libRows [data-type=plugin] [data-item]')?.disabled, 'Native plug-in must stay disabled')
    const rows = (await api.library('list')).items
    const entry = rows.find(item => item.kind === 'audio')
    check((await api.library('open', entry.id, id)).audio.bytes.length === 44 + 44100 * 4, 'Library audio missing')
    document.querySelector('#libOrganize').click()
    document.querySelector('[data-lib=copy]').click()
    await until(() => document.querySelector('#libStatus').textContent.includes('Packed 1'), 'No ZIP generated')
    document.querySelector('[data-lib=clear]').click()
    await until(() => !document.querySelector('#libRows .libRow'), 'Library did not clear')
    document.querySelector('#dialog').close()
    const p = project('Recovery')
    const audioId = await api.stash(wav(input), id)
    p.tracks = [track('Tone', 'audio', 0, [{ ...clip('A3', 0, 2), audioId }])]
    await api.autosave(p, id)
    const restored = await api.recover()
    const bytes = await api.load(restored.project.tracks[0].clips[0].audioId)
    check(bytes.length === 44 + 44100 * 4, 'Recovered WAV missing')
    await api.clearRecovery()
    await api.save(restored.project, false, restored.id)
    await new Promise(resolve => setTimeout(resolve, 1000))
    check(!errors.length, errors.join(', '))
    location.hash = 'pass'
  } catch (error) {
    location.hash = 'fail=' + encodeURIComponent(error.message)
  }
}

async function prepare(profile) {
  const addon = join(profile, 'addon')
  const files = await editor()
  const pkg = manifest('firefox')
  files.set('manifest.json', JSON.stringify(pkg))
  files.set('browser-studio/launch.js', files.get('browser-studio/launch.js') + '\n' +
    'browser.runtime.onInstalled.addListener(async () => { await openStudio(); setTimeout(openStudio, 600) })\n')
  files.set('browser-studio/probe.js', '(' + probe.toString() + ')()\n')
  files.set('src/index.html', files.get('src/index.html').toString().replace('</body>',
    '<script type="module" src="../browser-studio/probe.js"></script></body>'))
  for (const [path, bytes] of files) {
    const file = join(addon, path)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, bytes)
  }
  const prefs = {
    'browser.shell.checkDefaultBrowser': false, 'browser.startup.page': 0,
    'browser.aboutwelcome.enabled': false, 'browser.startup.firstrunSkipsHomepage': true,
    'browser.download.dir': profile, 'browser.download.folderList': 2, 'browser.download.useDownloadDir': true,
    'media.volume_scale': '0.0', 'media.autoplay.default': 0, 'media.navigator.streams.fake': true,
    'dom.webmidi.enabled': false, 'browser.tabs.warnOnClose': false,
    'network.captive-portal-service.enabled': false, 'network.connectivity-service.enabled': false,
    'network.proxy.type': 1, 'network.proxy.http': '127.0.0.1', 'network.proxy.http_port': 1,
    'network.proxy.ssl': '127.0.0.1', 'network.proxy.ssl_port': 1, 'network.dns.disablePrefetch': true,
    'toolkit.telemetry.enabled': false, 'datareporting.healthreport.uploadEnabled': false,
  }
  await writeFile(join(profile, 'user.js'), Object.entries(prefs)
    .map(([k, v]) => 'user_pref(' + JSON.stringify(k) + ', ' + JSON.stringify(v) + ');').join('\n'))
  return addon
}

async function connect(child) {
  let output = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk })
  let port
  for (let i = 0; !port && i < 200 && child.exitCode == null; i++) {
    port = output.match(/WebDriver BiDi listening on ws:\/\/(?:localhost|127\.0\.0\.1):(\d+)/)?.[1]
    if (!port) await wait(100)
  }
  assert(port, 'Firefox did not start its local WebDriver BiDi endpoint')
  const ws = new WebSocket('ws://127.0.0.1:' + port + '/session')
  await once(ws, 'open', { signal: AbortSignal.timeout(8000) })
  let id = 0
  const pending = new Map()
  ws.onmessage = ({ data }) => {
    const result = JSON.parse(data)
    const call = pending.get(result.id)
    if (!call) return
    pending.delete(result.id)
    if (result.error) call.reject(Error(result.message))
    else call.resolve(result.result)
  }
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const token = ++id
    pending.set(token, { resolve, reject })
    ws.send(JSON.stringify({ id: token, method, params }))
    setTimeout(() => {
      if (pending.delete(token)) reject(Error('Timeout in Firefox ' + method))
    }, 12000).unref()
  })
  return { send, close: () => ws.close() }
}

test('Firefox loads the local DAW, score, worker and project download', {
  skip: !binary && 'Set CURE8_TEST_FIREFOX to a Firefox executable',
}, async () => {
  await access(binary)
  const temp = await realpath(tmpdir())
  const profile = await mkdtemp(join(temp, 'cure8-firefox-'))
  let child, connection
  try {
    const addon = await prepare(profile)
    child = spawn(binary, ['--headless', '--no-remote', '--profile', profile,
      '--remote-debugging-port', '0', 'about:blank'], { windowsHide: true })
    await once(child, 'spawn')
    connection = await connect(child)
    const { send } = connection
    await send('session.new', { capabilities: { alwaysMatch: {} } })
    const { extension } = await send('webExtension.install', { extensionData: { type: 'path', path: addon } })
    assert.equal(extension, manifest('firefox').browser_specific_settings.gecko.id)
    let result = ''
    for (let i = 0; i < 100; i++) {
      const { contexts } = await send('browsingContext.getTree')
      const tabs = contexts.filter(c => c.url.startsWith('moz-extension://') && c.url.includes('/src/index.html'))
      assert(tabs.length <= 1, 'Repeated launch opened multiple editors')
      result = decodeURIComponent(tabs[0]?.url.split('#')[1] || '')
      const downloads = await readdir(profile)
      if (result.startsWith('fail=') || (result && downloads.some(f => f.endsWith('.cure8')) && downloads.some(f => f.endsWith('.zip')))) break
      await wait(250)
    }
    assert.equal(result, 'pass')
    const archive = (await readdir(profile)).find(f => f.endsWith('.zip'))
    assert(archive, 'Missing Library ZIP')
    const grouped = await readFile(join(profile, archive))
    assert(grouped.includes(Buffer.from('Audio/Melody.wav')))
    assert(!grouped.includes(Buffer.from('Native fixture')))
    const project = (await readdir(profile)).find(f => f.endsWith('.cure8'))
    assert(project, 'Missing project download')
    const bytes = await readFile(join(profile, project))
    assert.equal(bytes.subarray(0, 8).toString(), 'CURE8DAW')
    const end = 12 + bytes.readUInt32LE(8)
    const header = JSON.parse(gunzipSync(bytes.subarray(12, end)))
    assert.equal(header.project.name, 'Recovery')
    assert.equal(bytes.subarray(end, end + 4).toString(), 'RIFF')
    assert.equal(bytes.length - end, 44 + 44100 * 4)
    await send('webExtension.uninstall', { extension })
    await send('browser.close').catch(() => {})
  } finally {
    connection?.close()
    if (child?.pid && child.exitCode == null) {
      const exit = once(child, 'exit')
      await Promise.race([exit, wait(1500)])
      if (child.exitCode == null) child.kill()
      await exit
    }
    assert.equal(await realpath(profile), profile)
    assert.equal(dirname(profile), temp)
    await rm(profile, { recursive: true, force: true, maxRetries: 5 })
  }
})
