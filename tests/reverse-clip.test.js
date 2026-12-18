import assert from 'node:assert/strict'
import test from 'node:test'
import { clip, normalize, project, setTempo, splitClip, track } from '../src/music.js'
import { pack, unpack } from '../src/files.js'
import { projectEdit } from '../src/edits.js'
import { capture, destination } from '../src/transfers.js'
import { branchProject } from '../src/revisions.js'
import { clipWindow, playbackSource, transcriptionSource, trimAudioTail } from '../src/reverse-clip.js'

function createBuffer(numberOfChannels, length, sampleRate) {
  const channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length))
  return {
    numberOfChannels,
    sampleRate,
    length,
    duration: length / sampleRate,
    getChannelData: (i) => channels[i],
    copyFromChannel(target, channel, at = 0) {
      const data = channels[channel]
      assert(at >= 0 && at < data.length)
      target.set(data.subarray(at, at + target.length))
    },
  }
}
function source(length = 12, rate = 4) {
  const b = createBuffer(2, length, rate)
  for (let i = 0; i < length; i++) {
    b.getChannelData(0)[i] = i + 1
    b.getChannelData(1)[i] = -i - 1
  }
  return b
}

function fixture() {
  const part = { ...clip('Crop', 4, 4), audioId: 'media', offset: 0.5, fadeIn: 0.5, fadeOut: 1 }
  return normalize({
    ...project(),
    bpm: 120,
    tracks: [track('Audio', 'audio', 0, [part]), track('Notes', 'piano', 1, [clip('Key', 0, 8)])],
  })
}

test('reverse only the audio inside the chosen trim, preserve channel order and shared source data', () => {
  const buf = source(),
    c = { offset: 0.5, reversed: true }
  assert.deepEqual(clipWindow(buf, c, 2), { start: 2, end: 10, frames: 8, reversed: true })
  const r = playbackSource({ createBuffer }, buf, c, 2)
  assert.equal(r.lead, 0)
  assert.equal(r.offset, 0)
  assert.deepEqual([...r.buffer.getChannelData(0)], [10, 9, 8, 7, 6, 5, 4, 3])
  assert.deepEqual([...r.buffer.getChannelData(1)], [-10, -9, -8, -7, -6, -5, -4, -3])
  assert.deepEqual([...buf.getChannelData(0)], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  const forward = playbackSource({}, buf, { offset: 0.5 }, 2)
  assert.equal(forward.buffer, buf)
  assert.equal(forward.offset, 0.5)
})

test('seeks, duplicate clips and cuts inside a warm span reuse PCM, a relink has a different source', () => {
  const buf = source(),
    c = { offset: 0.5, reversed: true }
  const first = playbackSource({ createBuffer }, buf, c, 2)
  assert.equal(playbackSource({}, buf, { ...c }, 2).buffer, first.buffer)
  const cropped = playbackSource({}, buf, { ...c, offset: 0.75 }, 1)
  assert.equal(cropped.buffer, first.buffer)
  assert.equal(cropped.offset, 0.75)
  assert.equal(cropped.span, 1)
  const relink = playbackSource({ createBuffer }, source(), c, 2)
  assert.notEqual(first.buffer, relink.buffer)
  assert.equal(playbackSource({ createBuffer }, buf, c, 2.5).buffer.length, 10)
})

test('overhang on a reversed recording leads with silence, with no allocation for missing frames', () => {
  const buf = source(),
    c = { offset: 1, reversed: true }
  const d = playbackSource({ createBuffer }, buf, c, 4)
  assert.equal(d.lead, 2)
  assert.equal(d.buffer.length, 8)
  assert.equal(playbackSource({}, buf, c, 1e6).lead, 999998)
  assert.equal(playbackSource({}, buf, { ...c, offset: 3 }, 20), null)
  const { buffer } = transcriptionSource(buf, c, 4)
  const all = new Float32Array(18)
  all.fill(20)
  for (const at of [0, 6, 12]) buffer.copyFromChannel(all.subarray(at, at + 6), 1, at)
  assert.deepEqual([...all], [0, 0, 0, 0, 0, 0, 0, 0, -12, -11, -10, -9, -8, -7, -6, -5, 0, 0])
})

test('transcription receives reversed chunks in timeline order and never changes decoded media', () => {
  const buf = source(),
    c = { offset: 0.5, reversed: true }
  const { offset, buffer } = transcriptionSource(buf, c, 2)
  assert.equal(offset, 0)
  assert.equal(buffer.numberOfChannels, 2)
  assert.equal(buffer.length, 8)
  const target = new Float32Array(3)
  buffer.copyFromChannel(target, 0, 2)
  assert.deepEqual([...target], [8, 7, 6])
  buffer.copyFromChannel(target, 1, 6)
  assert.deepEqual([...target], [-4, -3, 0])
  assert.equal(buf.getChannelData(0)[2], 3)
  assert.deepEqual(transcriptionSource(buf, { offset: 0.5 }, 2), { buffer: buf, offset: 0.5 })
})

test('reversed split preserves source boundaries and timing even off-grid and at different rates', () => {
  for (const rate of [22050, 44100, 48000, 96000]) {
    const src = { sampleRate: rate, length: rate * 8 }
    for (const bpm of [60, 97.25, 120, 197.02]) {
      const t = fixture().tracks[0],
        c = t.clips[0]
      Object.assign(c, { reversed: true, offset: 29.5 / rate })
      const window = (part) => clipWindow(src, part, (part.duration * 60) / bpm)
      const full = window(c)
      const right = splitClip(t, c, 5.194, bpm)
      const [l, r] = [window(c), window(right)]
      assert.equal(l.end, full.end)
      assert.equal(l.start, r.end)
      assert.equal(r.start, full.start)
      assert.equal(l.frames + r.frames, full.frames)
      assert.ok(l.reversed && r.reversed)
      assert.equal(c.fadeIn, 0.5)
      assert.equal(right.fadeOut, 1)
      assert.equal(right.fadeIn, undefined)
      assert.equal(c.fadeOut, undefined)
    }
  }
})

test('right trim keeps the audible start fixed, and cannot expose data before the file', () => {
  const c = { reversed: true, offset: 0.25 }
  trimAudioTail(c, 4, 3, 120)
  assert.equal(c.offset, 0.75)
  trimAudioTail(c, 3, 4.5, 120)
  assert.equal(c.offset, 0)
  assert.throws(() => trimAudioTail(c, 4.5, 5, 120), /start of the recording/)
  assert.equal(c.offset, 0)
  const plain = { offset: 1 }
  trimAudioTail(plain, 4, 3, 120)
  assert.deepEqual(plain, { offset: 1 })
})

test('setClip reversal stages without side effects and toggles back exactly', () => {
  const p = fixture(),
    snapshot = branchProject(p)
  const change = projectEdit(p, 0, 0, 0, { action: 'setClip', reversed: true })
  assert.deepEqual(p, snapshot)
  change.apply()
  const c = p.tracks[0].clips[0]
  assert.equal(c.reversed, true)
  assert.equal(c.fadeIn, 0.5)
  assert.equal(c.fadeOut, 1)
  assert.deepEqual(normalize(p), p)
  projectEdit(p, 0, 0, 0, { action: 'setClip', reversed: false }).apply()
  assert.deepEqual(p, snapshot)
})

test('a reversed clip keeps its orientation through edits, transfer, tempo changes and save', () => {
  const p = fixture()
  const update = (attrs) => projectEdit(p, 0, 0, 0, { action: 'setClip', ...attrs }).apply()
  update({ reversed: true })
  update({ duration: 3 })
  const c = p.tracks[0].clips[0]
  assert.equal(c.offset, 1)
  update({ offset: 0.25, duration: 4 })
  assert.equal(c.offset, 0.25)
  assert.throws(() => update({ duration: 5 }), /start of the recording/)
  assert.equal(c.duration, 4)
  const dest = { ...project(), bpm: 90 }
  destination(dest, capture(p, 0, 0), 0, 1).apply()
  const pasted = dest.tracks[0].clips[0]
  assert.equal(pasted.duration, 3)
  assert.equal(pasted.reversed, true)
  assert.equal(pasted.offset, 0.25)
  setTempo(dest, 120)
  assert.equal(pasted.duration, 4)
  const before = structuredClone(dest)
  const plan = projectEdit(dest, 0, 0, 3, { action: 'splitClip' })
  assert.deepEqual(dest, before)
  plan.apply()
  const bytes = Buffer.from([36, 2, 3, 4, 0])
  const { project: round, media } = unpack(pack(dest, new Map([['media', bytes]])))
  assert.deepEqual(round, dest)
  assert.equal(media.size, 1)
  assert.deepEqual(media.get('media'), bytes)
  assert.deepEqual(
    round.tracks[0].clips.map((x) => [x.reversed, x.offset]),
    [
      [true, 1.25],
      [true, 0.25],
    ],
  )
})

test('invalid directions, MIDI, unlinked recordings and frozen proxies are rejected', () => {
  const p = fixture()
  const edit = (v, i = 0) => projectEdit(p, i, 0, 0, { action: 'setClip', reversed: v })
  for (const v of ['true', 1, {}, null]) assert.throws(() => edit(v), /true or false/)
  assert.throws(() => edit(true, 1), /linked audio/)
  const lane = p.tracks[0],
    c = lane.clips[0]
  c.offline = true
  assert.throws(() => edit(true), /linked audio/)
  c.offline = false
  lane.frozen = { instrument: 'piano', clips: [clip('Source', 0, 4)] }
  assert.throws(() => edit(true), /Unfreeze/)
  Object.assign(c, { offset: 0, reversed: true })
  assert.throws(() => normalize(p), /Invalid frozen track/)
  c.reversed = 'false'
  p.tracks[1].clips[0].reversed = true
  assert.ok(normalize(p).tracks.every((t) => !t.clips[0].reversed))
})
