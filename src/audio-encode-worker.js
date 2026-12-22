import { openCodec, createWriter } from './audio-codecs.js'

// The fallback sees only the selected bytes. No URLs, file paths or commands.
export async function decodeBytes(av, input, rate) {
  const bytes = new Uint8Array(input)
  const chunks = []
  let hz = 0,
    channels = 0,
    length = 0
  function collect(frames) {
    for (const f of frames) {
      if (!hz) {
        hz = f.sample_rate
        channels = f.channels
      }
      if (
        f.sample_rate !== hz ||
        f.channels !== channels ||
        !(hz >= 8000 && hz <= 192000) ||
        ![1, 2].includes(channels)
      )
        throw Error('Unsupported or changing sample rate or channel count.')
      const planar = Array.isArray(f.data)
      const count = planar ? f.data[0].length : f.data.length / channels
      if (!Number.isInteger(count) || !count) throw Error('Invalid audio frame.')
      length += count
      if (length / hz > 1800 || (length * rate) / hz > 86400000 || length * channels > 96 * 1024 ** 2)
        throw Error('This recording needs too much memory. Choose a shorter source.')
      const scale = [128, 32768, 2147483648, 1, 1][f.format % 5]
      const offset = f.format % 5 === 0 ? 128 : 0
      const planes = Array.from({ length: channels }, (_, ch) => {
        const p = planar ? f.data[ch] : f.data
        const out = new Float32Array(count)
        for (let i = 0; i < count; i++) out[i] = (p[planar ? i : i * channels + ch] - offset) / scale
        return out
      })
      chunks.push(planes)
    }
  }
  if (bytes[0] === 255 && (bytes[1] & 0xf6) === 0xf0) {
    // ADTS is a packet stream. Decode complete access units only.
    const [, c, pkt, frame] = av.ff_init_decoder('aac')
    for (let i = 0; i < bytes.length;) {
      const n = ((bytes[i + 3] & 3) << 11) + (bytes[i + 4] << 3) + (bytes[i + 5] >> 5)
      if (n < 8 || i + n > bytes.length || bytes[i] !== 255 || (bytes[i + 1] & 0xf6) !== 0xf0)
        throw Error('Invalid or incomplete AAC frame.')
      collect(av.ff_decode_multi(c, pkt, frame, [{ data: bytes.subarray(i, i + n) }], false))
      i += n
    }
    collect(av.ff_decode_multi(c, pkt, frame, [], true))
  } else {
    av.writeFile('input', bytes)
    const [ic, streams] = await av.ff_init_demuxer_file('input')
    const stream = streams.find((s) => s.codec_type === 1)
    if (!stream) throw Error('No supported audio stream.')
    const [, c, pkt, frame] = av.ff_init_decoder(stream.codec_id, stream.codecpar)
    for (;;) {
      const [status, packets] = await av.ff_read_multi(ic, pkt, null, { limit: 65536 })
      const eof = status === -541478725 // AVERROR_EOF
      if (!eof && (status !== -6 || !Object.keys(packets).length)) throw Error('Incomplete audio stream.')
      for (const p of packets[stream.index] ?? []) collect(av.ff_decode_multi(c, pkt, frame, [p], false))
      if (eof) break
    }
    collect(av.ff_decode_multi(c, pkt, frame, [], true))
  }
  if (!length) throw Error('No audio samples decoded.')
  return { channels, rate: hz, length, chunks }
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  let writer
  self.onmessage = async ({ data }) => {
    try {
      if (data.op === 'begin') {
        writer = createWriter(
          data.engine ? await openCodec(data.engine) : null,
          data.settings,
          data.length,
          data.gain,
        )
        self.postMessage({ block: writer.block })
      } else if (data.op === 'write') {
        writer.write(data.planes)
        self.postMessage({})
      } else if (data.op === 'finish') {
        const bytes = writer.finish()
        self.postMessage({ bytes }, [bytes.buffer])
      } else if (data.op === 'decode') {
        const result = await decodeBytes(await openCodec(data.engine), data.data, data.rate)
        self.postMessage(
          result,
          result.chunks.flatMap((planes) => planes.map((p) => p.buffer)),
        )
      } else throw Error('Unexpected audio operation.')
    } catch (e) {
      self.postMessage({ error: e.message || 'Could not process this audio.' })
    }
  }
}
