import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { stage } from '../src/control.js'
import { demo } from '../src/music.js'
import { permissionsFor, resolveCommands, validateCatalog, validateExtension } from '../src/extensions/sdk.js'

const directory = new URL('../extensions/', import.meta.url)
const file = (id) => readFileSync(new URL('packages/' + id + '.cure8ext', directory))
const example = (id = 'answer-back') => JSON.parse(file(id))
const catalog = () => JSON.parse(readFileSync(new URL('catalog.json', directory)))
const session = () => ({ p: demo(), t: 0, c: 0, n: -1, arm: -1 })
const tool = (...commands) => ({ ...example(), controls: [], commands })

test('catalog is reproducible, uses exact package bytes, and matches every metadata field', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('catalog.mjs', directory)), '--check'])
  const { extensions } = validateCatalog(catalog())
  assert.ok(extensions.length >= 6)
  for (const { sha256, ...metadata } of extensions) {
    const bytes = file(metadata.id)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256)
    const { schema, controls, commands, ...info } = validateExtension(JSON.parse(bytes))
    assert.deepEqual(metadata, info)
  }
})

test('every package stages atomically at both control endpoints and defaults with no privileged controls', () => {
  const s = session()
  const before = structuredClone(s)
  for (const { id } of catalog().extensions) {
    const pkg = example(id)
    for (const key of ['min', 'default', 'max']) {
      const settings = Object.fromEntries(pkg.controls.map((c) => [c.id, c[key]]))
      const commands = resolveCommands(pkg, settings)
      if (key === 'default') assert.deepEqual(commands, resolveCommands(pkg))
      const result = stage(s, { commands }, 6)
      assert.equal(result.labels.length, commands.length)
      assert.equal(result.edited, true)
      assert.deepEqual(result.tail, [])
      assert.equal(result.control, undefined)
      assert.deepEqual(s, before)
    }
    assert.ok(permissionsFor(pkg).length)
    assert.deepEqual(pkg, example(id))
  }
})

test('chained actions affect the copy or new track and preserve the original', () => {
  const s = session()
  const reply = stage(s, { commands: resolveCommands(example(), { shift: -7 }) }, 0)
  assert.deepEqual(reply.p.tracks[0].clips[0], s.p.tracks[0].clips[0])
  assert.equal(reply.p.tracks[0].clips.at(-1).notes[0].pitch, s.p.tracks[0].clips[0].notes[0].pitch - 7)
  const beat = stage(s, { commands: resolveCommands(example('break-builder'), { length: 6, bass: -14 }) }, 7)
  assert.equal(beat.p.tracks.at(-2).clips[0].start, 4)
  assert.equal(beat.p.tracks.at(-1).clips[0].duration, 24)
  assert.equal(beat.p.tracks.at(-1).volume, -14)
  assert.deepEqual(beat.p.tracks.slice(0, -2), s.p.tracks)
})

test('each supported music action works with the DAW and permissions follow the actions', () => {
  const pkg = tool(
    { action: 'chords' },
    { action: 'pad' },
    { action: 'arpeggio' },
    { action: 'setTrack', volume: -6, pan: -1, fx: { cutoff: 80, attack: 500, release: 10, reverb: 0.3 } },
    { action: 'duplicate' },
    { action: 'move', value: 3 },
    { action: 'humanize' },
    { action: 'quantize' },
  )
  assert.deepEqual(permissionsFor(pkg), [
    'Add MIDI tracks',
    'Adjust track mix and effects',
    'Duplicate clips',
    'Move clips',
    'Edit MIDI notes',
  ])
  assert.equal(stage(session(), { commands: resolveCommands(pkg) }, 0).labels.length, pkg.commands.length)
})

test('rejects privileged operations, extra properties, explicit targets and unsafe object shapes', () => {
  for (const action of [
    'file',
    'script',
    'exec',
    'transport',
    'plugin',
    'browser',
    'record',
    'setProject',
    'removeTrack',
    'select',
    'device',
    'settings',
    'transcribe',
    'workspace',
    'toString',
    '__proto__',
    'constructor',
  ])
    assert.throws(() => validateExtension(tool({ action })))
  for (const command of [
    null,
    false,
    'transpose',
    { action: ['volume'], value: 0 },
    { action: 'quantize', track: 1 },
    { action: 'move', clip: 1, value: 4 },
    { action: 'setTrack', fx: { drive: 1 } },
    { action: 'setTrack', mute: true },
    { action: 'setTrack', fx: {} },
    { action: 'setTrack' },
    { action: 'duplicate', value: undefined },
    { action: 'drums', rhythm: 'straight' },
    { action: 'chords', script: 'anything' },
    JSON.parse('{"action":"pad","__proto__":{}}'),
    { action: 'setTrack', fx: JSON.parse('{"constructor":1}') },
    Object.create({ action: 'humanize' }),
    Object.assign({ action: 'duplicate' }, { [Symbol()]: 1 }),
  ]) {
    assert.throws(() => validateExtension(tool(command)))
    assert.throws(() => resolveCommands(tool(command)))
    assert.throws(() => permissionsFor(tool(command)))
  }
  let ran = false
  const accessor = {
    get action() {
      ran = true
      return 'drums'
    },
  }
  assert.throws(() => validateExtension(tool(accessor)))
  assert.equal(ran, false)
  assert.throws(() => validateExtension({ ...example(), commands: Array(1) }))
  assert.throws(() => validateExtension({ ...example(), controls: Object.assign([], { script: 'bad' }) }))
})

test('strict metadata, schema, command counts, catalog hash and unique IDs', () => {
  for (const key of Object.keys(example())) {
    const pkg = example()
    delete pkg[key]
    assert.throws(() => validateExtension(pkg))
  }
  for (const patch of [
    { schema: '1' },
    { permissions: [] },
    { url: 'https://example.org' },
    { entry: 'index.js' },
    { version: '01.0.0' },
    { version: '1.0.0-beta' },
    { version: ['1.0.0'] },
    { version: '1.0' },
    { author: ' ' },
    { name: 'Track\nFile' },
    { description: '<script>' },
    { name: 'x\u202ey' },
    { description: 'x'.repeat(201) },
    { author: 'file:///music' },
    { category: 'Tools' },
    { commands: [] },
    { commands: Array(13).fill({ action: 'drums' }) },
    { controls: Array(7).fill(example().controls[0]) },
    ...['', '../bad', '-bad', 'bad--id', 'X', 'aux', 'com1', 'constructor', 'prototype', 'a'.repeat(49)].map(
      (id) => ({ id }),
    ),
  ])
    assert.throws(() => validateExtension({ ...example(), ...patch }))
  const [item] = catalog().extensions
  for (const extensions of [
    [item, item],
    [{ ...item, sha256: 'x'.repeat(64) }],
    [{ ...item, sha256: item.sha256.toUpperCase() }],
    [{ ...item, url: 'https://example.org' }],
    [{ ...item, commands: [] }],
    Array(257).fill(item),
  ])
    assert.throws(() => validateCatalog({ schema: 1, extensions }))
  assert.throws(() => validateCatalog({ ...catalog(), schema: 2 }))
  assert.throws(() => validateCatalog({ ...catalog(), extra: [] }))
})

test('all numeric fields enforce bounds, types, motif shape and rhythm', () => {
  for (const command of [
    { action: 'transpose' },
    { action: 'move', value: 1.5 },
    { action: 'move', value: -129 },
    { action: 'volume', value: '5' },
    { action: 'setVolume', value: 13 },
    { action: 'reverb', value: 101 },
    { action: 'reverb', value: NaN },
    { action: 'volume', value: Infinity },
    { action: 'bass', bars: 0 },
    { action: 'melody', bars: 17 },
    { action: 'melody', rhythm: 'straight' },
    { action: 'melody', degrees: Array(8).fill(14) },
    { action: 'melody', degrees: Array(7).fill(1) },
    { action: 'melody', degrees: Array(8).fill(1), rhythm: 'jazz' },
    { action: 'progression', degrees: [0] },
    { action: 'progression', degrees: [1], beats: 0 },
    { action: 'progression', degrees: [1], seventh: 1 },
    { action: 'progression', degrees: [8] },
    { action: 'setTrack', volume: -61 },
    { action: 'setTrack', pan: 1.1 },
    { action: 'setTrack', fx: { reverb: 10 } },
    { action: 'setTrack', fx: { attack: 0 } },
    { action: 'setTrack', fx: { release: 2001 } },
    { action: 'setTrack', fx: { cutoff: 20001 } },
  ])
    assert.throws(() => validateExtension(tool(command)))
})

test('control validation includes the full slider range, every usage and user overrides', () => {
  const pkg = example()
  const [c] = pkg.controls
  for (const patch of [
    { min: -37 },
    { max: 37 },
    { default: 13 },
    { step: 0 },
    { step: 0.5 },
    { step: 5 },
    { step: '1' },
    { default: '1' },
    { min: -Infinity },
    { max: NaN },
    { id: 'other' },
    { id: '__proto__' },
    { id: 'constructor' },
    { hidden: true },
  ])
    assert.throws(() => validateExtension({ ...pkg, controls: [{ ...c, ...patch }] }))
  assert.throws(() => validateExtension({ ...pkg, controls: [c, c] }))
  assert.throws(() => validateExtension({ ...pkg, controls: [] }))
  assert.throws(() => validateExtension({ ...pkg, commands: [{ action: 'chords' }] }))
  assert.throws(() =>
    validateExtension({ ...pkg, commands: [...pkg.commands, { action: 'reverb', value: '$shift' }] }),
  )
  for (const values of [
    null,
    [],
    { other: 2 },
    { shift: 13 },
    { shift: -0.5 },
    { shift: '1' },
    { shift: NaN },
  ])
    assert.throws(() => resolveCommands(pkg, values))
  assert.throws(() => resolveCommands(example('side-light'), { pan: 0.3333 }))
  assert.equal(resolveCommands(example('side-light'), { pan: 0.3 })[0].pan, 0.3)
  const change = tool({ action: 'progression', degrees: [1, '$shift', 3] })
  change.controls = [{ ...c, min: 1, max: 7, default: 5 }]
  assert.deepEqual(resolveCommands(change)[0].degrees, [1, 5, 3])
  assert.deepEqual(change.commands[0].degrees, [1, '$shift', 3])
})
