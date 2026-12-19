// Apple Core Audio Format. The chunk headers and audio description are
// big-endian. The audio payload has its own byte-order flag.
// https://developer.apple.com/library/archive/documentation/MusicAudio/Reference/CAFSpec/CAF_spec/CAF_spec.html
export const isCAF = (b) => b?.length >= 4 && b[0] === 99 && b[1] === 97 && b[2] === 102 && b[3] === 102
export function decodeCAF(ctx, b) {
  if (!isCAF(b) || b.byteLength < 52) throw Error('Invalid CAF header.')
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const u = (i) => d.getUint32(i)
  if (d.getUint16(4) !== 1 || d.getUint16(6) !== 0 || u(8) !== 0x64657363 || d.getBigInt64(12) !== 32n)
    throw Error('Unsupported CAF description.')
  if (u(28) !== 0x6c70636d)
    throw Error('Compressed CAF audio is unsupported. Relink an uncompressed recording.')
  const rate = d.getFloat64(20),
    flags = u(32),
    stride = u(36),
    channels = u(44),
    bits = u(48),
    width = bits / 8,
    le = !!(flags & 2),
    fp = !!(flags & 1)
  if (
    !(rate >= 8000 && rate <= 192000) ||
    !channels ||
    channels > 32 ||
    u(40) !== 1 ||
    stride !== width * channels ||
    flags & ~3 ||
    !(fp ? [32, 64] : [8, 16, 24, 32]).includes(bits)
  )
    throw Error('Unsupported CAF PCM format.')
  let offset = 0,
    length = 0
  for (let pos = 52; pos < b.length;) {
    if (pos + 12 > b.length) throw Error('Truncated CAF chunk.')
    const id = u(pos),
      size = Number(d.getBigInt64(pos + 4))
    pos += 12
    const n = size === -1 && id === 0x64617461 ? b.length - pos : size
    if (n < 0 || n > b.length - pos) throw Error('Invalid CAF chunk size.')
    if (id === 0x64617461) {
      if (offset || n <= 4) throw Error('Invalid CAF audio chunk.')
      offset = pos + 4
      length = n - 4
    }
    pos += n
  }
  if (!length || length % stride || length / width > 134217728)
    throw Error('Missing, incomplete or oversized CAF samples.')
  const frames = length / stride
  function read(i) {
    if (fp) return bits === 32 ? d.getFloat32(i, le) : d.getFloat64(i, le)
    if (bits === 8) return d.getInt8(i) / 128
    if (bits === 16) return d.getInt16(i, le) / 32768
    if (bits === 32) return d.getInt32(i, le) / 2147483648
    return (
      (le ? d.getInt8(i + 2) * 65536 + d.getUint16(i, true) : d.getInt8(i) * 65536 + d.getUint16(i + 1)) /
      8388608
    )
  }
  const buf = ctx.createBuffer(channels, frames, rate)
  for (let ch = 0; ch < channels; ch++) {
    const out = buf.getChannelData(ch)
    for (let j = 0, i = offset + width * ch; j < frames; j++, i += stride) {
      const x = read(i)
      if (!Number.isFinite(x)) throw Error('Invalid CAF sample.')
      out[j] = x
    }
    ctx.commitChannel?.(buf, ch, out)
  }
  return buf
}
