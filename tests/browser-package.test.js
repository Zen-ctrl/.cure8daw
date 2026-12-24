import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { promisify } from 'node:util'
import yauzl from 'yauzl'
import { editor, manifest } from '../browser-studio/build.mjs'
import { zip } from '../browser-studio/pack.mjs'

const launch = await readFile(new URL('../browser-studio/launch.js', import.meta.url), 'utf8')

test('toolbar opens only the packaged editor, coalesces clicks and refocuses without tabs permission', async () => {
  for (const firefox of [false, true]) {
    const calls = []
    const url = (firefox ? 'moz' : 'chrome') + '-extension://studio/src/index.html'
    let action, existing, closed
    const api = {
      action: { onClicked: { addListener(fn) { action = fn } } },
      runtime: {
        getURL(path) {
          assert.equal(path, 'src/index.html')
          return url
        },
        ...(!firefox && {
          async getContexts(filter) {
            assert.equal(filter.contextTypes.join(), 'TAB')
            return [
              { documentUrl: url + '.other', tabId: 14, windowId: 1 },
              ...(existing ? [{ documentUrl: url, tabId: 3, windowId: 7 }] : []),
            ]
          },
        }),
      },
      extension: firefox && {
        getViews() {
          return existing ? [{ location: { href: url }, browser: { tabs: { getCurrent: async () => ({ id: 3, windowId: 7 }) } } }] : []
        },
      },
      tabs: {
        async create(tab) { calls.push(['create', tab.url, tab.active]) },
        async update(id, tab) {
          if (closed) throw Error('Closed')
          calls.push(['select', id, tab.active])
        },
      },
      windows: { async update(id, props) { calls.push(['focus', id, props.focused]) } },
    }
    runInNewContext(launch, firefox ? { browser: api } : { chrome: api })
    await Promise.all([action(), action()])
    existing = true
    await action()
    closed = true
    await action()
    assert.deepEqual(calls, [
      ['create', url, true],
      ['select', 3, true],
      ['focus', 7, true],
      ['create', url, true],
    ])
  }
})

test('Chromium and Firefox have separate MV3 launchers with no browsing permissions', () => {
  const chrome = manifest('chromium')
  const firefox = manifest('firefox')
  assert.deepEqual(chrome.background, { service_worker: 'browser-studio/launch.js' })
  assert.deepEqual(firefox.background, { scripts: ['browser-studio/launch.js'] })
  assert.deepEqual(firefox.browser_specific_settings.gecko.data_collection_permissions.required, ['none'])
  for (const pkg of [chrome, firefox]) {
    assert.equal(pkg.manifest_version, 3)
    assert.equal(pkg.commands._execute_action.suggested_key.default, 'Alt+Shift+8')
    for (const key of ['permissions', 'host_permissions', 'optional_permissions', 'content_scripts', 'web_accessible_resources'])
      assert.equal(key in pkg, false)
    const csp = pkg.content_security_policy.extension_pages.split('; ')
    for (const rule of ["script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self'", "object-src 'none'", "default-src 'none'", "base-uri 'none'"])
      assert(csp.includes(rule))
    assert.doesNotMatch(csp.join(' '), /https?:|'unsafe-eval'|'unsafe-inline'.*script-src/)
  }
})

test('browser release contains the actual DAW and offline dependencies without desktop services', async () => {
  const files = await editor()
  for (const name of [
    'src/index.html', 'src/app.js', 'browser-studio/boot.js', 'browser-studio/io.js',
    'src/plugins/circuit-panel.js','src/plugins/circuit-sampler.js','src/plugins/circuit.css',
    'assets/atelier.wasm','atelier/art.mjs','atelier/palette.js','src/atelier-worker.js',
    'assets/audio-libav.wasm', 'assets/audio-libav.js', 'THIRD_PARTY.md',
    'src/audio-converter.js', 'src/audio-encode-worker.js', 'src/audio-codecs.js',
    'src/export-format.js', 'src/audio-exports.js', 'browser-studio/audio-downloads.js',
    'src/trace-editor.js', 'src/trace-editor.css', 'src/trace-panel.js', 'src/trace.css',
    'src/trace.js', 'src/setup-guide.js', 'src/take-worker.js',
    'src/library-panel.js', 'src/library-panel.css', 'src/library-types.js',
    'browser-studio/file-library.js', 'browser-studio/library-zip.js',
    'browser-studio/files-worker.js', 'browser-studio/files-midi.js', 'browser-studio/files-ableton.js',
    'browser-studio/files-flp.js', 'browser-studio/files-lmms.js', 'browser-studio/builtins.js',
    'src/mic-worklet.js', 'src/take-worker.js', 'src/transcribe-worker.js',
    'src/voice-masks.js', 'src/voice-beats.js', 'src/score.js', 'src/theory.js',
    'src/phrase-panel.js', 'src/phrase-input.js', 'src/phrase-project.js', 'src/phrase-sound.js',
    'src/phrase-model.js', 'src/phrase-match.js', 'src/phrase.css',
    'vendor/vexflow/entry/vexflow-bravura.js', 'assets/mark.svg', 'assets/geist.woff2',
    'assets/VexFlow-LICENSE.txt', 'assets/saxes-LICENSE.txt', 'assets/xmlchars-LICENSE.txt',
    ...Object.values(manifest('chromium').icons), 'LICENSE', 'README.md',
  ]) assert(files.get(name)?.length > 0, 'Missing ' + name)
  const tools = files.get('browser-studio/builtins.js').toString()
  assert.match(tools, /export const extensions = /)
  assert.doesNotMatch(tools, /export const themes|data:image\//)
  assert.match(files.get('browser-studio/themes.js').toString(), /^export const themes = /)
  assert.match(files.get('browser-studio/library.js').toString(), /import\('\.\/themes\.js'\)/)
  assert.match(files.get('src/index.html').toString(), /src="\.\.\/browser-studio\/boot\.js"/)
  assert.match(files.get('src/index.html').toString(), /script-src 'self';/)
  assert.doesNotMatch(files.get('src/app.js').toString(), /function smoke\(|desktop-check\.js/)
  for (const [name, bytes] of files) {
    assert.doesNotMatch(name, /(?:^|\/)(?:\.|main\.js|library-desktop\.js|.*\.cjs|.*-check\.js|.*-build\.js|cli\/|node_modules\/|website\/|.*\.(?:exe|dll|gguf)$)/)
    if (name.endsWith('.js')) assert.doesNotMatch(bytes.toString(), /from ['"](?:node:|electron)|\beval\(|\bnew Function\(/)
  }
})

test('ZIPs have deterministic bytes and root manifests and round-trip with an independent reader', async () => {
  const files = new Map([
    ['manifest.json', Buffer.from(JSON.stringify(manifest('chromium')))],
    ['src/editor.js', Buffer.from('♩'.repeat(50))],
    ['assets/icon.png', await readFile(new URL('../assets/icon.png', import.meta.url))],
  ])
  const bytes = zip(files)
  assert.deepEqual(bytes, zip(new Map(Array.from(files).reverse())))
  const reader = await promisify(yauzl.fromBuffer)(bytes, { lazyEntries: true })
  const received = new Map()
  await new Promise((done, fail) => {
    reader.on('end', done)
    reader.on('error', fail)
    reader.on('entry', (entry) => {
      reader.openReadStream(entry, (error, stream) => {
        if (error) return fail(error)
        const chunks = []
        stream.on('error', fail)
        stream.on('data', (chunk) => chunks.push(chunk))
        stream.on('end', () => {
          received.set(entry.fileName, Buffer.concat(chunks))
          reader.readEntry()
        })
      })
    })
    reader.readEntry()
  })
  assert.deepEqual(received, files)
  assert.throws(() => zip(new Map([['../outside', Buffer.from('bad')]])))
})
