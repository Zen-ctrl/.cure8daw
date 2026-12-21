import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { demoPart, partFor } from '../src/bank.js'
import { printAtelier } from '../src/atelier-worker.js'
import { instruments } from '../atelier/palette.js'

const engine = await readFile(new URL('../assets/atelier.wasm', import.meta.url))
const phrase = { index: 0, ...partFor(demoPart(0), 120, false) }

test('All twenty Atelier patches render distinct, non-silent 24-bit stereo, offline', async () => {
  const hashes = new Set()
  assert.equal(WebAssembly.Module.imports(await WebAssembly.compile(engine)).length, 0)
  for (const { index } of instruments) {
    const part = partFor(demoPart(index), 120, false)
    const bytes = await printAtelier(engine, { index, ...part, bits: 24 })
    const wav = Buffer.from(bytes)
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
    assert.equal(wav.readUInt16LE(22), 2)
    assert.equal(wav.readUInt32LE(24), 44100)
    assert.equal(wav.readUInt16LE(34), 24)
    assert.equal(wav.length, 44 + Math.ceil(part.duration * 44100) * 6)
    assert.ok(wav.subarray(44).some(Boolean))
    hashes.add(createHash('sha256').update(wav).digest('hex'))
  }
  assert.equal(hashes.size, 20)
})

test('Compact prints use one third less PCM, with consistent timing and adjustable tone', async () => {
  const compact = await printAtelier(engine, phrase)
  const studio = await printAtelier(engine, { ...phrase, bits: 24 })
  assert.equal((compact.length - 44) * 3, (studio.length - 44) * 2)
  const dark = await printAtelier(engine, { ...phrase, tone: 0.05, width: 0 })
  assert.ok(!Buffer.from(compact).equals(dark))
})

test('Atelier rejects altered engine bytes, invalid events and unsafe allocations', async () => {
  await assert.rejects(printAtelier(engine.subarray(0, -1), phrase), /match the release/)
  for (const input of [
    { index: 20 },
    { duration: 1e20 },
    { width: NaN },
    { bits: 8 },
    { notes: [{ ...phrase.notes[0], pitch: -1 }] },
  ])
    await assert.rejects(printAtelier(engine, { ...phrase, ...input }))
})

test('Late MIDI stays aligned without rendering leading silence or changing the original', () => {
  const notes = demoPart(null, 57).map((n) => ({ ...n, start: n.start + 2048 }))
  const original = structuredClone(notes)
  const part = partFor(notes, 120, false)
  assert.equal(part.offset, 2048)
  assert.equal(part.notes[0].start, 0)
  assert.ok(part.duration < 5)
  assert.deepEqual(notes, original)
  assert.ok(partFor(notes, 20, true).duration <= 4.65)
  assert.throws(() => partFor([], 120, false), /audible/)
  assert.throws(() => partFor(Array(8193).fill(notes[0]), 120, false), /8,192/)
  assert.throws(() => partFor([...notes, { ...notes[0], start: 8050 }], 120, false), /3 minutes/)
})
