import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { access, cp, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const binary = process.env.CURE8_TEST_FIREFOX
const extensionRoot = resolve(
  fileURLToPath(new URL('../../build-cache/atelier-web/firefox/', import.meta.url)),
)

// BiDi cannot inspect an extension's privileged page directly. An isolated
// copy runs a scripted performance via the normal UI and reports its result
// through that page's URL fragment. The output is verified from disk.
async function probe() {
  const $ = (selector) => document.querySelector(selector)
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const errors = []
  window.addEventListener('securitypolicyviolation', (e) => errors.push(e.violatedDirective))
  window.addEventListener('error', (e) => errors.push(e.message))
  window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)))
  const until = async (condition, label) => {
    for (let i = 0; i < 100; i++) {
      if (errors.length) throw Error(errors.join(', '))
      if (condition()) return
      await sleep(70)
    }
    throw Error(label + ' / ' + $('#status')?.textContent)
  }
  try {
    await until(() => $('#grid button[data-tick]'), 'Pattern did not load')
    $('#clear').click()
    await until(() => !$('#grid button[aria-pressed=true]'), 'Pattern did not clear')
    for (const tick of [2, 7, 11]) $('#grid button[data-tick="' + tick + '"]').click()
    await until(
      () => document.querySelectorAll('#grid button[aria-pressed=true]').length === 3,
      'Pattern edit failed',
    )
    $('#play').click()
    await until(() => $('#play').textContent.includes('Stop'), 'Audio worklet did not start')
    await until(() => $('#grid .now[data-tick]'), 'Playhead missing')
    const first = $('#grid .now[data-tick]').dataset.tick
    await until(() => {
      const now = $('#grid .now[data-tick]')
      return now && now.dataset.tick !== first
    }, 'Worklet playhead did not advance')
    $('#play').click()
    await until(() => !$('#play').textContent.includes('Stop') && !$('#grid .now'), 'Playhead did not stop')
    $('#export').click()
    await until(() => $('#saveDialog').open, 'Export dialog did not open')
    $('[data-save=wav]').click()
    await until(() => $('#status').textContent.includes('.wav'), 'WAV hand-off failed')
    await sleep(500)
    if (errors.length) throw Error(errors.join(', '))
    location.hash = 'pass'
  } catch (e) {
    location.hash = 'fail=' + encodeURIComponent(e.message)
  }
}

async function prepare(profile) {
  const addon = join(profile, 'addon')
  await cp(extensionRoot, addon, {
    recursive: true,
    filter: async (src) => {
      assert.equal(await realpath(src), src, 'Test the built directory without symlinks')
      return true
    },
  })
  const launcher = join(addon, 'browser-studio', 'launch.js')
  const page = join(addon, 'src', 'index.html')
  const html = await readFile(page, 'utf8')
  assert(html.includes('</body>'))
  await writeFile(
    launcher,
    '\nbrowser.runtime.onInstalled.addListener(async () => { await openStudio(); setTimeout(openStudio, 600) })\n',
    { flag: 'a' },
  )
  await writeFile(join(addon, 'browser-studio/probe.js'), '(' + probe.toString() + ')()\n')
  await writeFile(
    page,
    html.replace('</body>', '<script type="module" src="../browser-studio/probe.js"></script></body>'),
  )
  const prefs = {
    'browser.shell.checkDefaultBrowser': false,
    'browser.startup.page': 0,
    'browser.aboutwelcome.enabled': false,
    'browser.startup.firstrunSkipsHomepage': true,
    'browser.download.dir': profile,
    'browser.download.folderList': 2,
    'browser.download.useDownloadDir': true,
    'media.volume_scale': '0.0',
    'media.autoplay.default': 0,
    'media.navigator.streams.fake': true,
    'dom.webmidi.enabled': false,
    'browser.tabs.warnOnClose': false,
    'network.captive-portal-service.enabled': false,
    'network.connectivity-service.enabled': false,
    'network.proxy.type': 1,
    'network.proxy.http': '127.0.0.1',
    'network.proxy.http_port': 1,
    'network.proxy.ssl': '127.0.0.1',
    'network.proxy.ssl_port': 1,
    'network.dns.disablePrefetch': true,
    'toolkit.telemetry.enabled': false,
    'datareporting.healthreport.uploadEnabled': false,
  }
  await writeFile(
    join(profile, 'user.js'),
    Object.entries(prefs)
      .map(([k, v]) => 'user_pref(' + JSON.stringify(k) + ', ' + JSON.stringify(v) + ');')
      .join('\n'),
  )
  return addon
}

async function connect(child) {
  let output = ''
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (chunk) => {
      output += chunk
    })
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
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const token = ++id
      pending.set(token, { resolve, reject })
      ws.send(JSON.stringify({ id: token, method, params }))
      setTimeout(() => {
        if (pending.delete(token)) reject(Error('Timeout in Firefox ' + method))
      }, 12000).unref()
    })
  return { send, close: () => ws.close() }
}

test(
  'Firefox starts Atelier in an isolated profile, advances the worklet and exports a synthesized pattern',
  {
    skip: !binary && 'Set CURE8_TEST_FIREFOX to a Firefox executable',
  },
  async () => {
    await access(binary)
    const temp = await realpath(tmpdir())
    const profile = await mkdtemp(join(temp, 'cure8-atelier-firefox-'))
    let child, connection
    try {
      const addon = await prepare(profile)
      child = spawn(
        binary,
        ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port', '0', 'about:blank'],
        { windowsHide: true },
      )
      await once(child, 'spawn')
      connection = await connect(child)
      const { send } = connection
      await send('session.new', { capabilities: { alwaysMatch: {} } })
      const { extension } = await send('webExtension.install', {
        extensionData: { type: 'path', path: addon },
      })
      assert.equal(
        extension,
        JSON.parse(await readFile(join(addon, 'manifest.json'), 'utf8')).browser_specific_settings.gecko.id,
      )
      let result = ''
      for (let i = 0; i < 100; i++) {
        const { contexts } = await send('browsingContext.getTree')
        const tabs = contexts.filter(
          (c) => c.url.startsWith('moz-extension://') && c.url.includes('/src/index.html'),
        )
        assert(tabs.length <= 1, 'Repeated launch opened multiple editors')
        result = decodeURIComponent(tabs[0]?.url.split('#')[1] || '')
        if (
          result.startsWith('fail=') ||
          (result && (await readdir(profile)).some((f) => f.endsWith('.wav')))
        )
          break
        await wait(250)
      }
      assert.equal(result, 'pass')
      const wav = (await readdir(profile)).find((name) => name.endsWith('.wav'))
      assert(wav, 'Missing WAV download')
      const bytes = await readFile(join(profile, wav))
      assert.equal(bytes.subarray(0, 4).toString(), 'RIFF')
      assert.equal(bytes.subarray(8, 16).toString(), 'WAVEfmt ')
      assert.equal(bytes.readUInt16LE(20), 1)
      assert.equal(bytes.readUInt16LE(22), 2)
      assert.equal(bytes.readUInt32LE(24), 44100)
      assert.equal(bytes.readUInt16LE(34), 16)
      assert.equal(bytes.subarray(36, 40).toString(), 'data')
      assert.equal(bytes.readUInt32LE(40), bytes.length - 44)
      assert.equal(bytes.readUInt32LE(4), bytes.length - 8)
      const tick = (44100 * 60) / 112 / 4
      assert((bytes.length - 44) / 4 >= Math.floor(16 * tick), 'WAV shorter than one bar')
      let peak = 0,
        onset = -1
      for (let offset = 44; offset < bytes.length; offset += 2) {
        const sample = Math.abs(bytes.readInt16LE(offset))
        if (sample && onset === -1) onset = Math.floor((offset - 44) / 4)
        peak = Math.max(sample, peak)
      }
      assert(peak > 100 && peak < 32767, 'WAV was silent or clipped')
      assert(
        onset >= Math.floor(2 * tick) - 1 && onset < 3 * tick,
        'WAV first note started at unexpected frame ' + onset,
      )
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
  },
)
