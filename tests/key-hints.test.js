import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keyHint, macTabAction, setKeyPlatform } from '../src/key-hints.js'

test('the desktop OS selects the shortcut labels for both editions', () => {
  const help = 'Ctrl+K Ctrl+Z Ctrl+Y Ctrl+Shift+M Ctrl + scroll Alt Ctrl+Tab Ctrl+Shift+Tab'
  setKeyPlatform('macOS')
  assert.equal(keyHint(help), 'Cmd+K Cmd+Z Cmd+Shift+Z Cmd+Shift+M Cmd + scroll Option Cmd+Shift+] Cmd+Shift+[')
  assert.equal(keyHint('Ctrl K'), 'Cmd K')
  assert.equal(keyHint('Alto saxophone'), 'Alto saxophone')
  for (const system of ['Windows', 'Linux']) {
    setKeyPlatform(system)
    assert.equal(keyHint(help), help)
  }
})

test('project cycling on Mac avoids the operating system app switcher', () => {
  const next = { code: 'BracketRight', shiftKey: true, metaKey: true }
  setKeyPlatform('macOS')
  assert.equal(macTabAction(next), 'cycle:1')
  assert.equal(macTabAction({ ...next, code: 'BracketLeft' }), 'cycle:-1')
  for (const change of [{ shiftKey: false }, { metaKey: false }, { ctrlKey: true }, { altKey: true }, { code: 'KeyK' }])
    assert.equal(macTabAction({ ...next, ...change }), undefined)
  setKeyPlatform('Linux')
  assert.equal(macTabAction(next), undefined)
})
