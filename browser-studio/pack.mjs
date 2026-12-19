// Reproducible ZIP32 for a small, flat map of vetted in-memory package files.
// Require Node 22.2+ for node:zlib.crc32. Do not include local mtimes or paths.
import assert from 'node:assert/strict'
import { crc32, deflateRawSync } from 'node:zlib'

export function zip(files) {
  const data = []
  const directory = []
  let offset = 0
  for (const path of Array.from(files.keys()).sort()) {
    assert(/^[a-zA-Z0-9-][a-zA-Z0-9_.\-/]*$/.test(path) && !path.includes('..'))
    const name = Buffer.from(path)
    const bytes = files.get(path)
    const compressed = deflateRawSync(bytes, { level: 9 })
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50)
    local.writeUInt16LE(20, 4) // minimum ZIP version 2.0
    local.writeUInt16LE(8, 8) // raw DEFLATE
    local.writeUInt16LE(33, 12) // 1980-01-01
    local.writeUInt32LE(crc32(bytes), 14)
    local.writeUInt32LE(compressed.length, 18)
    local.writeUInt32LE(bytes.length, 22)
    local.writeUInt16LE(name.length, 26)
    data.push(local, name, compressed)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50)
    central.writeUInt16LE(20, 4)
    local.copy(central, 6, 4)
    central.writeUInt32LE(offset, 42)
    directory.push(central, name)
    offset += local.length + name.length + compressed.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(files.size, 8)
  end.writeUInt16LE(files.size, 10)
  end.writeUInt32LE(directory.reduce((sum, item) => sum + item.length, 0), 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...data, ...directory, end])
}
