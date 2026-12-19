// Just the binary operations used by the FL Studio and MIDI readers and
// MIDI writer. A subarray stays a view, including its nonzero byte offset.
const utf8 = new TextEncoder()
const decoders = { utf8: new TextDecoder(), utf16le: new TextDecoder('utf-16le') }
export class FileBytes extends Uint8Array {
  #view
  get view() {
    return (this.#view ??= new DataView(this.buffer, this.byteOffset, this.byteLength))
  }
  readUInt16BE(p) {
    return this.view.getUint16(p)
  }
  readUInt16LE(p) {
    return this.view.getUint16(p, true)
  }
  readUInt32BE(p) {
    return this.view.getUint32(p)
  }
  readUInt32LE(p) {
    return this.view.getUint32(p, true)
  }
  readInt8(p) {
    return this.view.getInt8(p)
  }
  readInt32LE(p) {
    return this.view.getInt32(p, true)
  }
  readFloatLE(p) {
    return this.view.getFloat32(p, true)
  }
  readUIntBE(p, n) {
    if (n !== 3) throw Error('Unsupported MIDI tempo.')
    return this.readUInt16BE(p) * 256 + this.view.getUint8(p + 2)
  }
  readUIntLE(p, n) {
    if (n === 1) return this.view.getUint8(p)
    if (n === 2) return this.readUInt16LE(p)
    if (n === 4) return this.readUInt32LE(p)
    throw Error('Unsupported FL event size.')
  }
  toString(format = 'utf8', from, to) {
    const bytes = this.subarray(from, to)
    if (format === 'ascii' || format === 'latin1') {
      if (bytes.length > 64) throw Error('Invalid binary tag.')
      return String.fromCharCode(...bytes)
    }
    return decoders[format].decode(bytes)
  }
  write(tag) {
    this.set(utf8.encode(tag))
  }
  writeUInt16BE(value, offset = 0) {
    this.view.setUint16(offset, value)
  }
  writeUInt32BE(value, offset = 0) {
    this.view.setUint32(offset, value)
  }
  static alloc(size) {
    return new FileBytes(size)
  }
  static allocUnsafe(size) {
    return new FileBytes(size)
  }
  static from(data) {
    return new FileBytes(typeof data === 'string' ? utf8.encode(data) : data)
  }
  static concat(parts) {
    const out = new FileBytes(parts.reduce((n, bytes) => n + bytes.length, 0))
    let pos = 0
    for (const bytes of parts) {
      out.set(bytes, pos)
      pos += bytes.length
    }
    return out
  }
}
