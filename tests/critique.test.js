import test from 'node:test'
import assert from 'node:assert/strict'
import { makeRequest } from '../src/assistant.js'
import { stateOf } from '../src/control.js'
import {
  measure,
  rhythm,
  readBrief,
  comments,
  suggestPart,
  listenContext,
  rememberMeasurement,
  memoryKey,
  recall,
} from '../src/critique.js'
import { excerpt } from '../src/critique-panel.js'
import { starterProject, starters } from '../src/completion-starters.js'
import { normalize, clip, note } from '../src/music.js'

const fixture = (...channels) => ({
  sampleRate: 4,
  numberOfChannels: channels.length,
  length: channels[0].length,
  getChannelData: (i) => channels[i],
})

test('Earliest over and peak use both channels and the absolute song clock', () => {
  const m = measure(fixture([0, 0, -1.5, 0], [0, 1.1, 1, 0]), 120, 8)
  assert.deepEqual(m, {
    fromBeat: 8,
    toBeat: 10,
    peakDbfs: 3.52,
    rmsDbfs: -2.54,
    peakBeat: 9,
    aboveFullScale: 2,
    firstOverBeat: 8.5,
  })
  assert.match(comments(readBrief(), m).join(), /bar 3.*intentional/)
  assert.doesNotMatch(comments(readBrief({ dynamics: 'Intentional distortion' }), m).join(), /Was that/)
  assert.equal(measure(fixture([0, 0]), 90).peakDbfs, null)
  assert.throws(() => measure(fixture([NaN]), 120), /invalid/)
})
test('Actual drum starts describe a short passage and ask about intent', () => {
  const p = starterProject(0, 120)
  const m = { ...rhythm(p, 0, 4), peakDbfs: -7 }
  assert.equal(m.gridPercent, 100)
  assert(m.drumHits >= 8)
  assert.match(comments(readBrief(), m).join(), /pulse intentional/)
  assert.match(comments(readBrief({ timing: 'Loose feel' }), m).join(), /late/)
  assert.match(comments(readBrief({ timing: 'Tight grid' }), m).join(), /tight/)
  assert.match(suggestPart(readBrief(), m), /kick and bass/)
  p.tracks[1].solo = true
  assert.equal(rhythm(p, 0, 4).drumHits, 0)
})
test('Held notes count as an active part without inventing a new onset', () => {
  const p = starterProject(0, 120, false)
  p.tracks[2].clips = [clip('Long', 0, 16, [note(43, 0, 11)])]
  const before = JSON.stringify(p)
  const take = excerpt(p, 2, 8, 16)
  assert.equal(take.pre, 4)
  assert.equal(take.seconds, 10)
  const m = rhythm(take.p, take.pre, 20)
  assert.equal(m.parts, 1)
  assert.equal(m.midiAttacks, 0)
  assert.equal(rhythm(take.p, 7, 20).parts, 0)
  assert.equal(JSON.stringify(p), before)
})
test('Audio trim offsets, reverse and external sidechain stay isolated during analysis', () => {
  const p = starterProject(0, 120)
  Object.assign(p.tracks[1].fx, { compressor: true, sidechain: 4 })
  Object.assign(p.tracks[1].clips[0], { notes: [], audioId: 'x', offset: 0.5 })
  const take = excerpt(p, 1, 8, 4).p
  assert.equal(take.tracks.length, 2)
  assert.equal(take.tracks[0].clips[0].offset, 2.5)
  assert.equal(take.tracks[1].mute, true)
  assert.equal(rhythm(take, 4, 8).drumHits, 0)
  p.tracks[1].clips[0].reversed = true
  assert.equal(excerpt(p, 1, 8, 4).p.tracks[0].clips[0].offset, 0.5)
})
test('Genre and confirmed choices round-trip. Device recall is genre-specific and opt-in', () => {
  for (const [i, s] of starters.entries()) {
    const p = starterProject(i, s.bpm)
    assert.equal(normalize(p).critique.genre, s.name)
  }
  const p = starterProject(0, 120)
  p.critique = {
    genre: 'Ambient',
    timing: 'Tight grid',
    texture: 'wrong',
    intent: 'x'.repeat(900),
    measured: {},
    secret: 'none',
  }
  const saved = normalize(p).critique
  assert.equal(saved.intent.length, 400)
  assert.deepEqual(listenContext(saved).ask, ['dynamics', 'texture'])
  assert(!('measured' in saved || 'secret' in saved))
  const db = { getItem: (k) => (k === memoryKey('Ambient') ? JSON.stringify(saved) : null) }
  assert.equal(recall(db, 'ambient').timing, 'Tight grid')
  assert.equal(recall(db, 'Jazz'), null)
  assert.equal(recall({ getItem: () => '{bad' }, 'Jazz'), null)
  assert.match(listenContext({ genre: 'unknown hybrid' }).reference, /defines/)
  assert.match(listenContext({ genre: 'Experimental' }).reference, /silence/)
})
test('Measurement disclosure is restricted to the analyzed project and revision', () => {
  const p = starterProject(0, 120)
  const state = (revision, project = p) =>
    stateOf({ p: project, t: 1, c: 0, progression: [], score: { page: 0 } }, revision, {
      beat: 0,
      playing: false,
    }).critique
  rememberMeasurement(p, 7, { bpm: 120 })
  assert.equal(state(7).measured.bpm, 120)
  assert.equal(state(8).measured, null)
  assert.equal(state(7, normalize(p)).measured, null)
  assert.equal(JSON.stringify(p).includes('measured'), false)
})
test('Wizard asks local, server and harness models without providing edit tools or project files', () => {
  const critique = {
    ...listenContext({ genre: 'Jazz' }, { peakDbfs: -3 }),
    previous: { question: 'Any ideas?', response: 'What should stand out?' },
  }
  const req = {
    context: { critiqueOnly: true, critique },
    tools: {},
    edit: false,
    prompt: 'Keep the sax solo',
  }
  for (const mode of ['server', 'bundled', 'file', 'harness']) {
    const { body } = makeRequest({ mode, model: 'example' }, req)
    const text = JSON.stringify(body)
    assert.match(text, /Keep the sax/)
    assert.match(text, /What should stand out/)
    assert.match(text, /Separate measurements from taste/)
    assert.doesNotMatch(text, /audioId|tracks":|filePath|data:audio/)
    if (mode === 'harness') {
      assert.equal(body.mode, 'ask')
      assert.deepEqual(body.tools, {})
    } else assert.equal(body.messages[0].role, 'system')
  }
})
