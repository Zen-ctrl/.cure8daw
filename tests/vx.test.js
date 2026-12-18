import test from 'node:test'
import assert from 'node:assert/strict'
import { isVX, midiAddress, playableMidi, pluginNotes, searchBank } from '../src/plugins/vx.js'
import { readBank } from '../src/plugins/banks.js'
import { previewComposer } from '../src/plugins/composer-zip.js'
import { scanPlugins } from '../src/plugins/index.js'

test('a Proteus routing hint requires the expected name and 32-bit VST2 format', () => {
  const item = { name: 'ProteusVX', format: 'VST2', architecture: 'x86' }
  assert(isVX(item))
  assert(isVX({ ...item, name: 'Proteus VX' }))
  for (const v of [{ format: 'VST3' }, { name: 'ProteusVX_backup' }, { architecture: 'x64' }])
    assert(!isVX({ ...item, ...v }))
})
test('absolute MIDI offsets, clip tails, sample clips and frozen sources', () => {
  const note = { pitch: 67, velocity: 0.76, start: 1, duration: 8 }
  const clip = { start: 4, duration: 3, notes: [note, { ...note, start: 3 }] }
  const lane = { clips: [clip, { ...clip, audioId: 'ignored' }] }
  assert.deepEqual(pluginNotes(lane), [{ ...note, start: 5, duration: 2 }])
  assert.equal(note.duration, 8)
  assert(playableMidi(lane))
  assert(!playableMidi({ ...lane, frozen: true }))
  assert(!playableMidi({ clips: [{ ...clip, audioId: 'only' }] }))
})
test('explicit preset search, bookmarks, MIDI limits and manual selection', () => {
  const presets = [
    { name: 'Soft Keys', number: 24 },
    { name: 'Bright Keys', number: 29 },
  ]
  assert.deepEqual(searchBank(presets, ' keys  SOFT '), [presets[0]])
  assert.deepEqual(searchBank(presets, '0029'), [presets[1]])
  assert.deepEqual(searchBank(presets, 'keys', new Set([24])), [presets[0]])
  assert.equal(midiAddress(null), undefined)
  assert.throws(() => midiAddress({ msb: 0, lsb: 0, program: 128 }))
  assert.deepEqual(midiAddress({ msb: 0, lsb: 7, program: 127, name: 'Test' }), {
    msb: 0,
    lsb: 7,
    program: 127,
  })
})
const { CURE8_PROTEUS_EXB: exb, CURE8_PROTEUS_ZIP: zip, CURE8_PROTEUS_DLL: dll } = process.env
test('original Composer EXB and ZIP agree at every entry', { skip: !exb || !zip }, async () => {
  const bank = await readBank(exb)
  assert.deepEqual(bank.presets, (await previewComposer(zip)).presets)
  assert.deepEqual(midiAddress(bank.presets[129]), { msb: 0, lsb: 1, program: 1 })
})
test('scan the original DLL without executing native code', { skip: !dll }, async () => {
  const result = await scanPlugins([dll])
  assert(result.some((item) => item.path === dll && isVX(item)))
})
