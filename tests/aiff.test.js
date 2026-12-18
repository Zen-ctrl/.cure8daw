import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodeAIFF, isAIFF } from '../src/aiff.js'

const context = {
  createBuffer(numberOfChannels, length, sampleRate) {
    const planes = Array.from({ length: numberOfChannels }, () => new Float32Array(length))
    return { numberOfChannels, length, sampleRate, getChannelData: (i) => planes[i] }
  },
}

function chunk(name, body) {
  const b = Buffer.alloc(8 + body.length + (body.length & 1))
  b.write(name)
  b.writeUInt32BE(body.length, 4)
  body.copy(b, 8)
  return b
}

function fixture({
  codec,
  bits = 16,
  channels = 1,
  frames = 1,
  pcm = '0000',
  rate = '400eac44000000000000',
  offset = 0,
  reverse = false,
  extra = [],
} = {}) {
  const comm = Buffer.alloc(codec ? 24 : 18)
  comm.writeUInt16BE(channels)
  comm.writeUInt32BE(frames, 2)
  comm.writeUInt16BE(bits, 6)
  comm.write(rate, 8, 'hex')
  if (codec) comm.write(codec, 18)
  const ssnd = Buffer.alloc(8 + offset + pcm.length / 2)
  ssnd.writeUInt32BE(offset)
  ssnd.fill(0x55, 8, 8 + offset)
  ssnd.write(pcm, 8 + offset, 'hex')
  const parts = [chunk('COMM', comm), chunk('NAME', Buffer.from('odd')), chunk('SSND', ssnd)]
  if (reverse) parts.reverse()
  if (codec) parts.unshift(chunk('FVER', Buffer.from('a2805140', 'hex')))
  return chunk('FORM', Buffer.concat([Buffer.from(codec ? 'AIFC' : 'AIFF'), ...parts, ...extra]))
}

const samples = (audio, channel = 0) => [...audio.getChannelData(channel)]

test('AIFF signed stereo, 80-bit rate, odd metadata padding and SSND offset', () => {
  const data = fixture({ channels: 2, frames: 3, pcm: '80007fff0000ffff4000c000', offset: 3 })
  const bytes = Uint8Array.from(data).buffer
  assert.equal(isAIFF(bytes), true)
  const audio = decodeAIFF(context, bytes)
  assert.equal(audio.sampleRate, 44100)
  assert.equal(audio.numberOfChannels, 2)
  assert.equal(audio.length, 3)
  assert.deepEqual(samples(audio), [-1, 0, 0.5])
  assert.deepEqual(samples(audio, 1), [32767 / 32768, -1 / 32768, -0.5])
})

test('24-bit sign extension, reordered chunks, trailing audio padding and a byte slice', () => {
  const data = fixture({
    frames: 3,
    bits: 24,
    pcm: '800000ffffff7fffff5544',
    reverse: true,
    rate: '400ebb80000000000000',
  })
  const slice = Buffer.concat([Buffer.alloc(7), data, Buffer.alloc(3)]).subarray(7, -3)
  const audio = decodeAIFF(context, slice)
  assert.equal(audio.sampleRate, 48000)
  assert.deepEqual(samples(audio), [-1, -1 / 8388608, 8388607 / 8388608])
})

test('AIFF PCM variants and AIFF-C little-endian PCM', () => {
  const cases = [
    [undefined, 8, '8040', [-1, 0.5]],
    [undefined, 20, 'fffff0400000', [-1 / 524288, 0.5]],
    [undefined, 32, '8000000000000001', [-1, 1 / 2147483648]],
    ['NONE', 16, 'c0004000', [-0.5, 0.5]],
    ['twos', 16, '80000001', [-1, 1 / 32768]],
    ['raw ', 8, '0080', [-1, 0]],
    ['sowt', 16, '00800100', [-1, 1 / 32768]],
    ['sowt', 24, '000080ffffff', [-1, -1 / 8388608]],
    ['sowt', 32, '0000008001000000', [-1, 1 / 2147483648]],
  ]
  for (const [codec, bits, pcm, expected] of cases) {
    const audio = decodeAIFF(context, fixture({ codec, bits, frames: 2, pcm }))
    assert.deepEqual(samples(audio), expected, [codec, bits].join(' '))
  }
})

test('AIFF-C float keeps headroom and silences NaN and infinity', () => {
  for (const codec of ['fl32', 'FL32', 'fl64', 'FL64']) {
    const bits = Number(codec.slice(2))
    const values = [1.25, -0.75, NaN, Infinity, -Infinity]
    if (bits === 64) values.push(Number.MAX_VALUE)
    const bytes = Buffer.alloc((bits / 8) * values.length)
    const write = bits === 32 ? 'writeFloatBE' : 'writeDoubleBE'
    values.forEach((value, i) => bytes[write](value, (i * bits) / 8))
    const audio = decodeAIFF(
      context,
      fixture({ codec, bits, frames: values.length, pcm: bytes.toString('hex') }),
    )
    assert.deepEqual(samples(audio), [1.25, -0.75, ...Array(values.length - 2).fill(0)])
  }
})

test('format detection excludes unrelated audio containers', () => {
  for (const bytes of [
    undefined,
    new ArrayBuffer(2),
    Buffer.from('FORM0000ILBM'),
    Buffer.from('RIFF0000WAVE'),
  ]) {
    assert.equal(isAIFF(bytes), false)
    assert.throws(() => decodeAIFF(context, bytes), /Expected an AIFF/)
  }
})

test('malformed lengths, rates and unsupported compression fail before allocation', () => {
  const invalidOffset = fixture()
  invalidOffset.writeUInt32BE(123, invalidOffset.indexOf('SSND') + 8)
  const shortChunk = fixture()
  shortChunk.writeUInt32BE(0xffffffff, shortChunk.indexOf('COMM') + 4)
  const errors = [
    [invalidOffset, /offset/],
    [shortChunk, /Truncated AIFF chunk/],
    [fixture().subarray(0, -1), /truncated AIFF container/],
    [fixture({ frames: 0xffffffff }), /sample data/],
    [fixture({ channels: 33 }), /channel/],
    [fixture({ bits: 0 }), /width/],
    [fixture({ rate: '00000000000000000000' }), /rate/],
    [fixture({ rate: 'c00eac44000000000000' }), /rate/],
    [fixture({ codec: 'ima4' }), /encoding/],
    [fixture({ codec: 'fl32', bits: 16 }), /width/],
    [fixture({ extra: [chunk('COMM', Buffer.alloc(18))] }), /COMM/],
    [fixture({ extra: [chunk('SSND', Buffer.alloc(8))] }), /SSND/],
  ]
  for (const [input, pattern] of errors) assert.throws(() => decodeAIFF(null, input), pattern)
})
