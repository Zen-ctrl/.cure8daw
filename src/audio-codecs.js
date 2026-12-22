// Synchronous primitives inside an isolated worker. Each job gets a new WASM
// heap and one virtual file. No FFmpeg command line, URLs or user file paths.
import factory from '../assets/audio-libav.js'
import { validateExportFormat } from './export-format.js'

const digest = '776274a707af3ba9b4f80e7c2ad34df4c650383b85d34bb019d74eb9e3997c65'
export async function openCodec(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('') !== digest)
    throw Error('Damaged audio codec. Reinstall CURE8.')
  return factory({ wasmBinary: bytes, printErr: () => {} })
}

const maxBytes = 512 * 1024 ** 2
const finite = (x) => (Number.isFinite(x) ? x : 0)
const limit = (x) => Math.max(-1, Math.min(1, x))
const noise = () => Math.random() - Math.random()
function quantize(x, bits, dither) {
  const scale = 2 ** (bits - 1)
  const q = Math.round(x * scale + (dither ? noise() : 0))
  return Math.max(-scale, Math.min(scale - 1, q))
}

// AIFF's COMM sample rate is an 80-bit extended float, including the leading bit.
function pcmHeader({ format, channels, rate, bits }, length) {
  const data = length * channels * (bits / 8)
  const aiff = format === 'aiff'
  const start = aiff ? 54 : bits === 32 ? 58 : 44
  const size = start + data + (data % 2)
  if (size > maxBytes) throw Error('Choose a smaller file or a lower sample rate.')
  const bytes = new Uint8Array(size)
  const v = new DataView(bytes.buffer)
  const tag = (pos, name) => bytes.set(new TextEncoder().encode(name), pos)
  if (aiff) {
    tag(0, 'FORM')
    v.setUint32(4, size - 8)
    tag(8, 'AIFFCOMM')
    v.setUint32(16, 18)
    v.setUint16(20, channels)
    v.setUint32(22, length)
    v.setUint16(26, bits)
    const exp = 31 - Math.clz32(rate)
    v.setUint16(28, 16383 + exp)
    v.setUint32(30, rate * 2 ** (31 - exp))
    tag(38, 'SSND')
    v.setUint32(42, data + 8)
  } else {
    const stride = channels * (bits / 8)
    tag(0, 'RIFF')
    v.setUint32(4, size - 8, true)
    tag(8, 'WAVEfmt ')
    v.setUint32(16, bits === 32 ? 18 : 16, true)
    v.setUint16(20, bits === 32 ? 3 : 1, true)
    v.setUint16(22, channels, true)
    v.setUint32(24, rate, true)
    v.setUint32(28, stride * rate, true)
    v.setUint16(32, stride, true)
    v.setUint16(34, bits, true)
    if (bits === 32) {
      tag(38, 'fact')
      v.setUint32(42, 4, true)
      v.setUint32(46, length, true)
    }
    tag(start - 8, 'data')
    v.setUint32(start - 4, data, true)
  }
  return { bytes, v, start }
}

function pcmWriter(settings, length) {
  const { bits, channels, dither, format } = settings
  const { bytes, v, start } = pcmHeader(settings, length)
  const le = format === 'wav'
  let at = start
  return {
    block: 65536,
    write(planes) {
      for (let i = 0; i < planes[0].length; i++) {
        for (let ch = 0; ch < channels; ch++) {
          const x = planes[ch][i]
          if (bits === 32) v.setFloat32(at, x, le)
          else {
            const q = quantize(x, bits, dither)
            if (bits === 16) v.setInt16(at, q, le)
            else {
              bytes[at + (le ? 0 : 2)] = q
              bytes[at + 1] = q >> 8
              bytes[at + (le ? 2 : 0)] = q >> 16
            }
          }
          at += bits / 8
        }
      }
    },
    finish: () => bytes,
  }
}

function adts(packet, rate, channels) {
  // One MPEG-4 AAC-LC access unit per ADTS frame, no CRC, variable fullness.
  const size = packet.length + 7
  if (size > 8191) throw Error('AAC frame is too large.')
  const index = rate === 48000 ? 3 : 4
  const frame = new Uint8Array(size)
  frame.set([255, 241, 64 | (index << 2), (channels << 6) | (size >> 11), size >> 3, (size << 5) | 31, 252])
  frame.set(packet, 7)
  return frame
}

function compressedWriter(av, settings) {
  const { format, rate, channels, bits, dither, bitrate, compression } = settings
  const layout = channels === 1 ? 4 : 3
  const flac = format === 'flac'
  const aac = format === 'aac'
  // AV_SAMPLE_FMT_S16, S32, FLT and FLTP respectively.
  const fmt = flac ? (bits === 16 ? 1 : 2) : format === 'opus' ? 3 : 8
  const codec = { mp3: 'libmp3lame', aac: 'aac', flac: 'flac', ogg: 'libvorbis', opus: 'libopus' }[format]
  const ctx = { channels, channel_layout: layout, sample_rate: rate, sample_fmt: fmt }
  if (!flac) ctx.bit_rate = bitrate * 1000
  const options = flac ? { compression_level: String(compression) } : {}
  const [, c, frame, pkt, size] = av.ff_init_encoder(codec, { ctx, time_base: [1, rate], options })
  if (!(size > 0 && size <= 65536)) throw Error('Unexpected encoder frame size.')
  const filename = 'encoded.' + format
  const parts = []
  let total = 0,
    pts = 0,
    oc,
    pb
  if (!aac) {
    const muxer = format === 'opus' ? 'ogg' : format
    ;[oc, , pb] = av.ff_init_muxer({ filename, open: true, format_name: muxer }, [[c, 1, rate]])
    if (av.avformat_write_header(oc, 0) < 0) throw Error('Could not start the audio container.')
  }
  function mux(packets) {
    for (const p of packets) {
      p.stream_index = 0
      if (aac) parts.push(adts(p.data, rate, channels))
      total += p.data.length + (aac ? 7 : 0)
      if (total > maxBytes) throw Error('The encoded file exceeds 512 MiB.')
    }
    if (!aac) av.ff_write_multi(oc, pkt, packets)
  }
  return {
    block: Math.floor(65536 / size) * size,
    write(planes) {
      const frames = []
      const n = planes[0].length
      for (let start = 0; start < n; start += size) {
        const end = Math.min(start + size, n)
        let data
        if (fmt === 8) data = planes.map((p) => p.subarray(start, end))
        else {
          const Type = flac ? (bits === 16 ? Int16Array : Int32Array) : Float32Array
          data = new Type((end - start) * channels)
          let k = 0
          for (let i = start; i < end; i++)
            for (let ch = 0; ch < channels; ch++) {
              const x = planes[ch][i]
              data[k++] = flac ? quantize(x, bits, dither) * (bits === 24 ? 256 : 1) : limit(x)
            }
        }
        frames.push({ pts, data, format: fmt, sample_rate: rate, channels, channel_layout: layout })
        pts += end - start
      }
      mux(av.ff_encode_multi(c, frame, pkt, frames, false))
    },
    finish() {
      mux(av.ff_encode_multi(c, frame, pkt, [], true))
      if (!aac) {
        if (av.av_write_trailer(oc) < 0) throw Error('Could not finish the audio container.')
        av.ff_free_muxer(oc, pb)
      }
      av.ff_free_encoder(c, frame, pkt)
      if (!aac) return av.readFile(filename)
      const bytes = new Uint8Array(total)
      let pos = 0
      for (const part of parts) {
        bytes.set(part, pos)
        pos += part.length
      }
      return bytes
    },
  }
}

export function createWriter(av, settings, length, gain = 1) {
  validateExportFormat(settings)
  if (
    !Number.isInteger(length) ||
    length < 1 ||
    length > Math.min(86400000, settings.rate * 1800) ||
    !Number.isFinite(gain) ||
    gain <= 0
  )
    throw Error('Choose up to 30 minutes and 86.4 million audio frames.')
  const lossless = ['wav', 'aiff', 'flac'].includes(settings.format)
  const writer =
    lossless && settings.format !== 'flac' ? pcmWriter(settings, length) : compressedWriter(av, settings)
  let pos = 0
  return {
    block: writer.block,
    write(input) {
      const n = Math.min(writer.block, length - pos)
      if (
        !n ||
        ![1, 2].includes(input.length) ||
        input.some((p) => !(p instanceof Float32Array) || p.length !== n)
      )
        throw Error('Incomplete audio block.')
      const left = input[0],
        right = input[1] ?? left
      const output = [left]
      if (settings.channels === 2) output.push(right === left ? new Float32Array(n) : right)
      for (let i = 0; i < n; i++) {
        const a = finite(left[i]),
          b = finite(right[i])
        const l = (settings.channels === 1 ? (a + b) * 0.5 : a) * gain
        left[i] = lossless ? l : limit(l)
        if (settings.channels === 2) output[1][i] = lossless ? b * gain : limit(b * gain)
      }
      writer.write(output)
      pos += n
    },
    finish() {
      if (pos !== length) throw Error('Incomplete audio input.')
      const bytes = writer.finish()
      if (!bytes?.length || bytes.length > maxBytes) throw Error('Unexpected encoded size.')
      return bytes
    },
  }
}
