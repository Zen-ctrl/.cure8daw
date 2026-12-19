import { normalize } from '../src/music.js'
import { FileBytes } from './files-bytes.js'

export const MB = 1024 * 1024
const maxFile = 512 * MB
const maxHeader = 64 * MB
const maxXml = 192 * MB
const magic = 'CURE8DAW'
const encode = new TextEncoder()

// Check the inflated byte count while reading rather than after a potentially
// unbounded decompression. Running in a disposable worker also caps parse time.
async function inflate(blob, format, limit) {
  const reader = blob.stream().pipeThrough(new DecompressionStream(format)).getReader()
  const chunks = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > limit) {
      await reader.cancel()
      throw Error('Expanded project exceeds ' + limit / MB + ' MB.')
    }
    chunks.push(value)
  }
  return FileBytes.concat(chunks)
}

// A header and the referenced samples are separate immutable blobs. Saving uses
// the desktop file layout. Recovery can reuse existing samples across edits.
export async function packProject(raw, bank) {
  const project = normalize(raw)
  project.warnings = []
  const assets = new Map()
  let size = 0
  for (const t of project.tracks) {
    for (const c of t.clips) {
      const key = c.audioId
      if (!key || assets.has(key)) continue
      const part = bank.get(key)
      if (!part) {
        if (!c.offline) throw Error('Missing audio for ' + c.name)
        continue
      }
      if (!Number.isSafeInteger(part.size) || part.size < 1) throw Error('Invalid audio for ' + c.name)
      assets.set(key, part.size)
      size += part.size
    }
  }
  const info = encode.encode(JSON.stringify({ project, assets: [...assets] }))
  if (info.byteLength > maxHeader) throw Error('Project metadata exceeds 64 MB.')
  const stream = new Blob([info]).stream().pipeThrough(new CompressionStream('gzip'))
  const compressed = await new Response(stream).blob()
  const len = new ArrayBuffer(4)
  new DataView(len).setUint32(0, compressed.size, true)
  const header = new Blob([magic, len, compressed])
  const bytes = header.size + size
  if (bytes > maxFile) throw Error('Project exceeds 512 MB. Save a smaller arrangement.')
  return { header, ids: [...assets.keys()], bytes }
}

export function assemble({ header, ids, bytes }, bank) {
  const parts = ids.map((key) => bank.get(key))
  if (!(header instanceof Blob) || parts.some((part) => !(part instanceof Blob)))
    throw Error('Incomplete project audio.')
  const out = new Blob([header, ...parts], { type: 'application/octet-stream' })
  if (out.size !== bytes) throw Error('Incomplete project audio.')
  return out
}

export async function unpackProject(blob) {
  if (blob.size > maxFile) throw Error('Project exceeds 512 MB.')
  const head = new FileBytes(await blob.slice(0, 12).arrayBuffer())
  if (head.length !== 12 || head.toString('ascii', 0, 8) !== magic) throw Error('Choose a .cure8 project.')
  let pos = 12 + head.readUInt32LE(8)
  if (pos <= 12 || pos > blob.size || pos > maxHeader + MB) throw Error('Invalid project header size.')
  const bytes = await inflate(blob.slice(12, pos), 'gzip', maxHeader)
  const { project: raw, assets } = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  if (!Array.isArray(assets) || assets.length > 1500000) throw Error('Invalid media list.')
  const project = normalize(raw)
  const media = new Map()
  for (const entry of assets) {
    if (!Array.isArray(entry) || entry.length !== 2) throw Error('Invalid media entry.')
    const [key, length] = entry
    if (
      typeof key !== 'string' ||
      media.has(key) ||
      !Number.isSafeInteger(length) ||
      length <= 0 ||
      pos + length > blob.size
    )
      throw Error('Invalid media entry.')
    media.set(key, blob.slice(pos, pos + length))
    pos += length
  }
  if (pos !== blob.size) throw Error('Unexpected trailing project data.')
  for (const t of project.tracks)
    for (const c of t.clips) if (c.audioId && !media.has(c.audioId)) c.offline = true
  return { project, media }
}

export const externalExtensions = [
  'mid',
  'midi',
  'kar',
  'rmi',
  'als',
  'alc',
  'flp',
  'fsc',
  'mmp',
  'mmpz',
  'mpt',
]

export async function importExternal(file, suffix) {
  if (!externalExtensions.includes(suffix)) throw Error('Unsupported project. Try the desktop edition.')
  if (!file.size) throw Error('Empty project.')
  if (file.size > 128 * MB) throw Error('Import exceeds 128 MB.')
  const name = file.name.slice(0, -suffix.length - 1)
  let project
  if (suffix === 'als' || suffix === 'alc') {
    const head = new FileBytes(await file.slice(0, 2).arrayBuffer())
    const data =
      head[0] === 31 && head[1] === 139
        ? await inflate(file, 'gzip', maxXml)
        : new FileBytes(await file.arrayBuffer())
    project = (await import('./files-ableton.js')).live(data, name)
  } else if (['mmp', 'mmpz', 'mpt'].includes(suffix)) {
    const head = new FileBytes(await file.slice(0, 6).arrayBuffer())
    let data
    if (head.length === 6 && head[4] === 0x78 && head[0] !== 0x3c) {
      const size = head.readUInt32BE(0)
      if (size > maxXml) throw Error('Expanded LMMS project exceeds 192 MB.')
      data = await inflate(file.slice(4), 'deflate', size)
      if (size !== data.length) throw Error('Incomplete LMMS compressed project.')
    } else data = new FileBytes(await file.arrayBuffer())
    project = (await import('./files-lmms.js')).lmms(data, name)
  } else {
    const data = new FileBytes(await file.arrayBuffer())
    project =
      suffix === 'flp' || suffix === 'fsc'
        ? (await import('./files-flp.js')).flStudio(data, name)
        : (await import('./files-midi.js')).midi(data, name)
  }
  // Normalize retains only an external sample's filename. No path in a
  // project is ever treated as a file or network request in the browser.
  return { project: normalize(project), media: new Map(), imported: file.name }
}
