import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  clip,
  track,
  project,
  splitClip,
  normalize,
  setTempo,
  demo,
  pattern,
  bars,
  keys,
  scales,
  chord,
} from '../src/music.js'
import { pack, unpack } from '../src/files.js'
import { exact, plan, harmonies } from '../src/plans.js'
import { events, wav, db, audible } from '../src/sound.js'
import { exportMidi } from '../src/imports/index.js'
import { midi } from '../src/imports/midi.js'
test('Qwen plans require an explicit apply, dB controls have priority over instrument names', () => {
  const p = demo(),
    old = structuredClone(p)
  const request = exact('Turn the bass down by 3 dB', p)
  const staged = plan(p, 0, 0, 0, request)
  assert.deepEqual(p, old)
  staged.apply()
  assert.equal(p.tracks[3].volume, -10)
  const drums = plan(p, 0, 0, 6, { action: 'drums', bars: 4 })
  drums.apply()
  assert.equal(p.tracks.at(-1).clips[0].start, 4)
  assert.throws(() => plan(p, 0, 0, 0, { action: 'deleteFiles' }))
  assert.throws(() => plan(p, 0, 0, 0, { action: 'tempo', value: 0 }))
})
test('harmonic minor has a raised leading tone and major dominant', () => {
  const p = project()
  p.scale = 'Harmonic minor'
  p.root = 9
  assert.deepEqual(chord(p, 4).pitches, [64, 68, 71])
  assert.equal(harmonies(p)[4], 'E')
  assert.deepEqual(harmonies(project()), ['Fm', 'Gdim', 'A♭', 'B♭m', 'Cm', 'D♭', 'E♭'])
})
test('patterns are valid MIDI in every key and mode', () => {
  for (const [root] of keys.entries())
    for (const scale of Object.keys(scales)) {
      const p = { root, scale }
      for (const kind of ['lead', 'drums', 'piano', 'pad', 'pluck', 'bass']) {
        const c = pattern(p, kind, 8, 4)
        assert(c.notes.length > 0)
        assert(
          c.notes.every(
            (n) =>
              n.pitch >= 0 &&
              n.pitch <= 127 &&
              n.start >= 0 &&
              n.start + n.duration <= c.duration &&
              n.velocity <= 1 &&
              n.velocity > 0,
          ),
        )
      }
    }
})
test('splitting a long note preserves both sides and original duration', () => {
  const p = demo(),
    t = p.tracks[0],
    c = t.clips[0],
    d = c.duration
  const next = splitClip(t, c, 0.5, p.bpm)
  assert.equal(next.duration + c.duration, d)
  assert.equal(next.notes.filter((n) => n.start === 0).length, 4)
  assert.throws(() => splitClip(t, c, 0, p.bpm))
})
test('audio without source files retains trim on split and duration on tempo change', () => {
  const p = project()
  p.bpm = 120
  const c = { ...clip('Field', 4, 8), offline: true, offset: 1 }
  const t = track('Field', 'audio', 0, [c])
  p.tracks = [t]
  const right = splitClip(t, c, 8, p.bpm)
  assert.equal(right.offset, 3)
  setTempo(p, 180)
  assert.equal(right.duration, 6)
  assert.equal(right.offset, 3)
  assert.equal(t.fx.reverb, 0)
})
test('native project round-trip embeds only referenced bytes and rejects truncation', () => {
  const p = demo(),
    c = { ...clip('Source', 0, 2), audioId: 'a', offset: 0.2, fileName: 'Source.wav', offline: false }
  p.tracks.push(track('Recording', 'audio', 3, [c]))
  p.warnings = ['old report']
  const input = Buffer.from('wave data')
  const bytes = pack(
      p,
      new Map([
        ['a', input],
        ['b', Buffer.alloc(100)],
      ]),
    ),
    r = unpack(bytes)
  assert.deepEqual(r.media.get('a'), input)
  assert.equal(r.media.has('b'), false)
  assert.deepEqual(r.project, normalize({ ...p, warnings: [] }))
  assert.throws(() => unpack(bytes.subarray(0, -1)))
  assert.throws(() => pack(p, new Map()))
})
test('midi demo round-trip and mute/solo behavior', () => {
  const p = demo()
  const restored = midi(exportMidi(p), 'Round trip')
  assert.equal(events(restored).length, events(p).length)
  assert.equal(bars(p), 24)
  assert(db(-60) === 0 && db(0) === 1)
  p.tracks[1].solo = true
  assert(!audible(p, p.tracks[0]))
  assert(audible(p, p.tracks[1]))
  p.tracks[1].mute = true
  assert(!audible(p, p.tracks[1]))
})
test('stereo WAV conversion clips peaks and writes the expected PCM format', () => {
  const bytes = wav({ sampleRate: 48000, length: 3, numberOfChannels: 1, getChannelData: () => [-2, 0, 2] })
  const b = Buffer.from(bytes)
  assert.equal(b.length, 56)
  assert.equal(b.readUInt32LE(24), 48000)
  assert.equal(b.readUInt16LE(22), 2)
  assert.equal(b.readInt16LE(44), -32767)
  assert.equal(b.readInt16LE(54), 32767)
})

test('explicit theory questions have deterministic answers independent of model availability', async () => {
  const { theoryAnswer } = await import('../src/plans.js')
  const text = theoryAnswer('What chords work in F minor?', demo())
  assert.match(text, /Fm, Gdim, A♭, B♭m, Cm, D♭, E♭/)
  assert.match(theoryAnswer('Which chords are in A harmonic minor?', demo()), /G♯/)
})
test('custom melody proposals stay in the project scale and within their bounds', () => {
  const p = demo(),
    raw = { action: 'melody', bars: 2, rhythm: 'syncopated', degrees: [1, 2, 4, 8, 7, 5, 2, 0] }
  plan(p, 0, 0, 4, raw).apply()
  const c = p.tracks.at(-1).clips[0]
  assert.equal(c.notes.length, 16)
  assert(
    c.notes.every(
      (n) => scales[p.scale].includes((n.pitch - p.root + 12) % 12) && n.start + n.duration <= c.duration,
    ),
  )
})
