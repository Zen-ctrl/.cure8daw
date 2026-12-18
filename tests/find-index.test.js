import test from 'node:test'
import assert from 'node:assert/strict'
import { clip, demo, note, project, track } from '../src/music.js'
import { findIndex } from '../src/find-index.js'

const tab = (id, p = demo()) => ({ id, state: { p, t: 0, c: 0 } })

test('search covers all open tabs and ranks exact names before related clips', () => {
  const a = tab('a'),
    b = tab('b')
  b.state.p.name = 'Night bus'
  const before = structuredClone([a, b])
  const find = findIndex([a, b], b)
  assert.deepEqual(
    find('sub bass', 2).map((r) => [r.tabId, r.kind, r.track]),
    [
      ['b', 'Track', 3],
      ['a', 'Track', 3],
    ],
  )
  assert.equal(find('afterimage anchor')[0].tabId, 'a')
  const hit = find('last glass light bus')[0]
  assert.deepEqual([hit.tabId, hit.track, hit.clip, hit.beat], ['b', 2, 3, 64])
  assert.equal(find('108 bpm F minor')[0].kind, 'Project')
  assert.equal(find('bar 9 lift')[0].beat, 32)
  assert.equal(find('Track 3')[0].title, 'Glass Lead')
  assert.equal(find('velvet strings')[0].kind, 'Track')
  assert.deepEqual(
    find('velvet strings', 4, 'Track')
      .filter((r) => r.tabId === 'b')
      .map((r) => r.track)
      .sort(),
    [1, 7],
  )
  assert.deepEqual([a, b], before)
})

test('custom results, typos, diacritics, shortcuts, limits and filters', () => {
  const a = tab('a')
  const extras = [
    { kind: 'Effect', title: 'Compressor', keywords: 'Dynamics', action: 'fx' },
    { kind: 'Tool', title: 'Piano roll', keywords: 'notes Ctrl+Shift+M', action: 'roll' },
    { kind: 'Plugin', title: 'Écho — vintage', keywords: 'delay' },
  ]
  const find = findIndex([a], a, extras)
  assert.equal(find('compresor')[0], extras[0])
  assert.equal(find('dynmaics')[0], extras[0])
  assert.equal(find('ctrl shift m')[0], extras[1])
  assert.equal(find('VINTAGE ÉCHO')[0], extras[2])
  assert.equal(find('echo vintage')[0], extras[2])
  assert.equal(find('pinao', 1, 'track')[0].title, 'Felt Piano')
  assert.deepEqual(find('piano', 10, ['Effect', 'Tool']), [extras[1]])
  assert.deepEqual(find('piano', 0), [])
  assert.deepEqual(find('clearly absent'), [])
  assert.deepEqual(
    find('     ', 3).map((r) => r.kind),
    ['Project', 'Track', 'Clip'],
  )
  assert.deepEqual(find('', 1, 'Tool'), [extras[1]])
  assert.deepEqual(findIndex([], null)(''), [])
})

test('MIDI names, flats, sharps and numbers find the first audible instance in an unsorted clip', () => {
  const p = project('Room')
  const c = clip('Scatter', 12, 4, [
    note(61, 3, 1),
    note(61, 0.25, 1),
    note(62, 4, 1),
    note(0, 0.5, 0.25),
    note(24, 1, 0.1),
  ])
  p.tracks.push(track('Albion', 'pad', 0, [c]))
  const a = tab('a', p),
    find = findIndex([a], a)
  for (const q of ['C#4', 'D♭4', 'D flat 4', 'c sharp 4', 'midi 61', 'Db4 Albion']) {
    const hits = find(q)
    assert.equal(hits.length, 1, q)
    const h = hits[0]
    assert.deepEqual([h.kind, h.pitch, h.clip, h.note, h.beat], ['Note', 61, 0, 1, 12.25])
  }
  assert.deepEqual(find('D4'), [])
  assert.equal(find('C-1')[0].pitch, 0)
  assert.equal(find('C1')[0].pitch, 24)
  assert.equal(find('', 60, 'Note').length, 3)
  assert.deepEqual(find('Db4', 10, 'Track'), [])
})

test('kit names, file basenames, offline audio and ready downloads use only local labels and positions', () => {
  const a = tab('a')
  const c = { ...clip('Pulse', 2, 4), offline: true, fileName: 'C:\\private\\Echo-valley.wav' }
  a.state.p.tracks.push(track('Drum Bus', 'audio', 8, [c]))
  a.web = {
    data: {
      url: 'https://private.example/',
      files: [
        {
          id: 'ok',
          status: 'ready',
          name: 'sample.mp3',
          kind: 'audio',
          sample: { title: 'Wide Lead', author: 'Artist', url: 'private' },
        },
        { id: 'busy', status: 'downloading', name: 'async.mp3' },
      ],
    },
  }
  const find = findIndex([a], a)
  assert.equal(find('snare')[0].pitch, 38)
  assert.equal(find('hi hat')[0].pitch, 42)
  assert.equal(find('offline valley wav')[0].title, 'Pulse')
  assert.equal(find('artist lead')[0].fileId, 'ok')
  assert.equal(find('sample mp3')[0].title, 'Wide Lead')
  assert.deepEqual(find('async'), [])
  assert.deepEqual(find('private'), [])
  assert.doesNotMatch(JSON.stringify(find('', 200)), /private/)
})

test('a large clip indexes repeated notes by pitch and supports fresh edits on reopen', () => {
  const p = project('Long')
  const c = clip(
    'Pattern',
    0,
    100000,
    Array.from({ length: 100000 }, (_, i) => note(i % 128, i, 1)),
  )
  p.tracks.push(track('Keys', 'piano', 0, [c]))
  const a = tab('a', p),
    find = findIndex([a], a)
  assert.equal(find('', 256, 'Note').length, 128)
  assert.equal(find('G9')[0].note, 127)
  c.name = 'Renamed'
  c.notes[127].pitch = 60
  const fresh = findIndex([a], a)
  assert.equal(fresh('renamed G9')[0].note, 255)
  assert.deepEqual(fresh('pattern'), [])
})
