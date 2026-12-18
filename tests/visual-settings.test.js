import { test } from 'node:test'
import { pack, unpack } from '../src/files.js'
import assert from 'node:assert/strict'
import { demo, normalize } from '../src/music.js'
import { catalog, stage, stateOf } from '../src/control.js'
import { shortcut } from '../src/shortcuts.js'
import {
  animateLook,
  nextLook,
  readLook,
  validateVisualCommand,
  visualSchema,
} from '../src/visual-settings.js'

const session = () => ({
  p: demo(),
  t: 0,
  c: 0,
  n: -1,
  arm: -1,
  tab: 'Clip',
  score: { page: 0 },
  progression: [],
})

test('legacy projects stay intact and only reusable visual fields survive a project round trip', () => {
  const original = normalize(demo())
  assert.ok(!Object.hasOwn(original, 'visuals'))
  const fields = {
    scene: 'orbit',
    palette: 'ember',
    seed: 946,
    layout: 'fifths',
    motion: false,
    focus: 0,
    source: 'track',
  }
  const raw = {
    ...original,
    visuals: {
      ...fields,
      hold: true,
      expanded: true,
      generate: true,
      script: 'untrusted',
      speed: 20,
      bars: '4',
      x: -1,
      y: NaN,
    },
  }
  const restored = normalize(JSON.parse(JSON.stringify(raw)))
  assert.deepEqual(restored.visuals, { ...readLook(), ...fields })
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(restored))), restored)
  delete restored.visuals
  assert.deepEqual(restored, original)
  assert.equal(raw.visuals.speed, 20)
})

test('generating a look changes the palette, preserves the source and obeys explicit overrides', () => {
  const previous = Object.freeze(readLook({ source: 'track', motion: false, focus: 11, layout: 'both' }))
  for (const sample of [0, 0.43, 0.999999999]) {
    const cmd = Object.freeze({ action: 'visuals', generate: true, scene: 'spectrum', speed: 0 })
    const look = nextLook(previous, cmd, () => sample)
    assert.deepEqual(
      look,
      nextLook(previous, cmd, () => sample),
    )
    assert.notEqual(look.palette, previous.palette)
    assert.equal(look.scene, 'spectrum')
    assert.equal(look.speed, 0)
    for (const field of ['motion', 'focus', 'layout', 'source']) assert.equal(look[field], previous[field])
    assert.doesNotThrow(() => validateVisualCommand(look))
    assert.deepEqual(nextLook(look, { reset: true }), readLook())
  }
})

test('animation follows beats, stays within bounds and leaves saved settings alone', () => {
  for (const pattern of ['spin', 'tide', 'pulse']) {
    const look = Object.freeze(readLook({ pattern, bars: 2, x: 0.98, y: 0.97, glow: 1, intensity: 2 }))
    const at = animateLook(look, 0)
    assert.notDeepEqual(at, animateLook(look, 2.5))
    for (const beat of [0, 0.5, 1, 2.5, 5.5, 7.99]) {
      const first = animateLook(look, beat),
        next = animateLook(look, beat + 8)
      assert.doesNotThrow(() => validateVisualCommand(first))
      for (const field of ['x', 'y', 'glow', 'intensity'])
        assert.ok(Math.abs(first[field] - next[field]) < 1e-8, field)
    }
    for (const steady of [
      { ...look, motion: false },
      { ...look, pattern: 'manual' },
    ]) {
      assert.deepEqual(animateLook(steady, 3), steady)
    }
  }
})

test('the assistant schema and visual controls agree on accepted ranges and types', () => {
  for (const [field, spec] of Object.entries(visualSchema())) {
    const valid = spec.enum ?? (spec.type === 'boolean' ? [false, true] : [spec.minimum, spec.maximum])
    const invalid = spec.enum
      ? ['invalid', null]
      : spec.type === 'boolean'
        ? [1, 'false']
        : [
            spec.minimum - 1,
            spec.maximum + 1,
            NaN,
            Infinity,
            '1',
            ...(spec.type === 'integer' ? [spec.minimum + 0.5] : []),
          ]
    for (const value of valid) assert.doesNotThrow(() => validateVisualCommand({ [field]: value }), field)
    for (const value of invalid) assert.throws(() => validateVisualCommand({ [field]: value }), field)
  }
})

test('visuals stage alongside selection and playback without editing the song', () => {
  const s = session(),
    before = structuredClone(s)
  const cmd = {
    action: 'visuals',
    layout: 'both',
    scene: 'ribbons',
    palette: 'glacier',
    pattern: 'tide',
    bars: 8,
    source: 'track',
    sensitivity: 1.7,
    focus: 7,
    expanded: true,
    settings: false,
    hold: false,
  }
  const play = { action: 'transport', op: 'play' }
  const result = stage(s, { commands: [{ action: 'select', track: 2 }, cmd, play] }, 0)
  assert.ok(catalog.tools.visuals)
  assert.deepEqual(result.tail, [cmd, play])
  assert.equal(result.edited, false)
  assert.equal(result.t, 1)
  assert.equal(result.p, s.p)
  assert.deepEqual(stage(s, { action: 'view', tab: 'Visuals' }, 0).control, {
    action: 'view',
    tab: 'Visuals',
  })
  assert.deepEqual(s, before)
})

test('an invalid visual command rejects the complete batch before music can change', () => {
  const s = session(),
    before = structuredClone(s)
  for (const bad of [
    { focus: 12 },
    { seed: 0 },
    { x: 1.01 },
    { motion: 'no' },
    { source: 'microphone' },
    { bars: 3 },
    { generate: true, reset: true },
    { script: 'run' },
    { scene: 'unknown' },
    { constructor: {} },
  ]) {
    const commands = [
      { action: 'setProject', bpm: 192 },
      { action: 'visuals', ...bad },
    ]
    assert.throws(() => stage(s, { commands }, 0), /Step 2/)
  }
  assert.deepEqual(s, before)
})

test('full and compact assistant state expose a bounded, detached copy of the live settings', () => {
  const s = session()
  s.p.visuals = readLook({ palette: 'silver' })
  assert.equal(stateOf(s, 1, { beat: 0 }).visuals.palette, 'silver')
  const live = readLook({ palette: 'grove', scene: 'orbit', focus: 0 })
  Object.assign(s, {
    visuals: { ...live, privatePath: 'private' },
    visExpanded: true,
    visSettings: false,
    visHold: true,
  })
  for (const compact of [false, true]) {
    const out = stateOf(s, 2, { beat: 5 }, {}, compact)
    assert.deepEqual(out.visuals, { ...live, expanded: true, settings: false, hold: true })
    out.visuals.palette = 'ember'
    assert.equal(s.visuals.palette, 'grove')
    assert.equal(s.p.visuals.palette, 'silver')
  }
})

test('visual shortcuts distinguish the live wheel from the existing theory workspace', () => {
  const s = session()
  for (const [prompt, cmd] of [
    ['Open the visualizer', { action: 'visuals' }],
    ['Show me the visualisations tab.', { action: 'visuals' }],
    ['show me the live circle of fifths', { action: 'visuals', layout: 'fifths' }],
    ['show the animated harmony wheel', { action: 'visuals', layout: 'fifths' }],
    ['show circle of fifths', { action: 'theory' }],
    ['open the piano roll', { action: 'view', tab: 'Clip' }],
  ]) {
    const actual = shortcut(prompt, s.p)
    assert.deepEqual(actual, cmd, prompt)
    assert.equal(stage(s, actual, 0).edited, false)
  }
  assert.equal(shortcut('open the visualizer and mute the drums', s.p), null)
})

test('native projects keep only bounded look settings, including center, motion and the pinned note', () => {
  const p = demo()
  p.visuals = {
    ...readLook({ layout: 'both', motion: false, x: 0.01, y: 0.96, focus: 11, pattern: 'spin', seed: 5559 }),
    script: 'not a field',
    hold: true,
  }
  const data = pack(p, new Map())
  const restored = unpack(data).project
  assert.deepEqual(restored.visuals, readLook(p.visuals))
  assert.deepEqual(restored.tracks, normalize(demo()).tracks)
  assert.equal(Object.hasOwn(unpack(pack(demo(), new Map())).project, 'visuals'), false)
})
