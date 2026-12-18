// Opt-in, real local service smoke. Only use synthetic audio. Leaves a report under CURE8_LIVE_OUTPUT.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, readFile, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createServer } from 'node:net'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { createStemClient } from '../src/stem-client.js'
const env = process.env
for (const k of ['CURE8_LIVE_OUTPUT', 'CURE8_SERVICE_PYTHON', 'CURE8_TEST_AUDIO'])
  assert.ok(env[k], k + ' required')
const root = await mkdtemp(join(resolve(env.CURE8_LIVE_OUTPUT), 'client-'))
const token = randomBytes(32).toString('hex')
const server = createServer().listen(0, '127.0.0.1')
await once(server, 'listening')
const { port } = server.address()
await new Promise((r) => server.close(r))
const child = spawn(env.CURE8_SERVICE_PYTHON, ['-m', 'pipeline.server'], {
  windowsHide: true,
  stdio: ['ignore', 'ignore', 'inherit'],
  env: { ...env, CURE8_PIPELINE_ROOT: root, CURE8_PIPELINE_TOKEN: token, CURE8_PIPELINE_PORT: String(port) },
})
try {
  const client = createStemClient(port, token)
  let health
  for (let n = 0; n < 80 && !health; n++) {
    assert.equal(child.exitCode, null)
    await sleep(250)
    health = await client.health().catch(() => null)
  }
  assert.ok(health?.ffmpeg && health.workers.separator && health.workers.demucs && health.workers.basic_pitch)
  await assert.rejects(createStemClient(port, 'x'.repeat(64)).health(), /rejected/)
  let job = await client.start(env.CURE8_TEST_AUDIO, {
    ensemble_mode: true,
    split_vocals: true,
    midi_mode: true,
    bpm: 108,
  })
  const id = job.id
  const start = Date.now()
  let stage = ''
  while (['queued', 'running'].includes(job.status)) {
    assert.ok(Date.now() - start < 900000, 'job timeout')
    if (job.stage !== stage) console.log((stage = job.stage))
    await sleep(800)
    job = await client.get(id)
  }
  assert.equal(job.status, 'completed', job.error ?? 'pipeline failed')
  const m = job.manifest
  assert.equal(m.audio_stems.length, 9)
  assert.equal(m.audio_stems.filter((x) => x.model.includes('htdemucs_ft')).length, 2)
  assert.equal(m.midi_tracks.length, 5)
  assert.equal(m.midi_tracks.filter((x) => x.source === 'track_a').length, 4)
  assert.ok(Number.isFinite(m.null_test.rms))
  assert.equal((await client.read(id, 'merged.mid')).toString('ascii', 0, 4), 'MThd')
  await assert.rejects(client.read(id, 'guide_01.wav'))
  const { dir, count } = await client.save(id, root)
  assert.equal(count, 14)
  assert.equal((await readdir(dir)).length, 15)
  assert.ok(!(await readdir(join(root, id))).includes('tmp'))
  const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'))
  assert.equal(manifest.audio_stems.length, 9)
  console.log(
    JSON.stringify(
      {
        dir,
        count,
        seconds: m.duration,
        lufs: m.lufs,
        null_test: m.null_test,
        timings: m.timings,
        warnings: m.warnings,
      },
      null,
      2,
    ),
  )
} finally {
  if (child.exitCode === null) child.kill()
}
