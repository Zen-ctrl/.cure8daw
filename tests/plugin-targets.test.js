import test from 'node:test'
import assert from 'node:assert/strict'
import { clip, note, track } from '../src/music.js'
import { branchProject } from '../src/revisions.js'
import { selectStem } from '../src/dynamics.js'
import {
  bindTargets,
  pluginTargets,
  renderSource,
  targetFields,
  alignDetector,
} from '../src/plugins/targets.js'
import { auditionPhrase } from '../src/plugins/circuit.js'
import { pluginNotes } from '../src/plugins/vx.js'

function project() {
  const first = clip('Intro', 0, 4, [note(55, 0, 1)])
  const end = clip('Drop <solo>', 128, 2, [note(72, 1, 8), note(22, 2, 1)])
  const sample = { ...clip('Vocal', 16, 8), audioId: 'vox', offset: 4, reversed: true }
  return {
    bpm: 120,
    tracks: [
      track('Keys & <bells>', 'piano', 0, [first, clip('Empty', 4, 4), end]),
      track('Mic', 'audio', 1, [sample]),
      track('Empty', 'piano', 2, [clip('Silent', 0, 4, [note(60, 0, 1, 0), note(64, 4, 1)])]),
      track('Bass', 'bass', 3, [clip('Bass line', 2, 1, [note(40, 0, 1)])]),
      { ...track('Frozen print', 'audio', 4, [sample]), frozen: true },
      track('Missing', 'audio', 5, [{ ...sample, offline: true }]),
    ],
  }
}

// Test the actual select handlers, with inert DOM fields and no audio device.
function panel() {
  const makeSelect = () => ({
    ownerDocument: { createElement: () => ({}) },
    replaceChildren(...options) {
      this.options = options
    },
    append(option) {
      this.options.push(option)
    },
    choose(value) {
      assert.ok(!this.disabled)
      assert.ok(this.options.some((o) => o.value === value && !o.disabled))
      this.value = value
      this.onchange()
    },
  })
  const track = makeSelect()
  const clip = makeSelect()
  const hint = {}
  const buttons = [{}, {}]
  const root = {
    querySelector: (name) => ({ '#ctTrack': track, '#ctClip': clip, '#ctTargetHint': hint })[name],
    querySelectorAll: (query) => {
      assert.equal(query, '[data-do^="freeze"]')
      return buttons
    },
  }
  const calls = []
  return { root, track, clip, hint, buttons, calls, change: (...args) => calls.push(args) }
}

test('generic and Circuit source controls keep project indices and reset the clip when changing tracks', () => {
  const { tracks } = project()
  const targets = pluginTargets(tracks, true)
  assert.deepEqual(
    targets.map((t) => t.index),
    [0, 3],
  )
  const { root, track, clip, hint, buttons, calls, change } = panel()
  const read = bindTargets(root, targets, 1, true, change)
  assert.equal(track.value, '')
  assert.equal(clip.disabled, true)
  assert.ok(buttons.every((b) => b.disabled))
  assert.match(hint.textContent, /Choose a MIDI source/)
  assert.deepEqual(calls, [])
  assert.equal(track.options[1].textContent, '1 · Keys & <bells>')
  track.choose('0')
  assert.deepEqual(
    clip.options.map((o) => o.value),
    ['', '0', '2'],
  )
  assert.equal(clip.options[2].textContent, '3 · Drop <solo> · Beat 129')
  assert.ok(buttons.every((b) => !b.disabled))
  assert.deepEqual(read(), { index: 0, clipIndex: null })
  clip.choose('0')
  assert.deepEqual(read(), { index: 0, clipIndex: 0 })
  clip.choose('2')
  assert.equal(read().clipIndex, 2)
  assert.match(hint.textContent, /keeps its mute/)
  track.choose('3')
  assert.deepEqual(read(), { index: 3, clipIndex: null })
  assert.deepEqual(
    clip.options.map((o) => o.value),
    ['', '0'],
  )
  assert.match(hint.textContent, /mutes the original/)
  assert.deepEqual(calls, [
    [0, null],
    [0, 0],
    [0, 2],
    [3, null],
  ])
})

test('no valid source leaves both render routes disabled and explains the next step', () => {
  for (const instrument of [true, false]) {
    const { root, track, clip, hint, buttons, change } = panel()
    const read = bindTargets(root, [], 0, instrument, change)
    assert.match(targetFields(instrument), instrument ? /MIDI source/ : /Effect source/)
    assert.ok(track.disabled && clip.disabled && buttons.every((b) => b.disabled))
    assert.match(hint.textContent, instrument ? /unfreeze/ : /relink/)
    assert.deepEqual(read(), { index: null, clipIndex: null })
  }
})

test('audition and print the same chosen MIDI clip, rebase late notes and preserve original timing', () => {
  const { tracks } = project()
  const before = structuredClone(tracks)
  const part = renderSource(tracks[0], 2, true)
  assert.equal(part.clips[0].start, 0)
  const notes = pluginNotes(part)
  assert.deepEqual(notes, [note(72, 1, 1)])
  assert.deepEqual(auditionPhrase(notes, 120).notes, [note(72, 0, 1)])
  assert.equal(pluginNotes(renderSource(tracks[0], null, true)).at(-1).start, 129)
  assert.deepEqual(tracks, before)
  for (const bad of [1, 3, 1.5, '0', -1]) assert.throws(() => renderSource(tracks[0], bad, true), /clip/)
  assert.throws(() => renderSource(undefined, 0, true), /source/)
  assert.throws(() => renderSource(tracks[1], 0, true), /clip/)
  assert.throws(() => renderSource(tracks[2], null, true), /audible MIDI/)
  assert.throws(() => renderSource(tracks[4], 0, true), /Unfreeze/)
})

test('effect sources include audio, MIDI and frozen tracks. Preserve the sample trim and direction', () => {
  const { tracks } = project()
  const targets = pluginTargets(tracks, false)
  assert.deepEqual(
    targets.map((t) => t.index),
    [0, 1, 3, 4],
  )
  const { root, track, clip, change } = panel()
  const read = bindTargets(root, targets, 1, false, change)
  assert.equal(track.value, '1')
  clip.choose('0')
  assert.deepEqual(read(), { index: 1, clipIndex: 0 })
  const source = renderSource(tracks[1], 0, false)
  assert.deepEqual(source.clips, [{ ...tracks[1].clips[0], start: 0 }])
  assert.equal(tracks[1].clips[0].start, 16)
  assert.throws(() => renderSource(tracks[5], 0, false), /clip/)
  tracks[1].volume = -60
  assert.throws(() => renderSource(tracks[1], 0, false), /volume/)
})

test('a clip-only effect print keeps the sidechain in sync and leaves the source project untouched', () => {
  const original = project()
  Object.assign(original.tracks[1].fx, { compressor: true, sidechain: 1 })
  const key = original.tracks[0]
  key.clips.push(
    clip('Crossing', 15, 5, [note(52, 0, 2)]),
    { ...clip('Mic', 14, 5), audioId: 'guide', offset: 5 },
    clip('After', 17, 2, [note(62, 0, 2)]),
  )
  const before = structuredClone(original)
  const copy = branchProject(original)
  copy.tracks[1] = renderSource(copy.tracks[1], 0, false)
  alignDetector(copy, 1, 16)
  selectStem(copy, 1)
  assert.equal(copy.tracks[1].mute, true)
  assert.equal(copy.tracks[0].fx.sidechain, 2)
  const clips = copy.tracks[1].clips
  assert.deepEqual(
    clips.map((c) => c.start),
    [0, 0, 1],
  )
  assert.equal(clips[0].notes[0].duration, 1)
  assert.equal(clips[1].offset, 6)
  assert.deepEqual(original, before)
})
