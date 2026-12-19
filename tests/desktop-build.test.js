import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join, basename, resolve } from 'node:path'
import { mkdtemp, readFile, readdir, rmdir, writeFile } from 'node:fs/promises'
import { validateConfiguration } from 'app-builder-lib/out/util/config/config.js'
import { createHash } from 'node:crypto'
import { hosts, plan, qwenLicense } from '../desktop.mjs'
import { runtimeFor } from '../src/runtime.js'
import { nativeFilesFor, nativeMembers } from '../src/native-engine.js'
import assets from '../src/ai-assets.json' with { type: 'json' }
import baseConfig from '../build-settings.json' with { type: 'json' }
import metadata from '../package.json' with { type: 'json' }
import { Documents } from '../src/documents.js'
import { checkPackPaths } from '../scripts/pack-paths.mjs'

test('packaging refuses brace expansion in build and temp roots', () => {
  assert.doesNotThrow(() => checkPackPaths(['.', './scripts']))
  assert.throws(() => checkPackPaths(['.', 'path/{old,new}']), /without braces/)
  assert.throws(() => checkPackPaths(['C:/studio{test}', '.']), /without braces/)
})

test('desktop target matrix and files distinguish Lite, Full and Windows binaries', async () => {
  assert.deepEqual(Object.values(hosts), ['Linux-x64', 'macOS-arm64', 'macOS-x64'])
  assert.throws(() => plan('win32_x64', true, 'stage'), /Windows/)
  for (const [host, label] of Object.entries(hosts)) {
    for (const lite of [true, false]) {
      const edition = lite ? 'Lite' : 'Full'
      const { config, targets, artifacts } = plan(host, lite, 'stage')
      await validateConfiguration(config, { isEnabled: false })
      assert.equal(config.extraMetadata.cure8Edition, edition.toLowerCase())
      const plugins = config.extraResources.find((entry) => entry.to === 'plugins')
      if (host.startsWith('darwin_')) {
        assert.equal(plugins.from, join('stage', 'plugins'))
        assert.deepEqual(plugins.filter, ['cure8host', 'NOTICE.txt', 'cure8host-source.zip'])
      } else assert.equal(plugins, undefined)
      assert.equal(
        config.extraResources.some((entry) => entry.to === 'runtime'),
        !lite,
      )
      assert.deepEqual(config.files.slice(0, baseConfig.files.length), baseConfig.files)
      assert.ok(config.extraResources.some((entry) => entry.to === 'cure8'))
      assert.ok(config.asarUnpack[0].includes(host.replace('_', '-')))
      assert.ok(!config.files.includes('!' + config.asarUnpack[0]))
      assert.equal(config.afterPack, baseConfig.afterPack)
      assert.equal(config.nsis, undefined)
      assert.equal(config.win, undefined)
      assert.equal(config.directories.output, 'dist/desktop/' + label + '/' + edition)
      const mac = host.startsWith('darwin_')
      assert.equal([...targets.keys()][0].nodeName, mac ? 'darwin' : 'linux')
      if (mac) {
        assert.equal(config.mac.identity, '-')
        assert.equal(config.mac.hardenedRuntime, true)
        assert.match(config.mac.extendInfo.NSMicrophoneUsageDescription, /Record/)
      }
      assert.deepEqual(
        artifacts.map((p) => basename(p)),
        (mac ? ['dmg', 'zip'] : ['AppImage']).map(
          (ext) => 'cure8daw-' + metadata.version + '-' + label + '-' + edition + '.' + ext,
        ),
      )
    }
  }
})

test('Git LF and CRLF checkouts both restore the exact upstream model license bytes', async () => {
  const lf = (await readFile('assets/Qwen-LICENSE.txt', 'utf8')).replaceAll('\r\n', '\n')
  for (const input of [lf, lf.replaceAll('\n', '\r\n')])
    assert.equal(
      createHash('sha256').update(qwenLicense(input)).digest('hex'),
      assets.models.small.license.sha256,
    )
  assert.throws(() => qwenLicense(lf + 'altered'), /differs from the pinned model/)
})

test('Intel Mac builds from pinned source, without a misleading engine installer', () => {
  const intel = runtimeFor('darwin_x64')
  assert.equal(intel.available, false)
  assert.equal(intel.engineInstalled(resolve('runtime')), false)
  assert.throws(() => intel.enginePath(resolve('runtime')), /No managed engine/)
  assert.match(assets.engines.darwin_x64.commit, /^[a-f0-9]{40}$/)
  assert.equal(assets.engines.darwin_x64.tag, assets.engines.win32_x64.tag)
})

test('the project recovery folder is off limits on both native path conventions', async () => {
  const docs = new Documents(resolve('.'))
  await assert.rejects(
    docs.save('home', join(docs.folder, 'untouched.cure8'), null),
    /outside the automatic recovery/,
  )
  if (process.platform === 'linux') {
    docs.create('a', 'Project.cure8')
    assert.equal(docs.owner('project.cure8'), undefined)
  }
})

for (const host of ['linux_x64', 'darwin_arm64']) {
  const info = assets.engines[host]
  const runtime = runtimeFor(host)
  const file = resolve('build-cache', info.url.split('/').at(-1))
  test(host + ' pins native archives and refuses any unverified input', async () => {
    assert.equal(runtime.available, true)
    assert.match(runtime.release, /^https:\/\/github.com\/ggml-org\/llama.cpp\/releases\/download\//)
    const entries = nativeFilesFor(host)
    assert.ok(entries['llama-server'])
    assert.ok(entries[host === 'linux_x64' ? 'libllama.so.1' : 'libllama.1.dylib'])
    assert.ok(entries[host === 'linux_x64' ? 'libllama-server-impl.so' : 'libllama-server-impl.dylib'])
    assert.ok(
      !Object.keys(entries).some((name) => /\.exe$|\.dll$|ggml-rpc-server|llama-cli|[\\/]/.test(name)),
    )
    await assert.rejects(nativeMembers(Buffer.alloc(2), info, host), /integrity/)
  })
  test(
    host + ' verifies every member, repairs a damaged binary, and uninstalls safely',
    { skip: existsSync(file) ? false : 'Requires the official ' + host + ' release archive in build-cache.' },
    async (t) => {
      const root = await mkdtemp(resolve('.native-engine-'))
      t.after(async () => {
        await runtime.removeEngine(root)
        await rmdir(root)
      })
      const folder = await runtime.stageEngine(file, root)
      assert.equal(runtime.engineInstalled(root), true)
      const entries = await readdir(folder, { withFileTypes: true })
      assert.ok(entries.every((f) => f.isFile() && !f.isSymbolicLink()))
      assert.equal(entries.length, Object.keys(nativeFilesFor(host)).length + 1)
      const exe = join(folder, 'llama-server')
      const data = await readFile(exe)
      assert.equal(data.subarray(0, 4).toString('hex'), host === 'linux_x64' ? '7f454c46' : 'cffaedfe')
      data[0] ^= 1
      await writeFile(exe, data)
      assert.equal(runtime.engineInstalled(root), false)
      await runtime.stageEngine(file, root)
      assert.equal(runtime.engineInstalled(root), true)
      await runtime.removeEngine(root)
      assert.deepEqual(await readdir(root), [])
      const controller = new AbortController()
      await assert.rejects(
        runtime.stageEngine(file, root, controller.signal, (step) => {
          if (step.startsWith('Installing')) controller.abort()
        }),
        { name: 'AbortError' },
      )
      assert.deepEqual(await readdir(root), [])
    },
  )
}
