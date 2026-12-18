import { readFile, writeFile, rename, stat, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { normalize } from './music.js'
import { gzipSync, gunzipSync } from 'node:zlib'
const magic = Buffer.from('CURE8DAW'),
  max = 512 * 1024 * 1024
export async function atomic(file, bytes) {
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(tmp, bytes, { flag: 'wx' })
    await rename(tmp, file)
  } catch (e) {
    await unlink(tmp).catch(() => {})
    throw e
  }
}
export async function readLimited(file, limit = max) {
  const s = await stat(file)
  if (!s.isFile() || s.size > limit)
    throw Error('File too large or inaccessible. Limit ' + Math.round(limit / 1048576) + ' MB.')
  return readFile(file)
}
// The on-disk save writes the original sample buffers as chunks. Never duplicate
// an entire sample bank just to append a short metadata header.
export function pack(raw, media) {
  return Buffer.concat(packParts(raw, media))
}
export function packParts(raw, media) {
  const p = normalize(raw),
    assets = [],
    data = [],
    seen = new Set()
  p.warnings = []
  let size = 0
  for (const t of p.tracks)
    for (const c of t.clips) {
      if (!c.audioId || seen.has(c.audioId)) continue
      const buf = media.get(c.audioId)
      if (!buf) {
        if (!c.offline) throw Error('Missing audio for ' + c.name)
        continue
      }
      seen.add(c.audioId)
      assets.push([c.audioId, buf.length])
      data.push(buf)
      size += buf.length
    }
  const info = JSON.stringify({ project: p, assets })
  if (Buffer.byteLength(info) > 64 * 1024 * 1024) throw Error('Project metadata exceeds 64 MB.')
  const header = gzipSync(info, { level: 2 }),
    length = Buffer.alloc(4)
  if (12 + header.length + size > max) throw Error('Project exceeds 512 MB. Save a smaller arrangement.')
  length.writeUInt32LE(header.length)
  return [magic, length, header, ...data]
}
// Rename recovery snapshots in request order, even if a newer project is
// smaller or an earlier write failed. Each caller observes its own error.
export function recoveryWriter(file, write = atomic) {
  let pending = Promise.resolve()
  return {
    save(project, media) {
      const parts = packParts(project, media)
      const task = pending.then(() => write(file, parts))
      pending = task.catch(() => {})
      return task
    },
    flush: () => pending,
  }
}
export function unpack(buf) {
  if (!buf.subarray(0, 8).equals(magic) || buf.length < 13) throw Error('Not a cure8daw project.')
  let pos = 12 + buf.readUInt32LE(8)
  const { project, assets } = JSON.parse(
    gunzipSync(buf.subarray(12, pos), { maxOutputLength: 64 * 1024 * 1024 }),
  )
  const media = new Map()
  for (const [id, len] of assets) {
    if (
      typeof id !== 'string' ||
      !Number.isSafeInteger(len) ||
      len <= 0 ||
      pos + len > buf.length ||
      media.has(id)
    )
      throw Error('Invalid media entry.')
    media.set(id, buf.subarray(pos, pos + len))
    pos += len
  }
  if (pos !== buf.length) throw Error('Damaged project file.')
  const p = normalize(project)
  for (const t of p.tracks) for (const c of t.clips) if (c.audioId && !media.has(c.audioId)) c.offline = true
  return { project: p, media }
}
