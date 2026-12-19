// Exercise the exact ZIP/AppImage the user receives, in an isolated profile.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { access, mkdtemp, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { verifyCli } from './verify-cli.mjs'
import { plan } from '../desktop.mjs'
import assets from '../src/ai-assets.json' with { type: 'json' }
import assert from 'node:assert/strict'

const lite = process.argv.includes('--lite')
const mac = process.platform === 'darwin'
// CI tests the same Linux package on two hosts. A normal local run always checks both.
const cliOnly = process.argv.includes('--linux-cli')
const desktopOnly = process.argv.includes('--linux-desktop')
assert(!(cliOnly && desktopOnly) && (!(cliOnly || desktopOnly) || process.platform === 'linux'))
const { artifacts } = plan(process.platform + '_' + process.arch, lite, 'unused')
const work = await mkdtemp(resolve('build-cache', 'check-'))
let exe, resources
if (mac) {
  const [dmg, zip] = artifacts
  execFileSync('/usr/bin/hdiutil', ['verify', resolve(dmg)], { stdio: 'inherit' })
  execFileSync('/usr/bin/ditto', ['-x', '-k', resolve(zip), work])
  const bundle = join(work, 'cure8daw.app')
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle], { stdio: 'inherit' })
  exe = join(bundle, 'Contents', 'MacOS', 'cure8daw')
  resources = join(bundle, 'Contents', 'Resources')
} else {
  execFileSync(resolve(artifacts[0]), ['--appimage-extract'], {
    cwd: work,
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  exe = join(work, 'squashfs-root', 'AppRun')
  resources = join(work, 'squashfs-root', 'resources')
  // Reproduce the stock launcher's fallback on unsupported systems. Refusal
  // must happen before loading a renderer, project or network session.
  if (!cliOnly) {
    const refused = spawnSync(exe, ['--no-sandbox', '--self-test', '--desktop-test'], {
      cwd: work,
      encoding: 'utf8',
      timeout: 30000,
    })
    assert.equal(refused.status, 78, 'Linux must refuse an unsandboxed launch')
    assert.match(refused.stderr, /CURE8 requires the Linux browser sandbox/)
  }
}
await access(join(resources, 'app.asar'))
if (!desktopOnly) await verifyCli(join(resources, 'cure8'), lite ? 'lite' : 'full')
if (mac) {
  const plugins = join(resources, 'plugins')
  const host = join(plugins, 'cure8host')
  for (const file of ['cure8host', 'NOTICE.txt', 'cure8host-source.zip']) await access(join(plugins, file))
  assert((await stat(host)).mode & 0o111, 'VST3 helper is not executable')
  execFileSync('/usr/bin/codesign', ['--verify', '--strict', host], { stdio: 'inherit' })
  execFileSync('/bin/bash', ['src/plugins/test/build-mac.sh'], {
    env: { ...process.env, CURE8_TEST_HOST: host },
    stdio: 'inherit',
    timeout: 180000,
  })
} else assert.equal(existsSync(join(resources, 'plugins')), false)
const runtime = join(resources, 'runtime')
assert.equal(existsSync(runtime), !lite)
if (!lite) {
  const model = assets.models.small.files[0]
  assert.equal((await stat(join(runtime, model.name))).size, model.bytes)
  for (const name of ['llama-server', 'Qwen-LICENSE.txt', 'llama-LICENSE.txt'])
    await access(join(runtime, name))
}
if (cliOnly) process.exit(0)
const check = spawnSync(exe, ['--self-test', '--desktop-test'], {
  cwd: work,
  encoding: 'utf8',
  timeout: 330000,
  stdio: ['ignore', 'pipe', 'inherit'],
})
if (check.error) throw check.error
const summary = check.stdout.split(/\r?\n/).find((line) => line.startsWith('CURE8 TEST '))
if (summary) console.log(summary)
assert.equal(check.status, 0, 'Packaged smoke failed. ' + (summary || check.stdout.slice(-2000)))
assert.ok(summary, 'The packaged application did not report a completed smoke test')
const result = JSON.parse(summary.slice('CURE8 TEST '.length))
assert.equal(result.finished, true)
assert.equal(result.desktop, true)
assert.equal(result.lite, lite)
assert.equal(result.qwen, !lite)
assert.equal(result.system, mac ? 'macOS' : 'Linux')
assert.ok(result.notes && result.beat > 0.1 && result.rms > 0.003)
