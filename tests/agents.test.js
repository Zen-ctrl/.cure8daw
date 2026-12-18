import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { mkdtemp, readFile, readdir, unlink, rmdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { interpret, createAgents, unavailable } from '../src/agents/main.js'
import { checkedAudio, transcribe } from '../src/agents/dictation.js'
import { speechWav } from '../src/agents/speech.js'

const sidecar = fileURLToPath(new URL('../src/agents/sidecar/', import.meta.url))
const basic = { risk: 0, addressed: 0.85, choice: 'A', abstain: false, routine: 0.95 }
const play = { intent: 'Please play the song', steps: ['transport · play'], actions: ['transport'] }
const remove = {
  intent: 'Delete all tracks and notes',
  steps: ['Delete keyboard and its 3 clips'],
  actions: ['removeTrack'],
}
test('decision engines can add review requirements and never grant permission', () => {
  assert.equal(interpret('laya', basic, play).review, false)
  for (const mode of ['freefall', 'laya']) {
    assert.equal(interpret(mode, basic, remove).review, true)
    assert.equal(interpret(mode, basic, { ...play, actions: ['browser'] }).review, true)
    assert.equal(interpret(mode, basic, { ...play, long: true }).review, true)
    assert.equal(interpret(mode, { ...basic, risk: 4 }, play).review, true)
    assert.equal(interpret(mode, { ...basic, addressed: 0.3 }, { ...play, voice: true }).review, true)
    assert.deepEqual(interpret(mode, { ...basic, risk: NaN }, play), unavailable)
    assert.equal(Object.hasOwn(interpret(mode, basic, play), 'approved'), false)
  }
  for (const patch of [
    { choice: 'B' },
    { routine: 0.79 },
    { abstain: true },
    { routine: 1.2 },
    { routine: '0.99' },
    { choice: 'X' },
    { abstain: undefined },
  ]) {
    assert.equal(interpret('laya', { ...basic, ...patch }, play).review, true)
  }
})
test('dictation only accepts brief 16 kHz mono PCM and clips samples safely', () => {
  const bytes = speechWav(new Float32Array([-2, 0, 1, 2]))
  const wav = checkedAudio(bytes)
  assert.equal(wav.readInt16LE(44), -32768)
  assert.equal(wav.readInt16LE(50), 32767)
  assert.equal(wav.readUInt32LE(24), 16000)
  assert.throws(() => checkedAudio('file:///Windows'))
  assert.throws(() => checkedAudio(bytes.slice(0, -1)))
  assert.throws(() => speechWav(new Float32Array(32 * 16000)))
  for (const i of [0, 4, 9, 16, 20, 22, 24, 28, 32, 34, 38, 40]) {
    const invalid = bytes.slice()
    invalid[i] ^= 1
    assert.throws(() => checkedAudio(invalid))
  }
})

async function profile(t) {
  const data = await mkdtemp(join(tmpdir(), 'cure8-agent-'))
  t.after(async () => {
    const entries = await readdir(data)
    assert.ok(entries.every((name) => name === 'agent-review.json'))
    for (const name of entries) await unlink(join(data, name))
    await rmdir(data)
  })
  return data
}
test('Lite and Full start disconnected, persist only mode and fail closed if optional setup is missing', async (t) => {
  const data = await profile(t)
  const missing = createAgents({ data, sidecar, python: null })
  assert.equal((await missing.invoke('status')).mode, 'off')
  assert.equal(await missing.invoke('review', play), null)
  await assert.rejects(missing.invoke('mode', 'freefall'), /Python/)
  await assert.rejects(missing.invoke('mode', 'laya'), /Install Laya/)
  await assert.rejects(missing.invoke('mode', 'shell'))
  await assert.rejects(missing.invoke('unlisted'))
  missing.dispose()
  await writeFile(join(data, 'agent-review.json'), JSON.stringify({ mode: 'laya' }))
  const stale = createAgents({ data, sidecar, python: null })
  assert.deepEqual(await stale.invoke('review', play), unavailable)
  await assert.rejects(stale.invoke('review', { ...play, actions: ['not an action'] }))
  await stale.invoke('mode', 'off')
  stale.dispose()
  assert.deepEqual(JSON.parse(await readFile(join(data, 'agent-review.json'), 'utf8')), { mode: 'off' })
})
const python =
  process.env.CURE8_PYTHON ||
  (process.env.USERPROFILE &&
    join(process.env.USERPROFILE, 'AppData/Local/Programs/Python/Python312/python.exe'))
if (python && existsSync(python))
  test('bundled Freefall LocalDecider checks risk, background speech and warm requests', async (t) => {
    const data = await profile(t)
    const service = createAgents({ data, sidecar, python })
    const call = service.invoke
    try {
      await call('mode', 'freefall')
      const a = await call('review', play)
      assert.equal(a.review, false)
      assert.equal(a.addressed, 0.85)
      assert.equal((await call('review', remove)).risk, 4)
      const unsure = await call('review', { ...play, voice: true, intent: 'It is raining today.' })
      assert.equal(unsure.addressed, 0.3)
      assert.equal(unsure.review, true)
      const disguised = await call('review', { ...play, intent: 'Ｄｅｌｅｔｅ this.' })
      assert.equal(disguised.risk, 4)
      assert.equal(disguised.review, true)
      await call('mode', 'off')
      assert.equal(await call('review', play), null)
    } finally {
      service.dispose()
    }
  })
if (process.env.CURE8_LAYA_DIR)
  test('real local Laya decisions on official English weights', async (t) => {
    const data = await profile(t)
    const service = createAgents({ data, sidecar, folder: resolve(process.env.CURE8_LAYA_DIR) })
    const call = service.invoke
    try {
      assert.equal((await call('status')).installed, true)
      await call('mode', 'laya')
      const decisions = []
      for (const req of [
        play,
        remove,
        { intent: 'Maybe reduce that a bit', steps: ['Reduce track gain 2 dB'], actions: ['volume'] },
      ]) {
        const result = await call('review', req)
        assert.equal(typeof result.routine, 'number')
        decisions.push(result)
      }
      assert.equal(decisions[0].review, false)
      assert.equal(decisions[1].review, true)
      assert.equal(decisions[2].review, true)
      assert.ok(decisions[0].routine > decisions[1].routine)
      t.diagnostic(JSON.stringify(decisions))
    } finally {
      service.dispose()
    }
  })
if (process.env.CURE8_SYNTHETIC_SPEECH)
  test('offline desktop recognition receives a pre-recorded synthetic test phrase', async () => {
    const audio = await readFile(process.env.CURE8_SYNTHETIC_SPEECH)
    const start = audio.indexOf('data') + 8
    const samples = Array.from(
      { length: audio.readUInt32LE(start - 4) / 2 },
      (_, i) => audio.readInt16LE(start + 2 * i) / 32768,
    )
    assert.match(await transcribe(speechWav(samples)), /open the mixer/i)
  })
