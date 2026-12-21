import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile, readFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCircuitFolders, windowsDriveLocations, windowsMachineFolders } from '../src/plugins/circuit-folders.js'

test('Scan drives expands only explicit Windows volume letters to bounded VST roots', () => {
  for (const bad of [null, 'C:', '/', 'Z:\\Music', '\\\\server\\share', 'D:\\..', '\\\\?\\C:\\', 'D:\\\n'])
    assert.deepEqual(windowsDriveLocations(bad), [])
  const roots = windowsDriveLocations('D:\\')
  assert.ok(roots.includes('D:\\Program Files\\Steinberg\\VSTPlugins'))
  assert.ok(roots.includes('D:\\Program Files\\Common Files\\VST3'))
  assert.ok(roots.includes('D:\\Program Files (x86)\\VSTPlugins'))
  assert.ok(roots.includes('D:\\VST2'))
  assert.equal(roots.length, new Set(roots).size)
  assert.ok(roots.length <= 24 && roots.every((p) => /^D:\\.*VST(?:Plugins|2|3)?$/.test(p)))
})

test('machine scan verifies only local folders and never persists them', { skip: process.platform !== 'win32' }, async (t) => {
  const { data } = await fixture(t)
  const root = join(data, 'VST3')
  await mkdir(root)
  await writeFile(join(root, 'inert.vst3'), 'metadata test')
  const found = await windowsMachineFolders(['C:\\', root, root, join(data, 'gone'), '\\\\host\\share'], [])
  assert.deepEqual(found, [root])
  assert.deepEqual(await readdir(data), ['VST3'])
  assert.equal(await readFile(join(root, 'inert.vst3'), 'utf8'), 'metadata test')
})

async function fixture(t) {
  const data = await mkdtemp(join(await realpath(tmpdir()), 'cure8-folders-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  return {
    data,
    db: createCircuitFolders(data),
    file: join(data, 'circuit-folders.json'),
  }
}

test('Circuit remembers a bounded set of local folders, newest selections first, without touching their contents', async (t) => {
  const { data, db, file } = await fixture(t)
  assert.deepEqual(await db.folders(), [])
  assert.deepEqual(await readdir(data), [])
  const dirs = Array.from({ length: 18 }, (_, n) => join(data, "Studio's 節拍 $ " + n))
  for (const dir of dirs) await mkdir(dir)
  const first = await db.add([...dirs, dirs[0]])
  assert.deepEqual(first, dirs.slice(0, 16))
  first.length = 0
  const next = await db.add([dirs[16], dirs[16], dirs[17]])
  assert.deepEqual(next, [dirs[16], dirs[17], ...dirs.slice(0, 14)])
  assert.deepEqual(await createCircuitFolders(data).folders(), next)
  await rm(dirs[17], { recursive: true })
  assert.deepEqual(
    await db.folders(),
    next.filter((p) => p !== dirs[17]),
  )
  assert.deepEqual(await db.clear(), [])
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), [])
  assert.deepEqual(await createCircuitFolders(data).folders(), [])
  assert.deepEqual(await readdir(dirs[16]), [])
})

test('Circuit excludes nonlocal and malformed paths, directory links and linked ancestors', async (t) => {
  const { data, db, file } = await fixture(t)
  const real = join(data, 'real')
  const link = join(data, 'link')
  const nested = join(real, 'VST')
  await mkdir(nested, { recursive: true })
  await symlink(real, link, process.platform === 'win32' ? 'junction' : 'dir')
  const regular = join(data, 'not-a-folder.dll')
  await writeFile(regular, 'fixture')
  const bad = [
    null,
    true,
    {},
    'relative',
    '',
    '\\\\server\\share',
    '//server/share',
    '\\\\?\\D:\\',
    link,
    join(link, 'VST'),
    regular,
    join(data, 'gone'),
    data + '/../',
    real + '\0bad',
  ]
  await assert.rejects(db.add(bad), /No local/)
  await assert.rejects(db.add(real), /Choose local/)
  assert.deepEqual(await db.add([...bad, real]), [real])
  await writeFile(file, JSON.stringify(['/', 'D:\\', nested, ...bad]))
  assert.deepEqual(await db.folders(), [nested])
  await writeFile(file, '{invalid')
  assert.deepEqual(await db.folders(), [])
  assert.deepEqual(await db.add([real]), [real])
})

test('Circuit serializes rapid updates and never follows a folder replaced with a junction', async (t) => {
  const { data, db } = await fixture(t)
  const a = join(data, 'a')
  const b = join(data, 'b')
  await mkdir(a)
  await mkdir(b)
  const first = db.add([a])
  const second = db.add([b])
  assert.deepEqual(await first, [a])
  assert.deepEqual(await second, [b, a])
  await rm(a, { recursive: true })
  await symlink(b, a, process.platform === 'win32' ? 'junction' : 'dir')
  assert.deepEqual(await db.folders(), [b])
  await Promise.all([db.add([b]), db.clear()])
  assert.deepEqual(await db.folders(), [])
})
