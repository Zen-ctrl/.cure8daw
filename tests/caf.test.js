import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeCAF, isCAF } from '../src/caf.js'
const ctx = {
  createBuffer: (channels, frames, rate) => {
    const data = Array.from({ length: channels }, () => new Float32Array(frames))
    return { channels, frames, rate, getChannelData: (i) => data[i] }
  },
}
function pcm(bits, flags, samples, unknown = false) {
  const b = Buffer.alloc(68 + samples.length)
  b.write('caff')
  b.writeUInt16BE(1, 4)
  b.write('desc', 8)
  b.writeBigInt64BE(32n, 12)
  b.writeDoubleBE(48000, 20)
  b.write('lpcm', 28)
  for (const [i, v] of [flags, bits / 4, 1, 2, bits].entries()) b.writeUInt32BE(v, 32 + i * 4)
  b.write('data', 52)
  b.writeBigInt64BE(unknown ? -1n : BigInt(4 + samples.length), 56)
  Buffer.from(samples).copy(b, 68)
  return b
}
test('Logic CAF audio supports packed integer stereo in both byte orders', () => {
  for (const bits of [8, 16, 24, 32])
    for (const little of [false, true]) {
      const payload = Buffer.alloc(bits / 4)
      const write = little ? 'writeIntLE' : 'writeIntBE'
      payload[write](-(2 ** (bits - 1)), 0, bits / 8)
      payload[write](2 ** (bits - 2), bits / 8, bits / 8)
      const b = pcm(bits, little ? 2 : 0, payload, little)
      assert.ok(isCAF(b))
      const buf = decodeCAF(ctx, b)
      assert.equal(buf.getChannelData(0)[0], -1)
      assert.equal(buf.getChannelData(1)[0], 0.5)
      assert.equal(buf.rate, 48000)
    }
})
test('CAF float data is finite, complete, and checked before use', () => {
  const payload = Buffer.alloc(8)
  payload.writeFloatLE(0.375)
  const b = pcm(32, 3, payload)
  assert.equal(decodeCAF(ctx, b).getChannelData(0)[0], 0.375)
  assert.throws(() => decodeCAF(ctx, b.subarray(0, -1)))
  b.writeFloatLE(NaN, 68)
  assert.throws(() => decodeCAF(ctx, b))
  b.write('alac', 28)
  assert.throws(() => decodeCAF(ctx, b), /Compressed/)
})
