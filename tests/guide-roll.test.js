import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rollGuide, updateGuidePitch } from '../src/guide-roll.js'
import { scales } from '../src/music.js'

const piano = { instrument: 'piano' }
const C = { root: 0, scale: 'Major' }

test('Piano roll marks tonic and outside notes without changing pitches or snap', () => {
  const p = Object.freeze({ ...C, snap: false })
  const clip = Object.freeze({ notes: Object.freeze([Object.freeze({ pitch: 61 })]) })
  const guide = rollGuide(p, piano, clip)
  assert.equal(guide.length, 128)
  assert.equal(guide[60].mark, 'aid-tonic')
  assert.equal(guide[61].mark, 'aid-outside')
  assert.equal(guide[67].mark, '')
  assert.equal(guide[67].degree, 5)
  assert.equal(rollGuide({ root: 6, scale: 'Major' }, piano, clip)[65].name, 'E♯4')
  assert.equal(rollGuide({ root: 1, scale: 'Harmonic minor' }, piano, clip)[60].name, 'B♯3')
})

test('Guides use the selected scale at every octave, including the ends of the keyboard', () => {
  for (const [scale, steps] of Object.entries(scales)) {
    const root = 10
    const guide = rollGuide({ root, scale }, piano, {})
    for (const [pitch, tone] of guide.entries()) {
      assert.equal(tone.degree, 1 + steps.indexOf((pitch + 12 - root) % 12))
      assert.ok(tone.name && !tone.name.includes('NaN'))
    }
  }
})

test('Audio, frozen, and drum clips do not receive pitched markers', () => {
  for (const t of [{ instrument: 'audio' }, { instrument: 'drums' }, { ...piano, frozen: {} }])
    assert.equal(rollGuide(C, t, {}), null)
  for (const clip of [{ audioId: 'sample' }, { audioPath: 'file.wav' }, { offline: true }])
    assert.equal(rollGuide(C, piano, clip), null)
})

test('Live drag replaces pitch cues without disturbing selection, ghosts or silent notes', () => {
  const grid = { pitchGuide: rollGuide(C, piano, {}) }
  const classes = new Set(['sel'])
  const element = {
    closest: () => grid,
    classList: {
      contains: (name) => classes.has(name),
      toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
    },
  }
  updateGuidePitch(element, 60, 1)
  assert.deepEqual([...classes], ['sel', 'aid-tonic'])
  updateGuidePitch(element, 61, 0.5)
  assert.deepEqual([...classes], ['sel', 'aid-outside'])
  assert.match(element.title, /Outside scale · 64/)
  updateGuidePitch(element, 64, 0.5)
  assert.deepEqual([...classes], ['sel'])
  updateGuidePitch(element, 61, 0)
  assert.deepEqual([...classes], ['sel'])
  classes.add('ghost')
  updateGuidePitch(element, 61, 1)
  assert.deepEqual([...classes], ['sel', 'ghost'])
})
