import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { previewComposer } from '../src/plugins/composer-zip.js'

test('ZIP preview accepts only a local, verified copy of the Composer archive', async () => {
  for (const file of [
    null,
    'ProteusVX.dll',
    '\\\\host\\share\\ProteusVX.zip',
    resolve('src/plugins/bin/cure8host-source.zip'),
    resolve('tests/missing-archive.zip'),
  ])
    await assert.rejects(previewComposer(file), /original ProteusVX\.zip/)
})

const archive = process.env.CURE8_PROTEUS_ZIP
test(
  'Composer ZIP preview reads the actual factory index without exposing samples',
  { skip: !archive },
  async () => {
    const bank = await previewComposer(resolve(archive))
    assert.deepEqual(Object.keys(bank).sort(), ['name', 'path', 'presets', 'preview', 'samples'])
    assert.equal(bank.path, resolve(archive))
    assert.equal(bank.name, 'Proteus X Composer v2.0.1')
    assert.equal(bank.samples, false)
    assert.equal(bank.preview, true)
    assert.equal(bank.presets.length, 1024)
    assert.equal(bank.presets[0].number, 0)
    assert.equal(bank.presets[0].name, 'Dynamic Grand')
    assert.equal(bank.presets[1023].number, 1023)
    assert.equal(bank.presets[1023].name, 'Werzerker')
  },
)
