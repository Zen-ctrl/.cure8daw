import assert from 'node:assert/strict'
import { test } from 'node:test'
import { audioDuration, freeze, renderWav, transcribeAudio } from '../src/cli/audio.js'
import { pack, unpack } from '../src/files.js'
import { clip, note, project, track, thawTrack } from '../src/music.js'
import { audio, media as liveMedia, wav } from '../src/sound.js'

function keys() {
  const song = project()
  song.bpm = 120
  song.tracks.push(
    track('Keys', 'piano', 0, [clip('A', 0, 4, [note(69, 0, 1)])]),
    track('Kick', 'drums', 1, [clip('Beat', 0, 4, [note(36, 0, 0.25)])]),
  )
  return song
}

// Independent of the native decoder, including a non-default sample rate.
function tone(hz = 440) {
  const sampleRate = 22050
  const data = Float32Array.from(
    { length: sampleRate },
    (_, n) => 0.4 * Math.sin((2 * Math.PI * hz * n) / sampleRate),
  )
  return Buffer.from(
    wav({ length: data.length, numberOfChannels: 1, sampleRate, getChannelData: () => data }),
  )
}

function recording() {
  const song = project()
  song.bpm = 120
  const c = { ...clip('Recording', 0, 1), offset: 0.125, audioId: 'take' }
  song.tracks.push(track('Mic', 'audio', 0, [c]))
  return song
}

function assertPcm(bytes, seconds) {
  assert.ok(Buffer.isBuffer(bytes))
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF')
  assert.equal(bytes.toString('ascii', 8, 16), 'WAVEfmt ')
  assert.equal(bytes.readUInt16LE(20), 1)
  assert.equal(bytes.readUInt16LE(22), 2)
  assert.equal(bytes.readUInt32LE(24), 44100)
  assert.equal(bytes.readUInt16LE(34), 16)
  assert.equal(bytes.length, 44 + 4 * Math.ceil(44100 * seconds))
  assert.equal(bytes.readUInt32LE(40), bytes.length - 44)
  assert.ok(bytes.subarray(44).some((b) => b !== 0))
}

test('the headless mix is deterministic stereo PCM and never starts live audio', async () => {
  const p = keys()
  p.tracks[0].fx.drive = 0.3
  p.tracks[0].fx.delay = 0.25
  p.tracks[0].clips[0].fadeIn = 0.125
  const before = structuredClone(p)
  const options = { seconds: 0.75 }
  const a = await renderWav(p, new Map(), options)
  assertPcm(a, options.seconds)
  assert.deepEqual(await renderWav(p, new Map(), options), a)
  assert.deepEqual(p, before)
  assert.equal(audio.ctx, null)
  assert.equal(globalThis.OfflineAudioContext, undefined)
})

test('track numbers are one-based and stems share the mix timeline regardless of mute or solo', async () => {
  const p = keys()
  p.tracks[0].solo = true
  p.tracks[0].clips.push(clip('Later', 16, 4, [note(72, 0, 1)]))
  p.tracks[1].mute = true
  const stem = await renderWav(p, new Map(), { track: 2, seconds: 20 })
  assertPcm(stem, 12.5)
  assert.equal(p.tracks[1].mute, true)
  assert.equal(p.tracks[0].solo, true)
  assert.notDeepEqual(await renderWav(p), stem)
  p.tracks[0].solo = false
  p.tracks[0].mute = true
  p.tracks[1].mute = false
  assert.deepEqual(await renderWav(p), stem)
})

test('embedded WAV slices, trims and concurrent banks stay isolated from playback', async () => {
  const song = recording()
  const { project: p, media } = unpack(pack(song, new Map([['take', tone()]])))
  const before = Buffer.from(media.get('take'))
  const other = new Map([['take', tone(220)]])
  const args = { seconds: 0.5 }
  const [a, b] = await Promise.all([renderWav(p, media, args), renderWav(p, other, args)])
  assertPcm(a, 0.5)
  assertPcm(b, 0.5)
  assert.notDeepEqual(a, b)
  assert.deepEqual(a, await renderWav(p, media, args))
  p.tracks[0].clips[0].reversed = true
  const reversed = await renderWav(p, media, args)
  assertPcm(reversed, 0.5)
  assert.notDeepEqual(a, reversed)
  assert.deepEqual(before, media.get('take'))
  assert.equal(await audioDuration(media.get('take')), 1)
  assert.equal(liveMedia.size, 0)
})

test('freeze creates an embedded mono float recording and preserves the original MIDI', async () => {
  const p = keys()
  const before = structuredClone(p)
  const bank = new Map()
  const copy = await freeze(p, 0, bank)
  assert.deepEqual(p, before)
  const lane = copy.tracks[0]
  assert.deepEqual(lane.frozen.clips, p.tracks[0].clips)
  assert.equal(bank.size, 1)
  const bytes = bank.get(lane.clips[0].audioId)
  assert.equal(bytes.readUInt16LE(20), 3)
  assert.equal(bytes.readUInt16LE(22), 1)
  const { project: restored, media } = unpack(pack(copy, bank))
  assertPcm(await renderWav(restored, media, { track: 1, seconds: 0.5 }), 0.5)
  assert.deepEqual(thawTrack(lane).clips, p.tracks[0].clips)
  await assert.rejects(freeze(copy, 0, bank), /MIDI/)
  assert.equal(bank.size, 1)
})

test('the desktop detector transcribes a local A4 recording into beat-aligned notes', async () => {
  const result = await transcribeAudio(tone(), { bpm: 120, grid: 0.25 })
  assert.equal(result.mode, 'melody')
  assert.equal(result.duration, 2)
  assert.equal(result.notes[0].pitch, 69)
  assert.equal(result.notes[0].start, 0)
  await assert.rejects(transcribeAudio(tone(), { bpm: 120, mode: 'other' }), /melody/)
  await assert.rejects(transcribeAudio(tone(0), { bpm: 120 }), /No notes/)
})

test('rejects bad durations, unsupported media and missing references without reading any path', async () => {
  const p = recording()
  const bank = new Map()
  for (const seconds of [0, -1, 1e-10, 1801, Infinity, NaN, '1'])
    await assert.rejects(renderWav(p, bank, { seconds }), /duration/)
  for (const track of [0, -1, 2, 1.5, '1', Infinity])
    await assert.rejects(renderWav(p, bank, { track }), /track/)
  await assert.rejects(renderWav(p, bank), /Missing embedded/)
  const c = p.tracks[0].clips[0]
  delete c.audioId
  await assert.rejects(renderWav(p, bank), /Missing embedded/)
  c.audioPath = './package.json'
  await assert.rejects(renderWav(p, bank), /Missing embedded/)
  await assert.rejects(audioDuration('file:///package.json'), /audio bytes/)
  await assert.rejects(audioDuration(Buffer.from('not a recording')), /Unsupported/)
  await assert.rejects(audioDuration(tone().subarray(0, 70)), /Truncated WAV/)
  const unsupported = tone()
  unsupported.writeUInt16LE(7, 20)
  await assert.rejects(audioDuration(unsupported), /Unsupported WAV/)
  bank.set('take', Buffer.from('bad'))
  await assert.rejects(renderWav(recording(), bank), /Unsupported/)
  p.bpm = Infinity
  await assert.rejects(renderWav(p, bank), /tempo/)
  const two = keys()
  two.tracks.push(recording().tracks[0])
  assertPcm(await renderWav(two, bank, { track: 1, seconds: 0.25 }), 0.25)
})
