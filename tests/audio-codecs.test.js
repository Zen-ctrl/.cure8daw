import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createWriter, openCodec } from '../src/audio-codecs.js'
import { decodeBytes } from '../src/audio-encode-worker.js'

const engine = await readFile(new URL('../assets/audio-libav.wasm', import.meta.url))
const base = { channels: 2, rate: 48000, bits: 16, dither: false, normalization: 'off' }
const tone = (n, f) =>
  Float32Array.from({ length: n }, (_, i) => 0.35 * Math.sin((i * f * 2 * Math.PI) / base.rate))
function encode(av, settings, planes) {
  const w = createWriter(av, settings, planes[0].length)
  for (let i = 0; i < planes[0].length; i += w.block) w.write(planes.map((p) => p.slice(i, i + w.block)))
  return w.finish()
}

test('WAV and AIFF align odd-sized payloads and preserve opposite endian sample words', () => {
  for (const format of ['wav', 'aiff'])
    for (const bits of [16, 24]) {
      const out = encode(null, { ...base, channels: 1, bits, format }, [Float32Array.of(-1, 0, 0.5)])
      const wave = format === 'wav',
        offset = wave ? 44 : 54
      const view = new DataView(out.buffer)
      assert.equal(view.getUint32(4, wave), out.length - 8)
      assert.equal(out.length, offset + (bits === 24 ? 10 : 6))
      assert.equal(view.getUint32(offset - (wave ? 4 : 12), wave), (3 * bits) / 8 + (wave ? 0 : 8))
      assert.equal(out[offset + (wave ? bits / 8 - 1 : 0)], 128)
      assert.equal(out[offset + bits / 4 + (wave ? bits / 8 - 1 : 0)], 64)
      if (bits === 24) assert.equal(out.at(-1), 0)
    }
})

test('float WAV preserves headroom, duplicates mono and averages stereo on request', () => {
  const fmt = { ...base, format: 'wav', bits: 32 }
  const bytes = encode(null, fmt, [Float32Array.of(1.25, -0.25, NaN)])
  assert.equal(new DataView(bytes.buffer).getUint32(46, true), 3)
  assert.deepEqual([...new Float32Array(bytes.slice(58).buffer)], [1.25, 1.25, -0.25, -0.25, 0, 0])
  const down = encode(null, { ...fmt, channels: 1 }, [Float32Array.of(0.25), Float32Array.of(-0.75)])
  assert.equal(new DataView(down.buffer).getFloat32(58, true), -0.25)
})

for (const [format, signature] of Object.entries({
  flac: 'fLaC',
  mp3: 'ID3',
  ogg: 'OggS',
  opus: 'OggS',
  aac: '',
})) {
  test(format + ' handles a partial final block and decodes two distinct tones', async () => {
    const av = await openCodec(engine),
      n = 24037
    const src = [tone(n, 440), tone(n, 659)]
    const settings = format === 'flac' ? { bits: 24, compression: 8 } : { bitrate: 192 }
    const out = encode(av, { ...base, format, ...settings }, src)
    if (signature) assert.equal(Buffer.from(out.subarray(0, signature.length)).toString(), signature)
    else assert.equal(out[0], 255)
    const audio = await decodeBytes(av, out, base.rate)
    assert.equal(audio.rate, base.rate)
    assert.equal(audio.channels, 2)
    assert.ok(Math.abs(audio.length - n) <= (format === 'flac' ? 0 : 2100))
    for (const [c, f] of [440, 659].entries()) {
      let i = 0,
        s = 0,
        t = 0
      for (const chunk of audio.chunks)
        for (const value of chunk[c]) {
          if (format === 'flac') assert.ok(Math.abs(src[c][i] - value) <= 2 ** -23)
          const phi = (i++ * 2 * Math.PI * f) / base.rate
          s += value * Math.sin(phi)
          t += value * Math.cos(phi)
        }
      assert.ok((2 * Math.hypot(s, t)) / i > 0.25)
    }
    if (format === 'aac')
      await assert.rejects(decodeBytes(av, out.slice(0, -1), base.rate), /incomplete AAC/i)
  })
}

test('damaged module, oversized renders, invalid settings and interrupted writes fail closed', async () => {
  await assert.rejects(openCodec(engine.slice(1)), /Damaged/)
  const fmt = { ...base, format: 'wav' }
  assert.throws(() => createWriter(null, fmt, 86400001), /30 minutes/)
  assert.throws(() => createWriter(null, { ...fmt, dither: true, bits: 32 }, 5), /Dither/)
  const writer = createWriter(null, fmt, 3)
  assert.throws(() => writer.write([Float32Array.of(1)]), /Incomplete/)
  assert.throws(() => writer.finish(), /Incomplete/)
})
