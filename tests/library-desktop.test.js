import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { createDesktopLibrary, pluginRoots } from '../src/library-desktop.js'
import { registerPlugin } from '../src/plugins/index.js'

async function fixture(t) {
  const temp = await realpath(tmpdir())
  const root = await mkdtemp(join(temp, 'cure8-library-'))
  t.after(async () => {
    assert.equal(dirname(root), temp)
    await rm(root, { recursive: true, force: true })
  })
  const src = join(root, 'Søngs')
  const out = join(root, 'Destination')
  await mkdir(src)
  await mkdir(out)
  const calls = []
  const host = {
    reveal: (path) => {
      calls.push(['reveal', path])
    },
    review: (path) => {
      calls.push(['review', path])
      return [{ name: 'Synth' }]
    },
    openProject: (file, tab) => {
      calls.push(['open', file, tab])
      return { id: 'opened' }
    },
    pick: async (folders) => (folders ? [src] : []),
    destination: async () => out,
    confirm: () => true,
  }
  async function add(relative, data = 'music') {
    const file = join(src, relative)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, data)
    return file
  }
  return { src, root, out, calls, host, add, library: createDesktopLibrary(host) }
}

test('selection is explicit, session-scoped and indexes only music or plug-in candidates', async (t) => {
  const { src, root, host, library, add, calls } = await fixture(t)
  await add('Demo.ALS')
  await add('Track.flp')
  await add('Theme.logicx/Media/song.wav')
  await add('Windows/Bass.VST3/Contents/x86_64-win/Bass.vst3')
  await add('Mac/Bass.vst/Contents/hidden.mid')
  await add('Sets/také.mid')
  await add('Sets/piano.MP3')
  await add('Sets/legacy.LSO')
  await add('Synth.DLL')
  await add('Other/sound.so')
  await add('Other/script.js')
  await add('Other/note.wav.exe')
  await add('not a project.zip')
  await add('.git/secret.wav')
  await add('Other/Package.app/a.wav')
  assert.deepEqual((await library('list')).items, [])
  assert.equal(await library('files'), null)
  const result = await library('pick')
  assert.equal(result.items.length, 10)
  assert.ok(!result.limited)
  assert.ok(!JSON.stringify(result).includes(JSON.stringify(root).slice(1, -1)))
  assert.equal(result.items.filter((row) => row.folder).length, 3)
  assert.ok(
    result.items.some(
      (row) => row.relative.normalize() === 'Søngs/Sets/také.mid' && row.size === 5 && row.modified > 0,
    ),
  )
  assert.deepEqual(calls, [])
  const plugin = result.items.find((x) => x.format === 'VST3')
  const project = result.items.find((x) => x.format === 'Ableton')
  assert.deepEqual(await library('drop', [src, src]), result)
  await assert.rejects(library('open', join(src, 'Demo.ALS')), /current library/)
  await assert.rejects(library('open', plugin.id), /unavailable/)
  await assert.rejects(library('review', project.id), /unavailable/)
  assert.deepEqual(await library('open', project.id, 'tab'), { id: 'opened' })
  assert.deepEqual(await library('review', plugin.id), [{ name: 'Synth' }])
  await library('reveal', plugin.id)
  assert.deepEqual(calls, [
    ['open', join(src, 'Demo.ALS'), 'tab'],
    ['review', join(src, 'Windows/Bass.VST3')],
    ['reveal', join(src, 'Windows/Bass.VST3')],
  ])
  await library('clear')
  await assert.rejects(library('open', project.id), /current library/)
  host.pick = async () => [join(src, 'Demo.ALS')]
  const refreshed = await library('files')
  assert.equal(refreshed.items.length, 1)
  assert.notEqual(refreshed.items[0].id, project.id)
})

test('replaced files and linked folders do not inherit a capability', async (t) => {
  const { src, root, library, add, calls } = await fixture(t)
  const target = await add('Sessions/beat.mid')
  const {
    items: [original],
  } = await library('drop', [target])
  await writeFile(target, 'new content')
  for (const operation of ['open', 'reveal']) await assert.rejects(library(operation, original.id), /changed/)
  const {
    items: [updated],
  } = await library('drop', [target])
  assert.notEqual(updated.id, original.id)
  await assert.rejects(library('open', original.id), /current library/)
  await rename(join(src, 'Sessions'), join(root, 'Elsewhere'))
  await assert.rejects(library('open', updated.id), /changed/)
  try {
    await symlink(
      join(root, 'Elsewhere'),
      join(src, 'Sessions'),
      process.platform === 'win32' ? 'junction' : 'dir',
    )
  } catch (error) {
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error
    t.diagnostic(
      'Junction creation is disabled for this Windows account. Already checked deletion and replacement.',
    )
    return
  }
  await assert.rejects(library('open', updated.id), /changed/)
  await library('clear')
  const result = await library('pick')
  assert.equal(result.items.length, 0)
  assert.ok(result.skipped > 0)
  assert.deepEqual(calls, [])
})

test('organize previews categories, excludes packages and plug-ins and never overwrites matching names', async (t) => {
  const { src, host, add, library, out, calls } = await fixture(t)
  const longBuffer = Buffer.alloc(2097297, 97)
  const original = await add('One/Kick.wav', longBuffer)
  await add('Two/Kick.wav', 'two')
  await add('One/Future.als')
  await add('My Project.flp')
  await add('Multi.logicx/Files/geet.mp3')
  await add('Synth.vst3/Contents/Plug.vst3')
  await add('Binary.dll')
  const changed = await add('edited.mid')
  const { items } = await library('pick')
  const ids = items.map((row) => row.id)
  assert.equal(ids.length, 8)
  await assert.rejects(library('organize', [...ids, 'fake']), /current library/)
  let preview
  host.confirm = (...args) => {
    preview = args
    return false
  }
  assert.equal(await library('organize', ids), null)
  assert.match(preview[1], /FL Studio/)
  assert.match(preview[1], /Ableton/)
  assert.match(preview[1], /Audio.*2/)
  assert.deepEqual(await readdir(out), [])
  host.confirm = () => true
  await writeFile(changed, 'file modified after indexing')
  assert.deepEqual(await library('organize', [...ids, ...ids]), { copied: 4, skipped: 3, failed: 1 })
  const dir = calls.at(-1)[1]
  assert.equal(dirname(dir), out)
  assert.equal(await readFile(join(dir, 'Ableton/Future.als'), 'utf8'), 'music')
  assert.equal(await readFile(join(dir, 'FL Studio/My Project.flp'), 'utf8'), 'music')
  const sizes = (
    await Promise.all(
      ['Kick.wav', 'Kick (2).wav'].map(async (name) => (await readFile(join(dir, 'Audio', name))).length),
    )
  ).sort((a, b) => a - b)
  assert.deepEqual(sizes, [3, longBuffer.length])
  assert.deepEqual(await readFile(original), longBuffer)
  assert.equal(await readFile(join(src, 'Two/Kick.wav'), 'utf8'), 'two')
  assert.equal((await library('drop', [out])).items.length, ids.length)
  assert.deepEqual(await library('organize', ids), { copied: 4, skipped: 3, failed: 1 })
  assert.notEqual(calls.at(-1)[1], dir)
})

test('invalid drops and oversize selections are bounded; no executable inspection during discovery', async (t) => {
  const { library, add, host, calls } = await fixture(t)
  assert.ok(pluginRoots().some((path) => /vst3/i.test(path)))
  await assert.rejects(library('drop', Array(5001).fill('not a file')), /5,000/)
  assert.deepEqual((await library('drop', ['../external.wav', '\\\\server\\unc\\sample.wav', '', null])).items, [])
  const bad = await add('bad.dll', 'invalid native module')
  await add('other.mp3')
  await add('a/'.repeat(21) + 'skip.mid')
  const result = await library('pick')
  assert.equal(result.limited, true)
  assert.equal(result.items.length, 2)
  assert.deepEqual(calls, [])
  const selected = result.items.find((row) => row.kind === 'plugin')
  await assert.rejects(library('organize', [selected.id]), /stay in place/)
  await assert.rejects(library('organize', Array(5001).fill(selected.id)), /Choose library/)
  host.review = registerPlugin
  await assert.rejects(library('review', selected.id), /VST/)
  assert.equal(await readFile(bad, 'utf8'), 'invalid native module')
})
