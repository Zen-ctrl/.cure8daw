import test from 'node:test'
import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { flStudio } from '../src/imports/flp.js'
import { importProject, exportMidi } from '../src/imports/index.js'

// Construct independent records with the documented offsets. External files
// stay outside the source tree, including the optional local corpus below.
function int(n, size = 4) {
  const b = Buffer.alloc(size)
  b.writeUIntLE(n, 0, size)
  return b
}
const byte = (n) => int(n, 1)
const word = (n) => int(n, 2)
function data(id, payload) {
  const parts = []
  let n = payload.length
  do {
    parts.push((n & 127) | (n >= 128 ? 128 : 0))
    n >>>= 7
  } while (n)
  return Buffer.concat([byte(id), Buffer.from(parts), payload])
}
const version = (v) => data(199, Buffer.from(v + '\0'))
const event = (id, value) => Buffer.concat([byte(id), int(value, 1 << (id >>> 6))])
function project(events, { format = 0, ppq = 96 } = {}) {
  const body = Buffer.concat(events)
  return Buffer.concat([
    Buffer.from('FLhd'),
    int(6),
    word(format),
    word(1),
    word(ppq),
    Buffer.from('FLdt'),
    int(body.length),
    body,
  ])
}
function note(pitch, start = 0, width = 24) {
  const b = Buffer.alloc(width)
  b.writeUInt32LE(start)
  b.writeUInt16LE(0x4000, 4)
  b.writeUInt32LE(96, 8)
  b[12] = pitch
  b[width === 24 ? 16 : 13] = 120
  b[width - 4] = 64
  b[width - 3] = 100
  b[width - 2] = b[width - 1] = 128
  return b
}
function item(width, start = 0, duration = 384, trim = 0) {
  const b = Buffer.alloc(width)
  b.writeUInt32LE(start)
  b.writeUInt16LE(20480, 4)
  b.writeUInt16LE(20481, 6)
  b.writeUInt32LE(duration, 8)
  b.writeUInt16LE(499, 12)
  b.writeUInt32LE(trim, 24)
  return b
}
function read(events, opts) {
  return flStudio(project(events, opts), 'Fixture')
}
test('FL score pattern zero imports playable notes and an empty score stays empty', () => {
  const events = [version('20.8.4.2576'), event(65, 0)]
  const score = read([...events, data(224, Buffer.concat([note(60), note(62, 96)]))], { format: 16 })
  assert.deepEqual(
    score.tracks[0].clips[0].notes.map((n) => [n.pitch, n.start]),
    [
      [60, 0],
      [62, 1],
    ],
  )
  assert.equal(read(events, { format: 16 }).tracks[0].clips.length, 0)
})
test('early 16 PPQ: note-on, per-step key and velocity, bar placement, and legacy channel levels', () => {
  const p = read(
    [
      version('1.7.6'),
      event(17, 16),
      event(66, 125),
      event(64, 0),
      data(192, Buffer.from('Caf\xe9\0', 'latin1')),
      data(219, Buffer.concat([int(64), int(50)])),
      event(65, 1),
      event(77, 52 << 8),
      event(72, 32 << 8),
      event(91, 256),
      event(77, (67 << 8) | 2),
      event(1, 2),
      event(77, (74 << 8) | 4),
      event(65, 2),
      event(91, 256),
      event(129, (1 << 16) | 3),
      event(129, (2 << 16) | 4),
    ],
    { ppq: 16 },
  )
  const t = p.tracks[0]
  assert.equal(t.name, 'Café')
  assert.equal(p.bpm, 125)
  assert.equal(t.pan, 0)
  assert.ok(Math.abs(t.volume + 6.0206) < 0.001)
  assert.deepEqual(
    t.clips.map((c) => c.start),
    [12, 16],
  )
  assert.deepEqual(
    t.clips[0].notes.map((n) => [n.pitch, n.start, n.velocity]),
    [
      [52, 0, 32 / 127],
      [67, 0.5, 100 / 127],
    ],
  )
  assert.equal(t.clips[1].notes[0].pitch, 60)
})
test('late, absent and inaccurate FL versions use structural checks, including ambiguous note lengths', () => {
  const legacy = Buffer.concat(Array.from({ length: 6 }, (_, i) => note(60 + i, i * 96, 20)))
  const modern = Buffer.concat(Array.from({ length: 5 }, (_, i) => note(70 + i, i * 96)))
  assert.equal(legacy.length, modern.length)
  for (const [bytes, tag, expected] of [
    [legacy, '26.1.0', 6],
    [modern, '5.0.0', 5],
    [legacy, '', 6],
    [modern, '', 5],
  ]) {
    const p = read([event(65, 1), data(224, bytes), ...(tag ? [version(tag)] : [])])
    assert.equal(p.tracks[0].clips[0].notes.length, expected)
    assert.ok(p.warnings.some((w) => /version/.test(w)))
  }
  const p = read([
    data(194, Buffer.from('東京\0', 'utf16le')),
    event(65, 1),
    data(224, note(66)),
    version('11.5.0'),
  ])
  assert.equal(p.name, '東京')
})
test('newer project reads known records across four extended event classes and ignores header note metadata', () => {
  const p = read([
    version('27.0.1'),
    data(224, note(75)),
    byte(172),
    int(0x100),
    byte(5),
    byte(172),
    int(0x40000102),
    word(24),
    byte(172),
    int(0x80000103),
    int(42),
    byte(172),
    int(0xc0000101),
    byte(2),
    word(0),
    event(65, 1),
    data(224, note(61)),
    event(99, 0),
    data(233, item(88, 768)),
    event(169, 15),
  ])
  const c = p.tracks[0].clips[0]
  assert.equal(c.start, 8)
  assert.deepEqual(
    c.notes.map((n) => n.pitch),
    [61],
  )
  assert.ok(p.warnings.some((w) => /Newer/.test(w)))
})
test('an unexpected 80-byte playlist matches every boundary even at a 60-byte common multiple', () => {
  const items = Buffer.concat([item(80, 0), item(80, 384), item(80, 768)])
  const p = read([version('21.2.0'), event(65, 1), data(224, note(64)), data(233, items)])
  assert.deepEqual(
    p.tracks[0].clips.map((c) => c.start),
    [0, 4, 8],
  )
  assert.ok(p.warnings.some((w) => /boundaries/.test(w)))
})
test('unknown FL payloads preserve independent patterns with warnings, never fabricated placements', () => {
  const base = [version('27.1'), event(65, 1), data(224, Buffer.alloc(25))]
  assert.throws(() => read(base), /No usable clips/)
  const p = read([...base, event(65, 2), data(224, note(55)), data(233, item(96, 768))])
  assert.ok(p.warnings.some((w) => /note data/.test(w)))
  assert.ok(p.warnings.some((w) => /playlist with unknown/.test(w)))
  assert.ok(p.warnings.some((w) => /consecutively/.test(w)))
  assert.equal(p.tracks[0].clips[0].start, 0)
  assert.deepEqual(
    p.tracks[0].clips[0].notes.map((n) => n.pitch),
    [55],
  )
})
test('an explicitly looped pattern repeats from a trim point through a partial last cycle', () => {
  const p = read([
    version('25.2.0'),
    event(65, 1),
    data(224, note(61)),
    event(26, 1),
    event(164, 192),
    data(233, item(80, 96, 408, 48)),
  ])
  const c = p.tracks[0].clips[0]
  assert.equal(c.start, 1)
  assert.deepEqual(
    c.notes.map((n) => [n.start, n.duration]),
    [
      [0, 0.5],
      [1.5, 1],
      [3.5, 0.75],
    ],
  )
})
test('malformed event frames and excessive loops are rejected, including after valid material', () => {
  const good = [version('26.1'), event(65, 1), data(224, note(64))]
  for (const bad of [
    Buffer.from([172, 0, 0]),
    Buffer.concat([byte(172), int(224), byte(13)]),
    Buffer.from([224, 255, 255, 255, 255, 16]),
    Buffer.from([224, 24, 0]),
  ])
    assert.throws(() => read([...good, bad]), /event/i)
  assert.throws(
    () => read([...good, event(26, 1), event(164, 1), data(233, item(88, 0, 90000))]),
    /expansion limit/,
  )
})

// Run against separately acquired upstream files when CURE8_FLP_FIXTURES
// points to an import-lab directory. No network or writes to source media.
if (process.env.CURE8_FLP_FIXTURES)
  test('real FLP, FSC and negative controls', async () => {
    const root = process.env.CURE8_FLP_FIXTURES
    let flp = 0,
      score = 0,
      invalid = 0
    for (const dir of ['PyFLP/tests/assets', 'legacy-flp/test/flp', 'external']) {
      const folder = join(root, dir)
      for (const f of await readdir(folder, { recursive: true })) {
        if (!/\.(flp|fsc)$/i.test(f)) continue
        const file = join(folder, f)
        if (f.includes('corrupted')) {
          await assert.rejects(() => importProject(file))
          invalid++
          continue
        }
        const p = await importProject(file)
        const notes = p.tracks.flatMap((t) => t.clips.flatMap((c) => c.notes))
        if (f.endsWith('.fsc')) {
          score++
          assert.equal(notes.length === 0, f.endsWith('empty.fsc'))
          if (f.endsWith('c-major-scale.fsc'))
            assert.deepEqual(
              notes.map((n) => n.pitch),
              [60, 62, 64, 65, 67, 69, 71, 72],
            )
        } else flp++
        if (notes.length) assert.equal(Buffer.from(exportMidi(p)).toString('ascii', 0, 4), 'MThd')
      }
    }
    assert.deepEqual({ flp, score, invalid }, { flp: 21, score: 12, invalid: 6 })
  })
