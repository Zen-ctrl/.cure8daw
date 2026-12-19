// Apple AIFF and AIFF-C, decoded at the original rate for AudioBufferSourceNode.
// https://developer.apple.com/library/archive/documentation/mac/pdf/Sound/Sound_Manager.pdf
function view(bytes) {
  return ArrayBuffer.isView(bytes)
    ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    : new DataView(bytes)
}

function tag(data, offset) {
  const word = data.getUint32(offset)
  return String.fromCharCode(word >>> 24, (word >>> 16) & 255, (word >>> 8) & 255, word & 255)
}

// Project assets can arrive without filenames.
export function isAIFF(bytes) {
  if (!bytes || bytes.byteLength < 12) return false
  const data = view(bytes)
  if (tag(data, 0) !== 'FORM') return false
  const kind = tag(data, 8)
  return kind === 'AIFF' || kind === 'AIFC'
}

function readRate(data, offset) {
  // 80-bit extended float with an explicit leading integer bit.
  const exponent = data.getUint16(offset)
  const high = data.getUint32(offset + 2)
  const low = data.getUint32(offset + 6)
  const hz = (high + low / 2 ** 32) * 2 ** (exponent - 16383 - 31)
  if (high < 0x80000000 || !(hz >= 3000 && hz <= 384000)) {
    throw Error('Invalid or unsupported AIFF sample rate.')
  }
  return hz
}

function sampleReader(data, codec, bits) {
  if (codec === 'fl32' || codec === 'FL32' || codec === 'fl64' || codec === 'FL64') {
    if (bits !== Number(codec.slice(2))) throw Error('AIFF-C float width does not match its codec.')
    // Preserve headroom while keeping non-finite values out of the mixing graph.
    return (p) => {
      const n = bits === 32 ? data.getFloat32(p) : Math.fround(data.getFloat64(p))
      return Number.isFinite(n) ? n : 0
    }
  }
  if (codec === 'raw ' && bits === 8) return (p) => (data.getUint8(p) - 128) / 128
  if (!['NONE', 'twos', 'sowt'].includes(codec)) {
    throw Error('Unsupported AIFF-C encoding. Export the source as uncompressed PCM or floating point.')
  }
  const le = codec === 'sowt'
  // A partial-byte PCM sample is left justified in the smallest whole-byte container.
  switch (Math.ceil(bits / 8)) {
    case 1:
      return (p) => data.getInt8(p) / 128
    case 2:
      return (p) => data.getInt16(p, le) / 32768
    case 3:
      return le
        ? (p) => (data.getInt16(p + 1, true) * 256 + data.getUint8(p)) / 8388608
        : (p) => (data.getInt16(p) * 256 + data.getUint8(p + 2)) / 8388608
    case 4:
      return (p) => data.getInt32(p, le) / 2147483648
    default:
      throw Error('Unsupported AIFF PCM sample width.')
  }
}

/** Synchronously decode an ArrayBuffer or typed-array slice into a Web Audio buffer. */
export function decodeAIFF(ctx, arrayBuffer) {
  if (!isAIFF(arrayBuffer)) throw Error('Expected an AIFF or AIFF-C file.')
  const data = view(arrayBuffer)
  const aifc = tag(data, 8) === 'AIFC'
  const end = 8 + data.getUint32(4)
  if (end < 12 || end > data.byteLength) throw Error('Invalid or truncated AIFF container.')

  let comm, samples, soundEnd
  // Metadata can precede, separate or follow the two audio chunks.
  for (let p = 12; p < end;) {
    if (p + 8 > end) throw Error('Truncated AIFF chunk header.')
    const kind = tag(data, p)
    const size = data.getUint32(p + 4)
    const body = p + 8
    if (body + size > end) throw Error('Truncated AIFF chunk.')
    if (kind === 'COMM') {
      if (comm || size < (aifc ? 22 : 18)) throw Error('Invalid AIFF COMM chunk.')
      comm = body
    } else if (kind === 'SSND') {
      if (samples || size < 8) throw Error('Invalid AIFF SSND chunk.')
      samples = body + 8 + data.getUint32(body)
      soundEnd = body + size
      if (samples > soundEnd) throw Error('Invalid AIFF sound offset.')
    }
    p = body + size + (size & 1)
  }
  if (!comm || !samples) throw Error('Missing AIFF COMM or SSND chunk.')

  const channels = data.getUint16(comm)
  const frames = data.getUint32(comm + 2)
  const bits = data.getUint16(comm + 6)
  const rate = readRate(data, comm + 8)
  const codec = aifc ? tag(data, comm + 18) : 'NONE'
  const read = sampleReader(data, codec, bits)
  const width = Math.ceil(bits / 8)
  const stride = channels * width
  if (channels < 1 || channels > 32 || !frames) throw Error('Invalid AIFF channel or frame count.')
  if (frames * stride > soundEnd - samples) throw Error('Truncated AIFF sample data.')
  if (frames * channels * 4 > 512 * 1024 * 1024) throw Error('Decoded AIFF exceeds 512 MB.')

  const audio = ctx.createBuffer(channels, frames, rate)
  for (let ch = 0; ch < channels; ch++) {
    const out = audio.getChannelData(ch)
    let p = samples + ch * width
    for (let i = 0; i < frames; i++, p += stride) out[i] = read(p)
    ctx.commitChannel?.(audio, ch, out)
  }
  return audio
}
