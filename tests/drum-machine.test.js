import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OfflineAudioContext } from 'node-web-audio-api'
import { clip, note, project, track, normalize } from '../src/music.js'
import { pads, drumBar, setHit, mergeDrumBars, repeatBar, kitHit, drumPrint } from '../src/drum-machine.js'

test('Editing a single pad preserves the original clip, flams, other bars and unlisted MIDI pitches', () => {
  const notes = [
    note(36, 0, 1, 0.78),
    note(38, 4.02, 0.3, 0.7),
    note(38, 4.09, 0.9, 0.82),
    note(78, 4.1, 0.2, 0.64),
    note(36, 7.975, 0.018, 0.55),
    note(36, 8, 0.4, 0.99),
  ]
  const c = clip('Live kit', 8, 12, notes)
  const before = structuredClone(c)
  const bar = drumBar(c, 1)
  assert.equal(bar.cells[16].length, 2)
  assert.equal(bar.cells[15].length, 1)
  const changes = new Map([[1, bar]])
  assert.deepEqual(mergeDrumBars(c, changes), notes)
  setHit(bar, 16, 0.93)
  setHit(bar, 15, 0)
  setHit(bar, 10, 0.42)
  const changed = mergeDrumBars(c, changes)
  assert.deepEqual(changed, [
    notes[0],
    { ...notes[1], velocity: 0.93 },
    { ...notes[2], velocity: 0.93 },
    notes[3],
    note(36, 6.5, 0.2, 0.42),
    notes[5],
  ])
  assert.deepEqual(c, before)
})

test('Partial bars disallow new notes beyond the end and leave trimmed events intact', () => {
  const hidden = note(36, 6.25, 0.2, 0.87)
  const c = clip('Partial', 0, 6.125, [hidden])
  const bar = drumBar(c, 1)
  setHit(bar, 8, 1)
  setHit(bar, 9, 1)
  assert.deepEqual(mergeDrumBars(c, new Map([[1, bar]])), [note(36, 6, 0.125, 1), hidden])
  assert.throws(() => drumBar(c, 2))
})

test('All pad rows produce portable Studio kit MIDI at exact step boundaries', () => {
  const bar = drumBar(null)
  for (let i = 0; i < 128; i++) setHit(bar, i, 0.83)
  for (const repeats of [1, 2, 4, 8]) {
    const notes = repeatBar(bar, repeats)
    const p = project()
    p.tracks.push(track('Drum machine', 'drums', 0, [clip('Drum pattern', 16, 4 * repeats, notes)]))
    const reopened = normalize(JSON.parse(JSON.stringify(p))).tracks[0].clips[0]
    assert.equal(notes.length, 128 * repeats)
    assert.deepEqual(reopened.notes, notes)
    for (let i = 0; i < notes.length; i++) {
      assert.equal(notes[i].start, Math.floor(i / pads.length) / 4)
      assert.equal(notes[i].pitch, pads[i % pads.length][0])
    }
  }
  assert.throws(() => repeatBar(bar, 999999))
  setHit(bar, 0, 0)
  assert.equal(repeatBar(bar, 2).length, 254)
})

function offline(t) {
  const original = globalThis.OfflineAudioContext
  globalThis.OfflineAudioContext = OfflineAudioContext
  t.after(() => {
    if (original) globalThis.OfflineAudioContext = original
    else delete globalThis.OfflineAudioContext
  })
}
const peak = (buf, ch, start = 0, end = buf.duration) => {
  const data = buf.getChannelData(ch)
  let v = 0
  for (let i = Math.floor(start * buf.sampleRate); i < Math.floor(end * buf.sampleRate); i++)
    v = Math.max(v, Math.abs(data[i]))
  return v
}

test('Stereo pad samples retrigger in time with the kit, respect velocity and print 24-bit audio safely', async (t) => {
  offline(t)
  const ctx = new OfflineAudioContext(2, 1, 44100)
  const sample = ctx.createBuffer(2, 22050, 44100)
  sample.copyToChannel(new Float32Array(22050).fill(0.8), 0)
  sample.copyToChannel(new Float32Array(22050).fill(0.4), 1)
  const cache = await Promise.all(pads.map((_, i) => kitHit(i, 120)))
  for (const hit of cache) assert.ok(peak(hit, 0) > 0.003)
  const notes = [note(36, 0.25, 0.2, 1), note(36, 0.5, 0.2, 0.5), note(38, 2, 0.2, 0.9)]
  const { buffer, bytes } = await drumPrint(notes, 120, (i) => (i === 0 ? sample : cache[i]))
  const header = new DataView(bytes.buffer)
  assert.equal(header.getUint16(34, true), 24)
  assert.equal(header.getUint16(22, true), 2)
  assert.equal(header.getUint32(24, true), 44100)
  assert.equal(peak(buffer, 0, 0, 0.125), 0)
  assert.ok(Math.abs(peak(buffer, 0, 0.13, 0.24) - 0.8) < 0.001)
  assert.ok(Math.abs(peak(buffer, 1, 0.26, 0.35) - 0.2) < 0.001)
  assert.ok(peak(buffer, 0, 1, 1.3) > 0.01)
  assert.equal(peak(buffer, 0, 0.8, 1), 0)
  const two = await drumPrint([note(36, 0, 0.2, 1), note(38, 0, 0.2, 1)], 120, () => sample)
  assert.ok(Math.abs(peak(two.buffer, 0) - 0.98) < 0.0001)
  assert.ok(Math.abs(peak(two.buffer, 1) - 0.49) < 0.0001)
  await assert.rejects(() => drumPrint([note(36, 0, 0.2, 0)], 120, () => sample), /audible/)
  await assert.rejects(
    () => drumPrint([note(36, 0, 0.2, 1)], 120, () => ctx.createBuffer(1, 1000, 44100)),
    /silent/,
  )
})
