import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises'
import { publicFiles, createStemClient } from '../src/stem-client.js'

const id = '7'.repeat(32)
const audio = Buffer.from('RIFF0000WAVE' + String.fromCharCode(0).repeat(60))
const midi = Buffer.from('MThd0000data')
const asset = (name, bytes, source) => ({
  name,
  ...(name.endsWith('.wav') ? { model: 'BS-RoFormer-SW' } : {}),
  url: '/jobs/' + id + '/files/' + name,
  source,
  bytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
})
const manifest = () => ({
  audio_stems: [asset('bass.wav', audio, 'track_a')],
  midi_tracks: [asset('guide_01.mid', midi, 'sam_guide')],
})
test('an inference service cannot publish a guide, traversal, arbitrary URL or mislabeled audio', () => {
  for (const bad of [
    asset('guide_01.wav', audio, 'track_a'),
    asset('other.wav', audio, 'sam_guide'),
    asset('../bass.wav', audio),
    { ...asset('other.wav', audio), url: 'https://example.com/other.wav' },
    { ...asset('guitar.wav', audio), url: '/jobs/' + id + '/files/guide_01.wav' },
    asset('vocals.mid', midi, 'sam_guide'),
    { ...asset('other.wav', audio), model: 'SAM Audio' },
    { ...asset('guitar.wav', audio), model: 'vocal masks' },
  ]) {
    assert.throws(() => publicFiles(id, { ...manifest(), audio_stems: [bad] }))
  }
  assert.throws(() =>
    publicFiles(id, { ...manifest(), midi_tracks: [asset('guide.wav', audio, 'sam_guide')] }),
  )
  assert.throws(() => publicFiles(id, { ...manifest(), midi_tracks: [asset('guide.mid', midi, 'unknown')] }))
  for (const [name, source] of [
    ['guide_01.mid', 'track_a'],
    ['merged.mid', 'sam_guide'],
    ['guide_09.mid', 'sam_guide'],
    ['myfile.mid', 'merged'],
  ])
    assert.throws(() => publicFiles(id, { ...manifest(), midi_tracks: [asset(name, midi, source)] }))
  assert.throws(() => createStemClient('host:4000', 'x'.repeat(32)))
  assert.throws(() => createStemClient(39000, 'invalid'))
})
test('authorized client uploads one file, checks hashes, saves an allowlisted manifest and refuses substitutions', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'cure8-client-')),
    key = randomBytes(32).toString('hex')
  const file = join(folder, 'clip.wav')
  await writeFile(file, audio)
  let tamper = false
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== 'Bearer ' + key) return res.writeHead(403).end()
    if (req.url === '/health') return res.end(JSON.stringify({ version: 1, workers: { separator: true } }))
    if (req.url === '/jobs') {
      let text = ''
      for await (const b of req) text += b
      if (!text.includes('clip.wav') || !text.includes('midi_mode')) return res.writeHead(400).end()
      return res.end(JSON.stringify({ id, status: 'queued' }))
    }
    if (req.url === '/jobs/' + id)
      return res.end(JSON.stringify({ id, status: 'completed', manifest: manifest() }))
    if (req.url.endsWith('bass.wav')) return res.end(tamper ? Buffer.alloc(audio.length) : audio)
    if (req.url.endsWith('guide_01.mid')) return res.end(midi)
    res.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    await rm(folder, { recursive: true, force: true })
  })
  const c = createStemClient(server.address().port, key)
  assert.equal((await c.health()).version, 1)
  assert.equal((await c.start(file, { midi_mode: true })).id, id)
  const { dir, count } = await c.save(id, folder)
  assert.equal(count, 2)
  assert.ok((await readFile(join(dir, 'bass.wav'))).equals(audio))
  assert.ok((await readFile(join(dir, 'guide_01.mid'))).equals(midi))
  const m = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'))
  assert.equal(m.audio_stems.length, 1)
  assert.equal(m.midi_tracks[0].source, 'sam_guide')
  await assert.rejects(c.read(id, 'guide_01.wav'))
  tamper = true
  await assert.rejects(c.read(id, 'bass.wav'), /integrity/)
})
