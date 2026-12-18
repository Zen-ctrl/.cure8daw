import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm, truncate, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createThemeStore } from '../src/theme-store.js'
import { normalizeTheme } from '../src/theme.js'

const theme = (name) => normalizeTheme({ format: 'cure8theme', version: 1, name })
async function profile(t) {
  const data = await mkdtemp(join(tmpdir(), 'cure8-themes-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  return data
}

test('bundled themes open in numbered order and match their standalone imports', async (t) => {
  const data = await profile(t)
  const folder = fileURLToPath(new URL('../themes/', import.meta.url))
  const files = (await readdir(folder))
    .filter((file) => file.endsWith('.cure8theme'))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  let selected
  const store = createThemeStore({ data, show: () => selected })
  const bundled = await store('bundled', data)
  assert.equal(bundled.length, files.length)
  assert.ok(bundled.some((theme) => theme.background.image.startsWith('data:image/gif;')))
  assert.ok(bundled.some((theme) => theme.background.image.startsWith('data:image/png;')))
  for (const [index, file] of files.entries()) {
    selected = join(folder, file)
    const opened = await store('import')
    assert.deepEqual(opened, bundled[index])
  }
  assert.deepEqual(await readdir(data), [])
})

test('themes persist per profile, upsert by name and keep the active appearance separate', async (t) => {
  const data = await profile(t)
  const store = createThemeStore({ data })
  assert.deepEqual(await store('load'), { active: null, saved: [] })
  const ocean = theme('Ocean')
  const coral = theme('Coral')
  const [first, second] = await Promise.all([
    store('apply', ocean),
    store('apply', coral),
    store('save', theme('OCEAN')),
    store('save', coral),
    store('save', ocean),
  ])
  assert.equal(first, true)
  assert.equal(second, true)
  const reopened = createThemeStore({ data })
  assert.deepEqual(await reopened('active'), coral)
  assert.deepEqual(await reopened('load'), { active: coral, saved: [coral, ocean] })
  assert.deepEqual(await reopened('delete', ' CORAL '), [ocean])
  assert.deepEqual(await store('load'), { active: coral, saved: [ocean] })
  assert.deepEqual(await store('delete', '../active.json'), [ocean])
  assert.deepEqual(await store('active'), coral)
  assert.deepEqual(await createThemeStore({ data: await profile(t) })('load'), { active: null, saved: [] })
})

test('the native dialogs export and import a portable theme with its GIF and no path dependency', async (t) => {
  const data = await profile(t)
  const destination = join(data, 'Time.cure8theme')
  const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
  const original = theme('Time')
  const portable = { ...original, background: { ...original.background, image: gif } }
  let source = destination
  const store = createThemeStore({
    data,
    show: (properties, name, extensions) => {
      assert.deepEqual(properties, ['openFile'])
      assert.deepEqual(extensions, ['cure8theme', 'json'])
      return source
    },
    saveAs: (name, ext) => {
      assert.equal(name, 'Time')
      assert.equal(ext, 'cure8theme')
      return destination
    },
  })
  assert.equal(await store('export', portable), true)
  const text = await readFile(destination, 'utf8')
  assert.deepEqual(JSON.parse(text), portable)
  assert.deepEqual(await store('import'), portable)
  source = join(data, 'Time.JSON')
  await writeFile(source, '\uFEFF' + text)
  assert.deepEqual(await store('import'), portable)
  assert.deepEqual(await store('load'), { active: null, saved: [] })
  await store('save', portable)
  await store('apply', portable)
  assert.deepEqual(await createThemeStore({ data })('load'), { active: portable, saved: [portable] })
})

test('cancel, bad files, invalid actions and non-theme export paths leave user data untouched', async (t) => {
  const data = await profile(t)
  let file
  const store = createThemeStore({ data, show: () => file, saveAs: () => file })
  const safe = theme('Sky')
  await store('apply', safe)
  assert.equal(await store('import'), null)
  assert.equal(await store('export', safe), false)
  file = join(data, 'Mix.cure8')
  await writeFile(file, 'unchanged')
  await assert.rejects(store('export', safe), /extension/)
  await assert.rejects(store('import', file), /Choose/)
  await assert.rejects(store('overwrite', file), /Unknown/)
  assert.equal(await readFile(file, 'utf8'), 'unchanged')
  file = join(data, 'broken.cure8theme')
  await writeFile(file, 'wrong')
  await assert.rejects(store('import'), /JSON/)
  await truncate(file, 12 * 1024 * 1024 + 1)
  await assert.rejects(store('import'), /large/)
  const invalid = { ...safe, version: 999 }
  await writeFile(file, JSON.stringify(invalid))
  await assert.rejects(store('import'))
  await assert.rejects(store('apply', invalid))
  await assert.rejects(store('save', invalid))
  await assert.rejects(store('save', { ...safe, background: { image: 'https://example.org/bg.png' } }))
  assert.deepEqual(await store('load'), { active: safe, saved: [] })
})

test('a damaged active theme or preset does not block startup or obscure healthy entries', async (t) => {
  const data = await profile(t)
  const store = createThemeStore({ data })
  await store('save', theme('Winter'))
  const folder = join(data, 'Themes')
  const [preset] = await readdir(folder)
  assert.match(preset, /^theme-[a-f0-9]{64}\.json$/)
  const other = theme('Spring')
  await store('save', other)
  await writeFile(join(folder, preset), '{')
  await writeFile(join(folder, 'active.json'), 'corrupt')
  assert.equal(await store('active'), null)
  assert.deepEqual(await store('load'), { active: null, saved: [other] })
  await store('apply', other)
  assert.deepEqual(await store('active'), other)
})
