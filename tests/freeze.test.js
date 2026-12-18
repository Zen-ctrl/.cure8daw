import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Probe } from '../examples/audio-benchmark.mjs'
import { clip, note, project, track, normalize, bars, setTempo } from '../src/music.js'
import { freezeTrack, thawTrack } from '../src/freeze.js'
import { media, events, render } from '../src/sound.js'
import { exportMidi } from '../src/imports/midi.js'
import { pack, unpack } from '../src/files.js'
import { capture, destination } from '../src/transfers.js'
import { projectEdit } from '../src/edits.js'
import { plan } from '../src/plans.js'
import { branchProject, writableNote } from '../src/revisions.js'

function fixture(t, kind = 'lead') {
  const p = project()
  p.bpm = 120
  p.master = -13
  const lane = track('Warm lead', kind, 0, [
    clip('Outro', 12, 4, [note(60, 3.2, 1, 0.8), note(55, 4, 1)]),
    clip('Intro', 4, 4, [note(44, 0, 0.5), note(38, 0.25, 0.75, 0)]),
  ])
  lane.pan = 0.7
  lane.volume = -16
  lane.fx.drive = 0.3
  p.tracks.push(lane)
  const bank = new Map()
  const stash = async (bytes) => {
    bank.set('render', Buffer.from(bytes))
    return 'render'
  }
  // Observe actual scheduled sources and simulate the offline renderer's mono
  // output. Electron's self-test exercises real Web Audio rendering and decode.
  globalThis.OfflineAudioContext = class extends Probe {
    constructor(...args) {
      super(...args)
      this.capture = true
      this.channels = args[0]
    }
    async startRendering() {
      const out = this.createBuffer(this.channels, this.length, this.sampleRate)
      out.getChannelData(0).set([1.25, -1.5, 0.0625])
      return out
    }
  }
  t.after(() => {
    delete globalThis.OfflineAudioContext
    media.clear()
  })
  const freeze = async () => {
    const result = await freezeTrack(p, 0, stash, 8000)
    p.tracks[0] = result.track
    media.set('render', result.buffer)
    return result
  }
  return { p, lane, freeze, bank, stash }
}

test('freeze uses one dry voice bus, preserves headroom and schedules the release without adding a bar', async (t) => {
  const { p, lane, freeze, bank } = fixture(t)
  const original = structuredClone(lane)
  const { track: proxy, buffer } = await freeze()
  assert.deepEqual(lane, original)
  const ctx = Probe.offline
  assert.equal(ctx.channels, 1)
  assert.deepEqual(
    ctx.scheduled.map((v) => v.when),
    [5.6, 0],
  )
  assert.equal(ctx.scheduled[0].target.target, ctx.destination)
  assert.ok(Math.abs(ctx.scheduled[0].stopAt - (6 + lane.fx.release / 1000 + 0.005)) < 1e-8)
  const wave = bank.get('render')
  assert.equal(wave.toString('ascii', 0, 4), 'RIFF')
  assert.equal(wave.readUInt32LE(4) + 8, wave.length)
  assert.equal(wave.readUInt16LE(20), 3)
  assert.equal(wave.readUInt16LE(22), 1)
  assert.equal(wave.readUInt32LE(24), 8000)
  assert.equal(wave.readUInt32LE(44), buffer.length)
  assert.equal(wave.readUInt32LE(52), 4 * buffer.length)
  assert.equal(wave.readFloatLE(56), 1.25)
  assert.equal(wave.readFloatLE(60), -1.5)
  assert.equal(proxy.clips.length, 1)
  assert.equal(proxy.clips[0].start, 4)
  assert.equal(proxy.clips[0].duration, 12)
  assert.equal(bars(p), 4)
  assert.equal(events(p).length, 1)
  assert.equal(events(p)[0].duration, buffer.duration * 2)
  assert.ok(events(p)[0].duration > 12)
  await render(p, 8000)
  const [src] = Probe.offline.scheduled
  assert.equal(Probe.offline.scheduled.length, 1)
  assert.equal(src.buffer, buffer)
  assert.equal(src.when, 2)
  assert.equal(src.target.gain.events.length, 0)
  assert.deepEqual(thawTrack(proxy), original)
})
test('mute and solo survive save and reopen with exact MIDI, drum channel and revisions', async (t) => {
  const { p, lane, freeze, bank } = fixture(t, 'drums')
  lane.mute = true
  lane.solo = true
  const original = structuredClone(p)
  const midi = exportMidi(p)
  await freeze()
  const restored = unpack(pack(p, bank))
  assert.deepEqual(restored.project, p)
  assert.deepEqual(restored.media, bank)
  assert.deepEqual(exportMidi(restored.project), midi)
  const frozen = restored.project.tracks[0]
  assert.deepEqual(thawTrack(frozen), original.tracks[0])
  frozen.pan = -0.6
  frozen.fx.reverb = 0.5
  const thawed = thawTrack(frozen)
  assert.equal(thawed.pan, -0.6)
  assert.equal(thawed.fx.reverb, 0.5)
  writableNote(thawed.clips[0], 0).pitch = 36
  assert.equal(thawTrack(frozen).clips[0].notes[0].pitch, 60)
})
test('tempo changes thaw to MIDI, transfers preserve source positions and avoid overwriting frozen clips', async (t) => {
  const { p, lane, freeze } = fixture(t)
  await freeze()
  const item = capture(p, 0, 0)
  assert.deepEqual(item.keys, [])
  const target = project()
  destination(target, item, 0, 12).apply()
  assert.deepEqual(
    target.tracks[0].clips.map((c) => c.start),
    [20, 12],
  )
  const asset = project()
  asset.tracks = [track('WAV', 'audio', 0, [{ ...clip('Take', 0, 2), audioId: 'recording' }])]
  assert.ok(destination(p, capture(asset, 0, 0), 0, 24).fresh)
  const before = branchProject(p)
  setTempo(p, 120)
  assert.ok(p.tracks[0].frozen)
  setTempo(p, 90)
  assert.deepEqual(p.tracks[0], lane)
  assert.ok(before.tracks[0].frozen)
})
test('reject accidental overwrite of the proxy or hidden source, keep the mixer editable', async (t) => {
  const { p, freeze } = fixture(t)
  await freeze()
  for (const c of [
    { action: 'setTrack', instrument: 'pad' },
    { action: 'setTrack', fx: { attack: 22 } },
    { action: 'addClip', notes: [] },
    { action: 'setClip', start: 20 },
    { action: 'removeClip' },
    { action: 'progression', degrees: [1, 4], track: 1 },
  ])
    assert.throws(() => projectEdit(p, 0, 0, 0, c), /Unfreeze/)
  for (const action of ['duplicate', 'move'])
    assert.throws(() => plan(p, 0, 0, 0, { action, value: 1 }), /Unfreeze/)
  projectEdit(p, 0, 0, 0, { action: 'setTrack', fx: { cutoff: 800 }, volume: -8 }).apply()
  assert.equal(thawTrack(p.tracks[0]).fx.cutoff, 800)
  assert.equal(thawTrack(p.tracks[0]).volume, -8)
  const source = p.tracks[0].frozen
  source.frozen = { clips: [] }
  assert.throws(() => normalize(p), /Invalid frozen/)
  delete source.frozen
  source.clips[0].audioId = 'hidden'
  assert.throws(() => normalize(p), /MIDI freeze/)
})
test('bad and failed freezes never commit an edit or leave a partial audio entry', async (t) => {
  const { p, lane, stash, bank } = fixture(t)
  const before = structuredClone(p)
  await assert.rejects(
    freezeTrack(
      p,
      0,
      () => {
        throw Error('no space')
      },
      8000,
    ),
    /no space/,
  )
  assert.deepEqual(p, before)
  await assert.rejects(freezeTrack(p, 0, stash, 0), /rate/)
  lane.clips[0].start = 10000
  await assert.rejects(freezeTrack(p, 0, stash), /shorter/)
  lane.clips = [clip('Empty', 0, 4)]
  await assert.rejects(freezeTrack(p, 0, stash), /audible/)
  lane.clips[0].offline = true
  await assert.rejects(freezeTrack(p, 0, stash), /MIDI instrument/)
  assert.equal(bank.size, 0)
  assert.throws(() => thawTrack(lane), /frozen/)
})
