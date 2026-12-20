import test from 'node:test'
import assert from 'node:assert/strict'
import { dictionary, languages } from '../src/locale-data.js'
import { setLocale, translate, languageControl } from '../src/locale.js'

test('Each shipped language has a nonempty entry for every catalog label', () => {
  const keys = new Set()
  for (const row of dictionary.trim().split('\n')) {
    const words = row.split('|')
    assert.equal(words.length, Object.keys(languages).length, words[0])
    assert(
      words.every((s) => s.trim() === s && s.length > 0),
      words[0],
    )
    assert(!keys.has(words[0]), 'Duplicate translation for ' + words[0])
    keys.add(words[0])
  }
  for (const label of [
    'Accept',
    'Genre starters',
    'Music suggestions',
    'Guided lessons',
    'Undo steps',
    'Render options',
    'Recording input',
    'History settings',
    'Restore defaults',
    'Language',
    'Reset settings',
  ]) {
    assert(keys.has(label), label)
  }
})

test('Unknown settings fall back to English and do not interpolate selector markup', () => {
  for (const code of ['__proto__', null, '<img src=x>', ['fr'], 'constructor', undefined]) {
    setLocale(code)
    assert.equal(translate('New track'), 'New track')
    assert.match(languageControl(), /<option value="en" selected>English/)
  }
  for (const [code, language] of Object.entries(languages)) {
    setLocale(code)
    assert(languageControl().includes('<option value="' + code + '" selected>' + language))
    assert.equal(languageControl().match(/ selected/g).length, 1)
  }
})

test('Shortcuts, values and punctuation are preserved when switching languages', () => {
  setLocale('es')
  assert.equal(translate('Undo · Ctrl+Z'), 'Deshacer · Ctrl+Z')
  assert.equal(translate('  Save as…   Cmd+Shift+S'), '  Guardar como…   Cmd+Shift+S')
  assert.equal(translate('Memory per project (MB)'), 'Memoria por proyecto (MB)')
  assert.equal(translate('C♯ minor'), 'C♯ Menor')
  assert.equal(translate('13 undo · 2 redo'), '13 Deshacer · 2 Rehacer')
  assert.equal(translate('WAV  ·  4:30  ·  24 MB'), 'WAV  ·  4:30  ·  24 MB')
  assert.equal(translate('A file named Save'), 'A file named Save')
  setLocale('zh')
  assert.equal(translate('Render options'), '渲染选项')
  setLocale('ja')
  assert.equal(translate('New project'), '新規プロジェクト')
  setLocale('en')
  assert.equal(translate('Undo · Ctrl+Z'), 'Undo · Ctrl+Z')
})
