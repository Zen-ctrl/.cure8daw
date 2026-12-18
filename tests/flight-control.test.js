import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shortcut } from '../src/shortcuts.js'
import { stage } from '../src/control.js'
import { readLook, nextLook, visualSchema } from '../src/visual-settings.js'
import { demo } from '../src/music.js'

test('world flight persists only bounded parameters, and never repeats a seed when regenerated', () => {
  const look = readLook({ scene: 'world', seed: 99999, layout: 'scene', map: 'secret' })
  assert.equal(look.scene, 'world')
  assert.equal(look.map, undefined)
  assert.deepEqual(readLook(JSON.parse(JSON.stringify(look))), look)
  for (const rand of [0, 0.003, 0.5, 0.99999999]) {
    const next = nextLook(look, { generate: true }, () => rand)
    assert.equal(next.scene, 'world')
    assert.notEqual(next.palette, look.palette)
    assert.ok(next.seed >= 1 && next.seed < 99999)
  }
  assert.throws(() => nextLook(look, { scene: 'world', seed: 0 }))
  assert.ok(visualSchema().scene.enum.includes('world'))
})

test('local commands support flight, scale lock, clip reversal and reverse playback', () => {
  const p = demo()
  for (const [text, expected] of [
    ['Open the 3D world flight', { action: 'visuals', scene: 'world', layout: 'scene' }],
    ['Play the song backwards', { action: 'transport', op: 'backward' }],
    ['Turn on scale lock', { action: 'view', snap: true }],
    ['Reverse the selected audio clip', { action: 'setClip', reversed: true }],
  ])
    assert.deepEqual(shortcut(text, p), expected)
  const state = { p, t: 0, c: 0, n: -1, arm: 1, score: { page: 0 }, progression: [], tab: 'Clip' }
  const look = { action: 'visuals', scene: 'world', layout: 'both', palette: 'orchid', seed: 7824 }
  assert.doesNotThrow(() =>
    stage(
      state,
      {
        commands: [look, { action: 'view', rollZoom: 12, zoom: 16 }, { action: 'transport', op: 'backward' }],
      },
      0,
    ),
  )
  assert.throws(() => stage(state, { commands: [{ ...look, seed: -4 }] }, 0))
  assert.throws(() => stage(state, { commands: [{ action: 'setClip', reversed: true }] }, 0))
})
