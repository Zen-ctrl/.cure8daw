// Read-only E-MU bank directory. Preset data and the audio pool stay on disk.
import { lstat, open, opendir, realpath } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'

const headerSize = 20
const recordSize = 78
const maxRecords = 65536
const invalid = 'Invalid or unsupported Proteus EXB preset index.'

function indexEnd(bytes, size) {
  if (
    !Buffer.isBuffer(bytes) ||
    bytes.length < headerSize ||
    bytes.toString('latin1', 0, 4) !== 'FORM' ||
    bytes.toString('latin1', 8, 16) !== 'E5B0TOC2' ||
    bytes.readUInt32BE(4) + 8 !== size
  )
    throw Error(invalid)
  const length = bytes.readUInt32BE(16)
  if (!length || length % recordSize || length > maxRecords * recordSize || length + headerSize > size)
    throw Error(invalid)
  return headerSize + length
}

function decodeIndex(bytes, size) {
  const end = indexEnd(bytes, size)
  if (bytes.length < end) throw Error(invalid)
  const presets = new Map()
  const samples = new Set()
  for (let pos = headerSize; pos < end; pos += recordSize) {
    const type = bytes.toString('latin1', pos, pos + 4)
    const length = bytes.readUInt32BE(pos + 4)
    const offset = bytes.readUInt32BE(pos + 8)
    const number = bytes.readUInt16BE(pos + 12)
    // Chunk length in TOC2 excludes the FourCC, size and 16-bit object ID.
    if (offset < end || !length || offset + 10 + length > size) throw Error(invalid)
    if (type === 'E5SL') samples.add(number)
    if (type !== 'E5P1') continue
    const name = bytes
      .toString('utf16le', pos + 14, pos + recordSize)
      .split('\0')[0]
      .replace(/[\x01-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '')
      .trim()
    // Composer v2.0.1 appends this credit after its 1,024 instruments.
    if (number === 1024 && name === 'E-MU Systems 2006') continue
    if (presets.has(number)) throw Error(invalid)
    // VX manual pp. 100, 119. Use the stored object number, never the row
    // position. Each bank contains 128 programs, addressed by CC0 and CC32.
    presets.set(number, {
      number,
      name: name || 'Preset ' + number,
      msb: number >> 14,
      lsb: (number >> 7) & 127,
      program: number & 127,
    })
  }
  if (!presets.size) throw Error('No Proteus VX presets found in this bank.')
  return { presets: [...presets.values()].sort((a, b) => a.number - b.number), samples }
}

// Archive preview may pass only the header + TOC and the full member size.
export function parseBank(bytes, size = bytes?.length) {
  return decodeIndex(bytes, size).presets
}

export async function directPath(path) {
  const actual = await realpath(path)
  return process.platform === 'win32' ? actual.toLowerCase() === path.toLowerCase() : actual === path
}

async function hasPool(path, name, ids) {
  if (!ids.size) return false
  const folder = join(dirname(path), 'SamplePool')
  if (!(await directPath(folder))) return false
  const prefix = name.toLowerCase() + 'sl'
  let remaining = maxRecords
  for await (const entry of await opendir(folder)) {
    if (--remaining < 0) break
    const file = entry.name.toLowerCase()
    if (!entry.isFile() || !file.startsWith(prefix)) continue
    const match = /^(\d{3,5})\.ebl$/.exec(file.slice(prefix.length))
    if (match) ids.delete(Number(match[1]))
    if (!ids.size) return true
  }
  return false
}

// Syntax checks shared with ZIP preview. The reader still verifies that the
// resolved path is a regular file without a symlink or junction redirection.
export function localBankPath(input, extension = '.exb') {
  if (
    typeof input !== 'string' ||
    !isAbsolute(input) ||
    /^[\\/]{2}/.test(input) ||
    extname(input).toLowerCase() !== extension ||
    /[\x00-\x1f]/.test(input) ||
    (process.platform === 'win32' &&
      (!/^[a-z]:[\\/]/i.test(input) ||
        input.slice(2).includes(':') ||
        /[\\/](?:con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³]|conin\$|conout\$) *(?:\.|[\\/]|$)/i.test(input)))
  )
    return null
  return resolve(input)
}

export async function readBank(input) {
  const path = localBankPath(input)
  if (!path) throw Error('Choose a local .exb bank file.')
  const info = await lstat(path)
  if (!info.isFile() || !(await directPath(path))) throw Error('Choose a local .exb bank file.')
  const file = await open(path, 'r')
  let decoded
  try {
    const { size, dev, ino } = await file.stat()
    if (dev !== info.dev || ino !== info.ino) throw Error(invalid)
    const header = Buffer.alloc(headerSize)
    if ((await file.read(header, 0, headerSize, 0)).bytesRead !== headerSize) throw Error(invalid)
    const bytes = Buffer.alloc(indexEnd(header, size))
    header.copy(bytes)
    for (let pos = headerSize; pos < bytes.length;) {
      const { bytesRead } = await file.read(bytes, pos, bytes.length - pos, pos)
      if (!bytesRead) throw Error(invalid)
      pos += bytesRead
    }
    decoded = decodeIndex(bytes, size)
  } finally {
    await file.close()
  }
  const name = basename(path, extname(path))
  const samples = await hasPool(path, name, decoded.samples).catch(() => false)
  return { name, path, presets: decoded.presets, samples }
}

export async function findBank() {
  const roots = new Set([
    process.env['ProgramFiles(x86)'],
    process.env.ProgramFiles,
    process.env.ProgramW6432,
  ])
  let fallback = null
  for (const root of roots) {
    if (!root) continue
    const central = join(root, 'Creative Professional', 'E-MU Sound Central')
    for (const name of ['Proteus X Composer v2.0.1', 'Proteus X Composer']) {
      const file = name + '.exb'
      // The factory folder and bank inside it both end in .exb.
      for (const folder of [file, 'Proteus X Composer', '']) {
        const bank = await readBank(join(central, folder, file)).catch(() => null)
        if (bank?.samples) return bank
        fallback ??= bank
      }
    }
  }
  return fallback
}
