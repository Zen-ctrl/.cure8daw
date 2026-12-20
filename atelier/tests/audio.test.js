import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { instruments, phrase, scaffold } from '../palette.js'
import { Player, notes } from '../web/player.js'
import { bounce, midi, session } from '../web/export.js'
import { unpackProject } from '../../browser-studio/files-codec.js'
import { midi as parseMidi } from '../../src/imports/midi.js'
import { createHash } from 'node:crypto'
const root = new URL('../../build-cache/atelier-web/', import.meta.url)
const engine = await WebAssembly.compile(await readFile(new URL('engine.wasm', root)))
const state = (index) => ({
  index,
  steps: phrase(index),
  transpose: 0,
  bpm: 112,
  tone: 100,
  volume: 80,
  spread: 32,
})

test('web build is offline, small and independent from site and native host', async () => {
  assert.deepEqual(WebAssembly.Module.imports(engine), [])
  for (const dir of ['firefox', 'chromium']) {
    const manifest = JSON.parse(await readFile(new URL(dir + '/manifest.json', root)))
    for (const k of ['permissions', 'optional_permissions', 'host_permissions', 'content_scripts'])
      assert.equal(manifest[k], undefined)
    assert.match(manifest.content_security_policy.extension_pages, /connect-src 'self'/)
    const file = await readFile(new URL(dir + '/src/engine.wasm', root))
    assert(file.length < 65536)
    assert.deepEqual(file, await readFile(new URL('engine.wasm', root)))
  }
})
test('20 unique, non-silent sounds with valid MIDI and .cure8 audio', async () => {
  const names = await readFile(new URL('../dsp/engine.h', import.meta.url), 'utf8')
  const order = names.split('names[20] = {')[1].split('};')[0]
  assert.deepEqual(
    [...order.matchAll(/"([^"]+)"/g)].map((x) => x[1]),
    instruments.map((p) => p.name),
  )
  const unique = new Set()
  for (const { name, index } of instruments) {
    const s = state(index),
      keys = scaffold(index)
    assert(s.steps.flat().every((key) => keys.includes(key)))
    const wave = bounce(engine, s)
    const pcm = new Int16Array(wave.buffer, 44)
    assert(
      pcm.some((x) => Math.abs(x) > 1000),
      name,
    )
    assert(
      pcm.every((x) => Math.abs(x) < 32767),
      name,
    )
    unique.add(createHash('sha256').update(wave).digest('hex'))
    const p = parseMidi(Buffer.from(midi(s)), name)
    assert.equal(Math.round(p.bpm), s.bpm)
    assert.equal(p.tracks.flatMap((t) => t.clips.flatMap((c) => c.notes)).length, notes(s).length)
    const { project, media } = await unpackProject(await session(s, wave))
    const [print, performance] = project.tracks
    assert.equal(print.name, 'Atelier · ' + name)
    assert.equal(performance.mute, true)
    assert.equal(performance.clips[0].notes.length, notes(s).length)
    assert.deepEqual(new Uint8Array(await media.get(print.clips[0].audioId).arrayBuffer()), wave)
  }
  assert.equal(unique.size, 20)
})
test('sustained voices survive repeated WASM calls, release and stay bounded', () => {
  for (const hz of [44100, 48000, 96000]) {
    const rack = new Player(engine, hz)
    rack.update(state(0))
    const l = new Float32Array(128),
      r = new Float32Array(128)
    rack.dsp.press(0, 60, 0.8, 300)
    rack.pump(l, r)
    rack.pump(l, r)
    assert.equal(rack.dsp.active(), 1)
    assert(l.some((x) => Math.abs(x) > 0.0005))
    for (let n = 0; n < 96; n++) rack.dsp.press(n % 20, n + 15, 0.9, 400 + n)
    assert.equal(rack.dsp.active(), 32)
    rack.dsp.lift(0)
    for (let j = 0; j < 3 * hz; j += 128) {
      rack.pump(l, r)
      assert(l.every((x) => Math.abs(x) < 1) && r.every((x) => Math.abs(x) < 1))
    }
    assert.equal(rack.dsp.active(), 0)
  }
})
test('tempo changes, empty grids and loops keep sample-accurate bar boundaries', () => {
  const ticks = [],
    rack = new Player(engine, 48000, (x) => ticks.push(x))
  const s = state(1)
  s.steps = s.steps.map(() => [])
  rack.update(s)
  rack.start()
  const a = new Float32Array(rack.frames * 2)
  rack.pump(a, a.slice())
  assert.equal(ticks.length, 32)
  assert.equal(ticks[16], 0)
  assert(a.every((x) => x === 0))
  rack.update({ ...s, bpm: 240 })
  rack.pump(new Float32Array(5), new Float32Array(5))
  assert.equal(rack.position, 5)
})
