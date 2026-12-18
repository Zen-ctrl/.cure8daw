import { createHash } from 'node:crypto'
import { mkdtemp, open, writeFile, unlink } from 'node:fs/promises'
import { join, basename } from 'node:path'
import { openAsBlob } from 'node:fs'
import { midi } from './imports/midi.js'
const audioNames = new Set(
  [
    'vocals',
    'drums',
    'bass',
    'guitar',
    'piano',
    'other',
    'lead_vocal',
    'backing_vocal',
    'lead_vocal_dry',
  ].map((n) => n + '.wav'),
)
const jobId = /^[0-9a-f]{32}$/
const isMidi = (name) => /^(?:[a-z][a-z0-9_-]{0,62})\.mid$/.test(name)
function validId(id) {
  if (!jobId.test(id)) throw Error('Invalid job identifier.')
  return id
}
export function publicFiles(id, manifest) {
  validId(id)
  const files = new Map()
  for (const [group, rows] of [
    ['audio', manifest.audio_stems],
    ['midi', manifest.midi_tracks],
  ]) {
    if (!Array.isArray(rows)) throw Error('Missing stem or MIDI list.')
    for (const item of rows) {
      const { name, url, bytes, sha256, source } = item
      if (
        typeof name !== 'string' ||
        files.has(name) ||
        url !== '/jobs/' + id + '/files/' + name ||
        !Number.isSafeInteger(bytes) ||
        bytes < 12 ||
        bytes > 4294967296 ||
        !/^[0-9a-f]{64}$/.test(sha256)
      )
        throw Error('Invalid output manifest.')
      if (group === 'audio') {
        const validModel = ['lead_vocal.wav', 'backing_vocal.wav', 'lead_vocal_dry.wav'].includes(name)
          ? item.model === 'vocal masks'
          : item.model === 'BS-RoFormer-SW' ||
            (['bass.wav', 'drums.wav'].includes(name) && item.model === 'BS-RoFormer-SW + htdemucs_ft')
        if (!validModel || !audioNames.has(name) || source !== 'track_a')
          throw Error('Only original Track A masks can be saved as WAV.')
      } else if (
        !isMidi(name) ||
        !(
          (source === 'track_a' && audioNames.has(name.slice(0, -4) + '.wav')) ||
          (source === 'sam_guide' && /^guide_0[1-8]\.mid$/.test(name)) ||
          (source === 'merged' && name === 'merged.mid')
        )
      )
        throw Error('Invalid MIDI provenance.')
      files.set(name, { name, url, bytes, sha256, source, group })
    }
  }
  return files
}
export function createStemClient(port, token) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw Error('Choose a local pipeline port from 1024 through 65535.')
  if (typeof token !== 'string' || !/^[A-Za-z0-9._~-]{32,256}$/.test(token))
    throw Error('Enter the local pipeline token (32 to 256 characters).')
  const headers = { Authorization: 'Bearer ' + token }
  async function fetchLocal(path, options = {}) {
    const r = await fetch('http://127.0.0.1:' + port + path, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(options.body || path.includes('/files/') ? 300000 : 15000),
      ...options,
    }).catch(() => {
      throw Error('Cannot reach the local pipeline. Check the service and port.')
    })
    if (!r.ok) {
      const message = (await r.json().catch(() => ({}))).detail
      throw Error(
        r.status === 401 || r.status === 403
          ? 'Pipeline token rejected.'
          : typeof message === 'string'
            ? message.slice(0, 340)
            : 'Pipeline request failed (' + r.status + ').',
      )
    }
    return r
  }
  async function json(path, options) {
    const res = await fetchLocal(path, options)
    const obj = await res.json()
    if (path === '/health') {
      if (obj.version !== 1 || !obj.workers) throw Error('Unsupported pipeline service.')
      return obj
    }
    validId(obj.id)
    if (path !== '/jobs' && path !== '/jobs/' + obj.id) throw Error('Unexpected job response.')
    if (obj.manifest) publicFiles(obj.id, obj.manifest)
    return obj
  }
  async function asset(file, outFile) {
    const r = await fetchLocal(file.url)
    const digest = createHash('sha256')
    const bytes = outFile ? null : Buffer.allocUnsafe(file.bytes)
    const output = outFile ? await open(outFile, 'wx') : null
    let received = 0,
      header = Buffer.alloc(0)
    try {
      for await (const part of r.body) {
        if (received + part.length > file.bytes) throw Error('Output too large.')
        if (header.length < 12) header = Buffer.concat([header, part.subarray(0, 12 - header.length)])
        digest.update(part)
        if (output) await output.writeFile(part)
        else bytes.set(part, received)
        received += part.length
      }
      if (received !== file.bytes || digest.digest('hex') !== file.sha256)
        throw Error('Output integrity check failed.')
      const sig = header.toString('ascii', 0, 4)
      if (
        file.group === 'audio'
          ? !['RIFF', 'RF64'].includes(sig) || header.toString('ascii', 8, 12) !== 'WAVE'
          : sig !== 'MThd'
      )
        throw Error('Asset type mismatch.')
      await output?.close()
      return bytes
    } catch (err) {
      if (output) {
        await output.close().catch(() => {})
        await unlink(outFile).catch(() => {})
      }
      throw err
    }
  }
  const get = (id) => json('/jobs/' + validId(id))
  async function find(id) {
    const job = await get(id)
    if (!job.manifest) throw Error('No locked results yet.')
    return { job, files: publicFiles(id, job.manifest) }
  }
  return {
    port,
    health: () => json('/health'),
    get,
    cancel: (id) => json('/jobs/' + validId(id), { method: 'DELETE' }),
    async start(file, config) {
      const body = new FormData()
      body.append('config', JSON.stringify(config))
      body.append('file', await openAsBlob(file), basename(file))
      return json('/jobs', { method: 'POST', body })
    },
    async read(id, name) {
      const { files } = await find(id)
      const f = files.get(name)
      if (!f) throw Error('Choose an exported file.')
      if (f.bytes > (f.group === 'audio' ? 128 : 16) * 1048576)
        throw Error('Too large for direct import. Save the results to a folder.')
      return asset(f)
    },
    async save(id, folder) {
      const { files, job } = await find(id)
      if (!files.size) throw Error('No exported files to save.')
      const dir = await mkdtemp(join(folder, 'cure8-' + id.slice(0, 8) + '-'))
      for (const file of files.values()) await asset(file, join(dir, file.name))
      const manifest = { ...job.manifest }
      for (const field of ['audio_stems', 'midi_tracks'])
        manifest[field] = manifest[field].map(({ url, ...v }) => ({ ...v, path: v.name }))
      await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2), { flag: 'wx' })
      return { dir, count: files.size }
    },
  }
}
export function registerSeparation({ handle, show, audioExt, documents, showDocs }) {
  let client
  const envPort = +process.env.CURE8_PIPELINE_PORT || 38927
  const envKey = process.env.CURE8_PIPELINE_TOKEN
  handle('separate', async (op, x = {}) => {
    if (op === 'docs') return showDocs()
    if (op === 'config') return { port: client?.port || envPort, hasToken: !!envKey, connected: !!client }
    if (op === 'connect') {
      const next = createStemClient(x.port, x.token || envKey)
      const status = await next.health()
      client = next
      return status
    }
    if (op === 'disconnect') {
      client = null
      return
    }
    if (!client) throw Error('Connect to a local service first.')
    const active = client
    if (op === 'health') return active.health()
    if (op === 'start') {
      const selected = await show(['openFile'], 'Source audio', audioExt)
      if (selected) return active.start(selected, x.config)
      return
    }
    if (op === 'job') return active.get(x.id)
    if (op === 'cancel') return active.cancel(x.id)
    if (op === 'save') {
      const folder = await show(['openDirectory', 'createDirectory'], 'Results')
      if (folder) return active.save(x.id, folder)
      return
    }
    if (op === 'add') {
      const bytes = await active.read(x.id, x.name)
      if (isMidi(x.name)) return { midi: midi(bytes, x.name) }
      return { audio: { id: documents.stash(x.tab, bytes), name: x.name, bytes } }
    }
    throw Error('Unknown pipeline action.')
  })
}
