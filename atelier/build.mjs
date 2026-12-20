import { execFileSync } from 'node:child_process'
import { readFile, writeFile, mkdir, readdir, realpath } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve, dirname, sep } from 'node:path'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { zip } from '../browser-studio/pack.mjs'
import { artwork } from './art.mjs'
import { instruments, version, label, phrase } from './palette.js'
import { bounce } from './web/export.js'

const repo = fileURLToPath(new URL('../', import.meta.url))
const work = resolve(repo, 'build-cache/atelier-web')
const zig = process.env.ATELIER_ZIG || 'zig'
assert.equal(execFileSync(zig, ['version'], { encoding: 'utf8' }).trim(), '0.13.0')
await mkdir(work, { recursive: true })
assert.equal(await realpath(work), work)
const engine = resolve(work, 'engine.wasm')
execFileSync(
  zig,
  [
    'c++',
    '-std=c++20',
    '-target',
    'wasm32-freestanding',
    '-nostdlib',
    '-fno-exceptions',
    '-fno-rtti',
    '-Oz',
    '-ffp-contract=off',
    '-Wl,--no-entry',
    '-s',
    'atelier/web/synth.cpp',
    '-o',
    engine,
  ],
  { cwd: repo, stdio: 'inherit' },
)
const wasm = await readFile(engine)
const module = await WebAssembly.compile(wasm)
assert.deepEqual(WebAssembly.Module.imports(module), [])
assert(wasm.length < 64 * 1024)
const text = async (path) =>
  Buffer.from((await readFile(resolve(repo, path), 'utf8')).replaceAll('\r\n', '\n'))
const files = new Map()
for (const file of ['index.html', 'studio.js', 'style.css', 'player.js', 'worklet.js', 'export.js'])
  files.set('src/' + file, await text('atelier/web/' + file))
files.set('src/engine.wasm', wasm)
files.set('palette.js', await text('atelier/palette.js'))
files.set('browser-studio/launch.js', await text('browser-studio/launch.js'))
files.set('README.md', await text('atelier/README.md'))
files.set('LICENSE', await text('LICENSE'))
files.set('geist.woff2', await readFile(resolve(repo, 'assets/geist.woff2')))
files.set('Geist-LICENSE.txt', await text('assets/Geist-LICENSE.txt'))
files.set('mark.svg', await text('assets/mark.svg'))
const icons = {}
for (const size of [16, 32, 48, 128]) {
  icons[size] = 'icon-' + size + '.png'
  files.set(icons[size], await sharp(resolve(repo, 'assets/icon.png')).resize(size, size).png().toBuffer())
}
const base = 'CURE8-Atelier-' + version + '-'
const audition = new Map()
for (const instrument of instruments) {
  const { index, id, name } = instrument
  const vector = Buffer.from(artwork(instrument))
  await sharp(vector).resize(180, 105).png().toBuffer()
  files.set('art/' + id + '.svg', vector)
  const state = { index, steps: phrase(index), bpm: 112, transpose: 0, tone: 100, spread: 32, volume: 80 }
  const output = bounce(module, state)
  const data = new DataView(output.buffer)
  let peak = 0,
    energy = 0
  for (let offset = 44; offset < output.length; offset += 2) {
    const value = data.getInt16(offset, true) / 32768
    energy += value * value
    peak = Math.max(peak, Math.abs(value))
  }
  assert(
    peak > 0.02 && peak < 1 && Math.sqrt((energy * 2) / (output.length - 44)) > 0.003,
    'Check audio levels for ' + name,
  )
  audition.set(label(index) + '-' + name + '.wav', Buffer.from(output))
}
await writeFile(resolve(work, base + 'Demos.zip'), zip(audition))
const csp = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "img-src 'self'",
  "connect-src 'self'",
  "font-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')
for (const platform of ['Chromium', 'Firefox']) {
  const manifest = {
    manifest_version: 3,
    name: 'CURE8 Atelier',
    version,
    description:
      'Play 20 original instruments offline. Write a pattern and export it as a CURE8 project, WAV or MIDI.',
    icons,
    incognito: 'not_allowed',
    action: { default_title: 'Open CURE8 Atelier', default_icon: icons },
    content_security_policy: { extension_pages: csp },
    ...(platform === 'Chromium'
      ? { minimum_chrome_version: '140', background: { service_worker: 'browser-studio/launch.js' } }
      : {
          browser_specific_settings: {
            gecko: {
              id: 'atelier@cure8.media',
              strict_min_version: '140.0',
              data_collection_permissions: { required: ['none'] },
            },
          },
          background: { scripts: ['browser-studio/launch.js'] },
        }),
  }
  files.set('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2) + '\n'))
  const dir = resolve(work, platform.toLowerCase())
  await mkdir(dir, { recursive: true })
  assert.equal(await realpath(dir), dir)
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    const file = resolve(entry.parentPath, entry.name)
    assert(
      entry.isDirectory() ||
        (entry.isFile() &&
          files.has(
            file
              .slice(dir.length + 1)
              .split(sep)
              .join('/'),
          )),
      'Unexpected output ' + file,
    )
  }
  for (const [name, body] of files) {
    const target = resolve(dir, name)
    assert(target.startsWith(dir + sep))
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, body)
  }
  const archive = zip(files)
  await writeFile(resolve(work, base + platform + '.zip'), archive)
  console.log(platform, archive.length, 'bytes with', wasm.length, 'bytes of DSP')
}
