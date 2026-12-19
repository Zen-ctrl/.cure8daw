import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { architectures, bundleStamp, scanMacBundles } from '../src/plugins/mac-bundle.js'

function thin(cpu) {
  const header = Buffer.alloc(32)
  header.writeUInt32LE(0xfeedfacf)
  header.writeUInt32LE(cpu, 4)
  header.writeUInt32LE(8, 12)
  return header
}

const arm = 0x0100000c
const intel = 0x01000007

function universal(wide) {
  const data = Buffer.alloc(192)
  data.writeUInt32BE(wide ? 0xcafebabf : 0xcafebabe)
  data.writeUInt32BE(2, 4)
  for (const [n, cpu] of [arm, intel].entries()) {
    const header = 8 + n * (wide ? 32 : 20)
    const offset = 128 + n * 32
    data.writeUInt32BE(cpu, header)
    data.writeUInt32BE(offset, header + (wide ? 12 : 8))
    data.writeUInt32BE(32, header + (wide ? 20 : 12))
    thin(cpu).copy(data, offset)
  }
  return data
}

test('macOS scans matching VST3 bundles without executing them and detects changes', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'cure8-vst3-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const bundle = join(root, 'Company', 'Keys ③.vst3')
  const dir = join(bundle, 'Contents', 'MacOS')
  await mkdir(dir, { recursive: true })
  const plist = join(bundle, 'Contents', 'Info.plist')
  await writeFile(plist, 'Keys')
  const exe = join(dir, 'Keys')
  const scan = (arch, name = 'Keys') => scanMacBundles([bundle, root], {
    roots: [root], arch, resolveName: async (p) => { assert.equal(p, plist); return name },
  })
  await writeFile(exe, thin(arm))
  assert.equal((await scan('x64')).size, 0)
  const entries = await scan('arm64')
  assert.equal(entries.size, 1)
  const [{ item, executable, stamp }] = entries.values()
  assert.equal(item.format, 'VST3')
  assert.equal(item.name.normalize(), 'Keys ③')
  assert.equal(item.path.normalize(), bundle.normalize())
  assert.equal(item.architecture, 'arm64')
  assert.equal((await scan('arm64', '../Keys')).size, 0)
  await writeFile(plist, 'Other')
  assert.notEqual(stamp, await bundleStamp(item.path, executable))
  for (const wide of [true, false]) {
    await writeFile(exe, universal(wide))
    assert.deepEqual(await architectures(exe), ['arm64', 'x64'])
    assert.equal((await scan('x64')).size, 1)
    const broken = universal(wide)
    broken.writeUInt32BE(intel, 132)
    await writeFile(exe, broken)
    assert.equal((await scan('arm64')).size, 0)
  }
  await writeFile(exe, Buffer.alloc(5))
  assert.equal((await scan('arm64')).size, 0)
})
