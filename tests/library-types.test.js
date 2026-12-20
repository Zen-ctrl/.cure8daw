import test from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyFile,
  libraryGroup,
  indexLibrary,
  filterLibrary,
  libraryAction,
} from '../src/library-types.js'

test('Library recognizes project extensions independently of version and preserves bundles', () => {
  for (const [format, extensions] of Object.entries({
    Ableton: ['als', 'alc'],
    'FL Studio': ['flp', 'fsc'],
    Logic: ['logicx', 'logic', 'lso'],
    LMMS: ['mmpz', 'mpt', 'mmp'],
    CURE8: ['cure8'],
  })) {
    for (const suffix of extensions) {
      const type = classifyFile('Old.Revision.' + suffix.toUpperCase())
      assert.deepEqual(type, { kind: 'project', format })
      assert.equal(libraryGroup(type), format)
    }
  }
  assert.equal(classifyFile('Sketch.LOGICX', true).format, 'Logic')
  assert.equal(classifyFile('Patch.vst3', true).format, 'VST3')
  for (const name of ['fake.als.exe', 'document', '../clip.mp3', '.wav', 'a.exe', 's.zip', 'w.wav\0', '.env'])
    assert.equal(classifyFile(name), null)
  assert.equal(classifyFile('a.wav', true), null)
  assert.throws(() => libraryGroup({ kind: 'project', format: '../foo' }))
})
test('Library search matches folder, accents, project families, numeric names and sort order', () => {
  const index = indexLibrary(
    ['Idea 11.flp', 'Idea 2.flp', 'Lété.als', 'Lead.dll', 'Soft.vst3', 'Take.midi'].map((name, i) => ({
      name,
      relative: 'Crème/' + name,
      size: i,
      modified: 20 - i,
      ...classifyFile(name),
    })),
  )
  const find = (query, rest) => filterLibrary(index, { query, ...rest }).map((i) => i.name)
  assert.deepEqual(find('studio creme'), ['Idea 2.flp', 'Idea 11.flp'])
  assert.deepEqual(find('lete Ableton'), ['Lété.als'])
  assert.deepEqual(find('vst', { kind: 'plugin', sort: 'size' }), ['Soft.vst3', 'Lead.dll'])
  assert.deepEqual(find('', { kind: 'project', sort: 'date', format: 'FL Studio' }), [
    'Idea 11.flp',
    'Idea 2.flp',
  ])
  assert.equal(find('midi', { kind: 'audio' }).length, 0)
  assert.equal(index[0].name, 'Idea 11.flp')
})
test('Native plug-ins only offer review in a compatible desktop host', () => {
  const windows = { windows: true },
    mac = { mac: true }
  for (const name of ['A.DLL', 'a.so', 'bundle.vst', 'X.vst3', 'thing.vst2']) {
    const item = { name, ...classifyFile(name) }
    for (const platform of [windows, mac, {}]) assert.equal(libraryAction(item, platform, true), 'catalog')
    assert.equal(libraryAction(item, {}, false), 'catalog')
    assert.equal(libraryAction(item, windows, false), /dll|vst3/i.test(name) ? 'review' : 'catalog')
    assert.equal(
      libraryAction({ ...item, folder: true }, mac, false),
      name.endsWith('vst3') ? 'review' : 'catalog',
    )
  }
  for (const name of ['piece.logicx', 'old.lso']) {
    const item = { name, ...classifyFile(name) }
    assert.equal(libraryAction(item, mac, true), 'catalog')
    assert.equal(libraryAction(item, mac, false), 'open')
  }
})
