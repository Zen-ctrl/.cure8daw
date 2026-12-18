// Read a few scalar fields from the root dictionary. Ignore object graphs,
// paths, aliases, blobs and nested collections. No external entity loading.
import { SaxesParser } from 'saxes'
const keys = new Set([
  'ActiveVariant',
  'LastSavedFrom',
  'BeatsPerMinute',
  'SongKey',
  'SongGenderKey',
  'SongSignatureNumerator',
  'SongSignatureDenominator',
  'NumberOfTracks',
])
export function metadata(bytes) {
  if (!bytes || bytes.length > 2 * 1024 * 1024) return {}
  const values = {}
  try {
    if (bytes.toString('ascii', 0, 8) === 'bplist00') {
      const tail = bytes.length - 32
      const integer = (pos, n) => {
        if (n < 1 || n > 8 || pos < 0 || pos + n > bytes.length) throw Error()
        const x = n === 8 ? Number(bytes.readBigUInt64BE(pos)) : bytes.readUIntBE(pos, n)
        if (!Number.isSafeInteger(x)) throw Error()
        return x
      }
      const width = bytes[tail + 6],
        ref = bytes[tail + 7],
        count = integer(tail + 8, 8),
        table = integer(tail + 24, 8)
      if (
        !count ||
        count > 100000 ||
        !width ||
        width > 8 ||
        !ref ||
        ref > 8 ||
        table < 8 ||
        table + count * width > tail
      )
        return {}
      function object(index) {
        if (index >= count) throw Error()
        let offset = integer(table + index * width, width)
        if (offset < 8 || offset >= table) throw Error()
        const type = bytes[offset] >> 4
        let size = bytes[offset++] & 15
        if (size === 15 && type >= 4) {
          if (bytes[offset] >> 4 !== 1) throw Error()
          const n = 2 ** (bytes[offset++] & 15)
          size = integer(offset, n)
          offset += n
        }
        return { type, size, offset }
      }
      function scalar(pos) {
        const { type, size, offset } = object(integer(pos, ref))
        if (type === 1 && size <= 3) return integer(offset, 2 ** size)
        if (type === 2 && size === 3) return bytes.readDoubleBE(offset)
        if (type === 2 && size === 2) return bytes.readFloatBE(offset)
        if (size > 256) return
        if (type === 5 || type === 7) return bytes.toString('utf8', offset, offset + size)
        if (type === 6)
          return Buffer.from(bytes.subarray(offset, offset + size * 2))
            .swap16()
            .toString('utf16le')
      }
      const root = object(integer(tail + 16, 8))
      if (root.type !== 13 || root.size > 2048 || root.offset + root.size * 2 * ref > table) return {}
      for (let i = 0; i < root.size; i++) {
        const at = root.offset + i * ref,
          key = scalar(at)
        if (keys.has(key)) values[key] = scalar(at + root.size * ref)
      }
    } else {
      let level = 0,
        key = '',
        text = ''
      const parser = new SaxesParser()
      parser.on('doctype', (v) => {
        if (v.includes('[')) throw Error()
      })
      parser.on('opentag', () => {
        if (++level > 64) throw Error()
        text = ''
      })
      parser.on('text', (v) => {
        if (level === 3) text += v.slice(0, 256)
      })
      parser.on('closetag', ({ name }) => {
        if (level-- !== 3) return
        if (name === 'key') key = text.trim()
        else {
          if (keys.has(key) && ['integer', 'real', 'string'].includes(name))
            values[key] = name === 'string' ? text.trim() : Number(text.trim())
          key = ''
        }
      })
      parser.write(bytes.toString('utf8')).close()
    }
    return values
  } catch {
    return {}
  }
}
