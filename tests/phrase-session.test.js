import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OfflineAudioContext } from 'node-web-audio-api'
import { pack, unpack, packParts } from '../src/files.js'
import { packProject } from '../browser-studio/files-codec.js'
import { project, note, clip, track, normalize } from '../src/music.js'
import { commitPrint, printStore } from '../src/instrument-print.js'
import { makePhrase } from '../src/phrase-model.js'
import { phraseShare, reviewChanges, spokenDirection } from '../src/phrase-draft.js'
import { preparePhrase, auditionPhrase, guideFromClip } from '../src/phrase-project.js'
import { editions, book, reference } from '../src/manual/index.js'

const options = { root: 60, count: 2, bpm: 120, mode: 'mixed', arrange: true }
const phrase = makePhrase({ melody: [note(57, 0, 0.42), note(62, 1, 0.38)] }, options)
const points = [0, 0.25, 0.5]

test('a shared pattern is available only to the opted-in bridge and each edit consumes its version', () => {
  let session = 1,
    ready = true,
    preview
  const bridge = phraseShare({
    bridge: () => session,
    ready: () => ready,
    snapshot: () => ({ phrase, points, options }),
    preview: (next) => {
      preview = next
    },
  })
  const edits = [{ op: 'set', lane: 'events', index: 0, reverse: true }]
  const command = { action: 'voiceSampler', edits }
  assert.equal(bridge.read(), undefined)
  assert.throws(() => bridge.suggest(command))
  bridge.share(true)
  const first = bridge.read()
  assert.deepEqual(Object.keys(first).sort(), ['bass', 'drums', 'events', 'options', 'points', 'token'])
  command.token = first.token
  assert.throws(() => bridge.suggest({ ...command, play: true }))
  assert.throws(() => bridge.suggest({ ...command, edits: [...edits, { op: 'record' }] }))
  assert.equal(preview, undefined)
  ready = false
  assert.equal(bridge.read(), undefined)
  assert.throws(() => bridge.suggest(command))
  ready = true
  bridge.suggest(command)
  assert.equal(preview.events[0].reverse, true)
  assert.equal(phrase.events[0].reverse, false)
  assert.match(reviewChanges(phrase, preview), /1 changed/)
  assert.throws(() => bridge.suggest(command))
  command.token = bridge.read().token
  bridge.rotate()
  assert.throws(() => bridge.suggest(command))
  session = 2
  assert.equal(bridge.read(), undefined)
  bridge.share(true)
  command.token = bridge.read().token
  bridge.share(false)
  assert.throws(() => bridge.suggest(command))
})

function audio(t) {
  const previous = globalThis.OfflineAudioContext
  globalThis.OfflineAudioContext = OfflineAudioContext
  t.after(() => {
    if (previous) globalThis.OfflineAudioContext = previous
    else delete globalThis.OfflineAudioContext
  })
  const ctx = new OfflineAudioContext(2, 44100, 44100)
  const source = ctx.createBuffer(1, 22050, 44100)
  const voice = ctx.createBuffer(2, 48000, 48000)
  for (const buffer of [voice, source]) {
    const data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = 0.25 * Math.sin(i * (buffer === source ? 0.05 : 0.09))
  }
  return { source, voice }
}
test('project guides follow the trimmed window and playback direction without editing the recording', (t) => {
  const { voice } = audio(t)
  const ctx = new OfflineAudioContext(2, 44100, 44100)
  const before = voice.getChannelData(0).slice()
  const copy = guideFromClip(ctx, voice, { offset: 0.25, duration: 1, reversed: true }, 120)
  assert.deepEqual(copy.getChannelData(0), before.slice(12000, 36000).reverse())
  assert.deepEqual(voice.getChannelData(0), before)
  assert.throws(() => guideFromClip(ctx, voice, { offset: 10, duration: 0.05 }, 120))
})

test('spoken directions only reach the desktop speech recognizer as a small mono WAV', async (t) => {
  const { voice } = audio(t)
  const calls = []
  const api = {
    agents: async (op, data) => {
      calls.push(op)
      const wav = new DataView(data.buffer)
      assert.equal(wav.getUint16(22, true), 1)
      assert.equal(wav.getUint32(24, true), 16000)
      assert.equal(data.length, 32044)
      return 'Reverse the last cut'
    },
  }
  const controller = new AbortController()
  assert.equal(await spokenDirection(api, voice, controller.signal), 'Reverse the last cut')
  controller.abort()
  await assert.rejects(spokenDirection(api, voice, controller.signal), { name: 'AbortError' })
  assert.deepEqual(calls, ['speech'])
})

test('voice cut mappings survive edits and project reload, ignoring invalid or unrelated data', () => {
  const p = project()
  const c = clip('MIDI', 4, 2, structuredClone(phrase.events))
  c.voiceMap = { root: 55, edges: [0, 0.25, 1], ignored: 'not musical' }
  c.notes[0].pitch = 69
  c.notes[1].reverse = true
  p.tracks.push(track('Voice cuts', 'piano', 0, [c]))
  const saved = normalize(p).tracks[0].clips[0]
  assert.deepEqual(saved.voiceMap, { root: 55, edges: [0, 0.25, 1] })
  assert.equal(saved.notes[0].pitch, 69)
  assert.equal(saved.notes[1].reverse, true)
  for (const edges of [[0.2, 1], [0, 2, 1], [0, NaN, 1], Array(18).fill(0.1), null]) {
    c.voiceMap.edges = edges
    const bad = normalize(p).tracks[0].clips[0]
    assert.equal(bad.voiceMap, undefined)
    assert.equal(bad.notes[1].slice, undefined)
  }
})

for (const browser of [false, true])
  test(
    (browser ? 'browser' : 'desktop') +
      ' measures and commits a complete group, rolls back a stale draft, and omits unrequested media',
    async (t) => {
      const { source, voice } = audio(t)
      const settings = { mode: 'loop', root: 60, bpm: 120, bits: 24 }
      const controller = new AbortController()
      const signal = controller.signal
      const p = project()
      p.bpm = 120
      const cache = new Map(),
        bank = new Map(),
        tab = { ids: new Set() }
      let size = 0,
        accept = false
      const api = {
        instrumentPrint: printStore({
          owner: () => tab,
          media: bank,
          encode: (bytes) => (browser ? new Blob([bytes]) : Buffer.from(bytes)),
          measure: async (draft, assets) => {
            size = assets.size
            return browser
              ? (await packProject(draft, assets)).bytes
              : packParts(draft, assets).reduce((n, b) => n + b.length, 0)
          },
        }),
      }
      const commit = async (build) => {
        const group = build(4)
        return commitPrint({
          api,
          project: p,
          media: cache,
          ...group,
          check: () => {},
          active: () => accept,
          apply: () => p.tracks.push(...group.additions),
        })
      }
      const args = {
        source,
        points,
        settings,
        phrase,
        guide: voice,
        name: 'Bell',
        project: p,
        signal,
        keepSource: true,
        commit,
      }
      const mix = await auditionPhrase(source, points, settings, phrase, signal)
      assert.ok(mix.getChannelData(0).some((x) => Math.abs(x) > 0.001))
      assert.equal(await preparePhrase(args), false)
      assert.deepEqual([p.tracks.length, size, cache.size, bank.size, tab.ids.size], [0, 3, 0, 0, 0])
      accept = true
      assert.equal(await preparePhrase(args), true)
      assert.deepEqual([p.tracks.length, size, cache.size, bank.size, tab.ids.size], [6, 3, 3, 3, 3])
      assert.deepEqual(
        p.tracks.map((t) => t.mute),
        [true, false, false, true, true, false],
      )
      assert.ok(p.tracks.every((t) => t.clips[0].start === 4))
      if (!browser) {
        const saved = unpack(pack(p, bank))
        assert.equal(saved.media.size, 3)
        assert.deepEqual(saved.project.tracks[0].clips[0].voiceMap, { root: 60, edges: [0, 0.5, 1] })
        assert.ok(saved.project.tracks.every((t) => !t.clips[0].offline))
      }
      assert.equal(await preparePhrase({ ...args, guide: null, keepSource: false, anchor: 0 }), true)
      assert.ok(p.tracks.slice(-4).every((t) => t.clips[0].start === 0))
      assert.deepEqual([p.tracks.length, size, cache.size, bank.size, tab.ids.size], [10, 4, 4, 4, 4])
      controller.abort()
      await assert.rejects(preparePhrase(args), { name: 'AbortError' })
      assert.equal(bank.size, 4)
    },
  )

test('voice sampler help shows only the available connections and dictation per edition', () => {
  for (const edition of editions()) {
    const manual = book(edition)
    const guide = reference(manual, 'voice sampler').topics[0]
    assert.equal(guide.id, 'voice-sampler')
    const agent = manual.guides.find((g) => g.id === 'voice-sampler-agent')
    assert.equal(!!agent, !edition.browser)
    if (agent) assert.equal(agent.steps.join(' ').includes('Dictate'), !!edition.windows)
  }
})
