import { classifyFile, libraryGroup } from '../src/library-types.js'
import { fileName } from '../src/audio-exports.js'

// This runs in the disposable file worker. ZIP32 STORE avoids compressing large
// samples twice. Only the generated category and sanitized leaf go into the ZIP.
const MB = 1024 * 1024
const utf8 = new TextEncoder()
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  return value
})

function entryName(file, used) {
  const kind = classifyFile(file.name, false)
  if (!kind || !['project', 'audio', 'midi'].includes(kind.kind))
    throw Error('Only music files can be organized.')
  const group = libraryGroup(kind)
  if (!/^[A-Za-z0-9][A-Za-z0-9 _-]*$/.test(group)) throw Error('Invalid category.')
  const suffix = file.name.split('.').at(-1).toLowerCase()
  const clean = fileName(file.name, suffix)
  const stem = clean.slice(0, -suffix.length - 1)
  for (let i = 1; ; i++) {
    const path = group + '/' + stem + (i > 1 ? ' (' + i + ')' : '') + '.' + suffix
    const key = path.toUpperCase().normalize('NFC')
    if (used.has(key)) continue
    used.add(key)
    return utf8.encode(path)
  }
}

async function snapshot(file, converted) {
  let crc = 0xffffffff
  const chunks = []
  for (let i = 0; i < file.size; i += MB) {
    const bytes = new Uint8Array(await file.slice(i, i + MB).arrayBuffer())
    if (bytes.length !== Math.min(file.size - i, MB)) throw Error('File changed. Choose the folder again.')
    for (let p = 0; p < bytes.length; p++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[p]) & 255]
    // Original library files can change on disk. Converted files are already
    // immutable snapshots in memory, so reference their storage only once.
    if (!converted) chunks.push(new Blob([bytes]))
  }
  return { body: converted ? file : new Blob(chunks), crc: crc ^ 0xffffffff }
}

export async function organizedZip(files, converted = false) {
  if (
    !Array.isArray(files) ||
    !files.length ||
    files.length > 512 ||
    !files.every((file) => file instanceof File && file.size > 0) ||
    files.reduce((sum, file) => sum + file.size, 0) > 256 * MB
  )
    throw Error('Choose 1 to 512 nonempty files totaling up to 256 MiB.')
  const used = new Set()
  const names = files.map((file) => entryName(file, used))
  const entries = [],
    directory = []
  let position = 0,
    directorySize = 0
  for (const [i, file] of files.entries()) {
    const name = names[i]
    const { body, crc } = await snapshot(file, converted)
    const header = new DataView(new ArrayBuffer(30))
    header.setUint32(0, 0x04034b50, true)
    header.setUint16(4, 20, true)
    header.setUint16(6, 0x0800, true) // UTF-8
    header.setUint16(12, 33, true) // 1980-01-01
    header.setUint32(14, crc, true)
    header.setUint32(18, body.size, true)
    header.setUint32(22, body.size, true)
    header.setUint16(26, name.length, true)
    entries.push(header, name, body)
    const record = new DataView(new ArrayBuffer(46))
    record.setUint32(0, 0x02014b50, true)
    record.setUint16(4, 20, true)
    new Uint8Array(record.buffer).set(new Uint8Array(header.buffer, 4), 6)
    record.setUint32(42, position, true)
    directory.push(record, name)
    position += header.byteLength + name.length + body.size
    directorySize += record.byteLength + name.length
  }
  const footer = new DataView(new ArrayBuffer(22))
  footer.setUint32(0, 0x06054b50, true)
  footer.setUint16(8, files.length, true)
  footer.setUint16(10, files.length, true)
  footer.setUint32(12, directorySize, true)
  footer.setUint32(16, position, true)
  return new Blob([...entries, ...directory, footer], { type: 'application/zip' })
}
