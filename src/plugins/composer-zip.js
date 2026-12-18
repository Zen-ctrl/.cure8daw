// Read only the factory preset names in the known ProteusVX.zip. This does
// not install software, load the DLL or expose samples from the cabinet.
import { createHash } from 'node:crypto'
import { lstat, open } from 'node:fs/promises'
import { setImmediate } from 'node:timers/promises'
import { inflateRawSync } from 'node:zlib'
import yauzl from 'yauzl'
import { directPath, localBankPath, parseBank } from './banks.js'

const name = 'Proteus X Composer v2.0.1'
const zipSize = 68339935
const digest = '74756b2791d0acef0668c15926d883ee7cacb48e139124ce2f1c63573fe778ca'
const mismatch = 'Choose the original ProteusVX.zip from the linked archive or open an installed .exb bank.'
const invalid = 'The Composer preset index could not be read.'

async function verifiedBytes(path) {
  const info = await lstat(path).catch(() => null)
  if (!info?.isFile() || info.size !== zipSize || !(await directPath(path))) throw Error(mismatch)
  const file = await open(path, 'r')
  try {
    const { dev, ino, size } = await file.stat()
    if (dev !== info.dev || ino !== info.ino || size !== zipSize) throw Error(mismatch)
    // Hash the exact bytes that go to the ZIP parser, even if the file changes on disk.
    const bytes = Buffer.allocUnsafe(zipSize)
    const hash = createHash('sha256')
    for (let offset = 0; offset < bytes.length;) {
      const { bytesRead } = await file.read(bytes, offset, Math.min(1048576, bytes.length - offset), offset)
      if (!bytesRead) throw Error(mismatch)
      hash.update(bytes.subarray(offset, offset + bytesRead))
      offset += bytesRead
    }
    if (hash.digest('hex') !== digest) throw Error(mismatch)
    return bytes
  } finally {
    await file.close()
  }
}

// The verified ZIP has a single-folder MSZIP cabinet. Stop after the block
// containing the final byte of the EXB table of contents.
async function composerIndex(stream) {
  const cab = Buffer.allocUnsafe(10992264)
  let used = 0
  for await (const chunk of stream) {
    used += chunk.copy(cab, used)
    if (used === cab.length) break
  }
  if (used !== cab.length || cab.toString('ascii', 0, 4) !== 'MSCF' || cab.readUInt16LE(42) !== 1)
    throw Error(invalid)
  const filename = cab.indexOf('E-MU Sound Central.Shared\\' + name + '.exb\\' + name + '.exb\0')
  if (filename < 16) throw Error(invalid)
  const start = cab.readUInt32LE(filename - 12)
  const index = Buffer.allocUnsafe(228092)
  let pos = cab.readUInt32LE(36),
    offset = 0,
    dictionary
  // Each compressed block depends on the previous 32 KiB, including the
  // blocks before the EXB. Discard that prefix as we advance the window.
  while (pos + 10 <= cab.length) {
    const next = pos + 8 + cab.readUInt16LE(pos + 4)
    if (next > cab.length || cab.toString('ascii', pos + 8, pos + 10) !== 'CK') throw Error(invalid)
    const block = inflateRawSync(cab.subarray(pos + 10, next), { dictionary, maxOutputLength: 32768 })
    if (block.length !== 32768) throw Error(invalid)
    if (offset + block.length > start)
      block.copy(index, Math.max(0, offset - start), Math.max(0, start - offset))
    offset += block.length
    if (offset >= start + index.length) return parseBank(index, cab.readUInt32LE(filename - 16))
    dictionary = block
    pos = next
    if (offset % 524288 === 0) await setImmediate()
  }
  throw Error(invalid)
}

export async function previewComposer(input) {
  const path = localBankPath(input, '.zip')
  if (!path) throw Error(mismatch)
  const zip = await yauzl.fromBufferPromise(await verifiedBytes(path))
  try {
    for await (const entry of zip.eachEntry()) {
      if (entry.fileName !== 'Proteus VX/ProtVX/Bin.cab') continue
      const presets = await composerIndex(await zip.openReadStreamPromise(entry))
      return { name, path, presets, samples: false, preview: true }
    }
    throw Error(invalid)
  } finally {
    zip.close()
  }
}
