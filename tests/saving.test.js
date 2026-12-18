import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, unlink, rmdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { atomic, pack, packParts, recoveryWriter, unpack } from '../src/files.js'
import { project, clip, track } from '../src/music.js'
test('chunked project saves reuse shared media once and preserve native file bytes', async () => {
  const p = project('Parts')
  p.tracks.push(
    track(
      'Audio',
      'audio',
      0,
      ['a', 'b', 'a'].map((audioId, i) => ({ ...clip('Take', i * 4, 4), audioId })),
    ),
  )
  const bank = new Map([
    ['a', Buffer.alloc(1024 * 1024 + 1, 91)],
    ['b', Buffer.from('second')],
  ])
  const parts = packParts(p, bank)
  assert.equal(parts.length, 5)
  assert.equal(parts[3], bank.get('a'))
  assert.equal(parts[4], bank.get('b'))
  const dir = await mkdtemp(join(tmpdir(), 'cure8-atomic-'))
  const file = join(dir, 'Session.cure8')
  try {
    await atomic(file, parts)
    const bytes = await readFile(file)
    assert.ok(bytes.equals(pack(p, bank)))
    const result = unpack(bytes)
    assert.ok(result.media.get('a').equals(bank.get('a')))
    assert.equal(result.media.get('b').toString(), 'second')
  } finally {
    await unlink(file).catch(() => {})
    await rmdir(dir)
  }
})
test('slow or failed autosaves never overwrite newer recovery data', async () => {
  const saved = []
  const writer = recoveryWriter('Recovery', async (_, parts) => {
    const name = unpack(Buffer.concat(parts)).project.name
    if (name === 'old') await new Promise((resolve) => setTimeout(resolve, 40))
    if (name === 'broken') throw Error('Full')
    saved.push(name)
  })
  const p = project('old')
  const first = writer.save(p, new Map())
  const second = assert.rejects(writer.save(project('broken'), new Map()), /Full/)
  p.name = 'latest'
  const third = writer.save(p, new Map())
  await writer.flush()
  assert.deepEqual(saved, ['old', 'latest'])
  await Promise.all([first, second, third])
})
