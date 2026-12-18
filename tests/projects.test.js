import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Documents } from '../src/documents.js'
import { project, track, clip, note } from '../src/music.js'
import { capture, destination } from '../src/transfers.js'
import { unpack } from '../src/files.js'
import { shortcut } from '../src/shortcuts.js'

const recording = (name) => ({
  ...project(name),
  bpm: 120,
  tracks: [track('Microphone', 'audio', 0, [{ ...clip('First', 10, 4), audioId: 'abc', offset: 3 }])],
})
test('two tabs using identical audio IDs keep different bytes even after saving, recovery and closing', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'cure8-projects-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = new Documents(root)
  const load = (name) =>
    store.open(recording(name), new Map([['abc', Buffer.from(name)]]), join(root, name + '.cure8'))
  const a = load('a'),
    b = load('b')
  const key = (d) => d.project.tracks[0].clips[0].audioId
  assert.notEqual(key(a), key(b))
  assert.equal(store.owner(join(root, 'b.cure8')), b.id)
  assert.equal(store.owner(join(root, 'B.cure8')), process.platform === 'linux' ? undefined : b.id)
  assert.equal(load('a').existing, a.id)
  store.get(a.id).dirty = true
  assert.ok(store.dirty)
  await assert.rejects(store.save(b.id, join(root, 'a.cure8'), b.project), /different tab/)
  await Promise.all([a, b].map((d) => store.autosave(d.id, d.project)))
  const backups = await store.recoveries()
  assert.equal(backups.length, 2)
  for (const { key } of backups) {
    const x = unpack(await readFile(store.files.get(key)))
    assert.equal([...x.media.values()][0].toString(), x.project.name)
  }
  const item = capture(a.project, 0, 0)
  store.share('clipboard', item.keys)
  store.close(a.id)
  assert.equal(store.media.get(key(a)).toString(), 'a')
  store.share(b.id, item.keys)
  store.share('clipboard', [])
  destination(b.project, item, 0, 0).apply()
  const file = join(root, 'b.cure8')
  await store.save(b.id, file, b.project)
  const saved = unpack(await readFile(file))
  assert.equal(saved.media.size, 2)
  assert.equal(saved.media.get(key(a)).toString(), 'a')
  assert.equal(saved.media.get(key(b)).toString(), 'b')
  assert.equal(store.dirty, false)
  assert.equal(store.close(b.id).length, 2)
  assert.equal(store.media.size, 0)
})
test('copy respects destination tempo, keeps audio duration, and avoids destructive overlaps', () => {
  const src = recording('Source'),
    dest = recording('Dest')
  dest.bpm = 90
  const item = capture(src, 0, 0)
  const plan = destination(dest, item, 0, 0)
  assert.equal(plan.fresh, false)
  assert.deepEqual(plan.apply(), [0, 1])
  assert.equal(dest.tracks[0].clips[1].offset, 3)
  assert.equal(dest.tracks[0].clips[1].duration, 3)
  assert.deepEqual(destination(dest, item, 0, 2).apply(), [1, 0])
  assert.equal(src.tracks[0].clips[0].duration, 4)
})
test('MIDI clip transfer preserves beats, velocities and private FX state', () => {
  const a = project(),
    b = project()
  a.tracks.push(
    track('Piano', 'piano', 0, [clip('Theme', 4, 3, [note(60, 0.5, 2, 0.75)]), clip('Tail', 8, 1)]),
  )
  b.bpm = 160
  const data = capture(a, 0, 0, true)
  destination(b, data, -1).apply()
  const pasted = b.tracks[0]
  assert.deepEqual(a.tracks[0], pasted)
  pasted.clips[0].notes[0].pitch = 88
  pasted.fx.attack = 10
  assert.equal(a.tracks[0].clips[0].notes[0].pitch, 60)
  assert.notEqual(pasted.fx.attack, a.tracks[0].fx.attack)
  assert.deepEqual(shortcut('Split with tab 2.', a), { action: 'workspace', op: 'split', project: 2 })
  assert.equal(shortcut('Copy track to project 2 and delete track 1', a), null)
})
