import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultRender, encodeExport, renderPlan } from '../src/render-options.js'
import { deviceGroups, deviceChoices, midiChannelMatch, inputCheck } from '../src/device-tools.js'
import { encodeMix } from '../src/sound.js'
import { audioDuration } from '../src/cli/audio.js'

function buf(left, right, sampleRate = 44100) {
  const data = [Float32Array.from(left)]
  if (right) data.push(Float32Array.from(right))
  return { length: data[0].length, sampleRate, numberOfChannels: data.length, getChannelData: (i) => data[i] }
}

test('Render options default to the same bytes as a quick export', async () => {
  const source = buf([-2, -1, -0.25, -0.123, 0.74, 1, 5, NaN, Infinity])
  assert.deepEqual(await encodeExport(source, defaultRender), await encodeMix(source))
})

test('All 24 WAV rate, depth and channel combinations round-trip through the native decoder', async () => {
  for (const rate of [44100, 48000, 88200, 96000]) {
    const tone = Float32Array.from({ length: rate / 10 }, (_, n) => 0.25 * Math.sin(0.06 * n))
    for (const bits of [16, 24, 32]) {
      for (const channels of [1, 2]) {
        const options = { ...defaultRender, rate, bits, channels, dither: bits !== 32 }
        const result = await encodeExport(buf(tone, tone, rate), options)
        assert(Math.abs((await audioDuration(result)) - 0.1) < 0.001)
      }
    }
  }
})

test('PCM24 preserves interleaving, polarity and padding for odd mono frames', async () => {
  const pcm = await encodeExport(buf([1, -1], [0, 0.5]), { ...defaultRender, bits: 24 })
  assert.deepEqual([...pcm.subarray(44)], [255, 255, 127, 0, 0, 0, 1, 0, 128, 0, 0, 64])
  const mono = Buffer.from(
    await encodeExport(buf([1, -1, 0], [-1, -1, 1]), { ...defaultRender, bits: 24, channels: 1 }),
  )
  assert.equal(mono.readUInt32LE(4), mono.length - 8)
  assert.equal(mono.readUInt32LE(40), 9)
  assert.equal(mono.readUInt32LE(28), 44100 * 3)
  assert.deepEqual([...mono.subarray(44)], [0, 0, 0, 1, 0, 128, 0, 0, 64, 0])
})

test('32-bit float uses a fact chunk, retains overs and suppresses non-finite samples', async () => {
  const audio = buf([1.25, -0.5, NaN, Infinity], null, 96000)
  const bytes = Buffer.from(await encodeExport(audio, { ...defaultRender, bits: 32, rate: 96000 }))
  assert.equal(bytes.readUInt16LE(20), 3)
  assert.equal(bytes.readUInt16LE(22), 2)
  assert.equal(bytes.readUInt32LE(24), 96000)
  assert.equal(bytes.readUInt16LE(34), 32)
  assert.equal(bytes.toString('ascii', 38, 42), 'fact')
  assert.equal(bytes.readUInt32LE(46), 4)
  assert.equal(bytes.readUInt32LE(54), 32)
  assert.deepEqual(
    Array.from({ length: 8 }, (_, i) => bytes.readFloatLE(58 + 4 * i)),
    [1.25, 1.25, -0.5, -0.5, 0, 0, 0, 0],
  )
})

test('Peak adjustment measures the final mono or stereo signal without changing the source', async () => {
  const source = buf([0.1, 0.4, 0.5], [-0.1, 0.2, -0.5])
  const result = Buffer.from(
    await encodeExport(source, { ...defaultRender, bits: 32, normalization: '-1', channels: 1 }),
  )
  assert.equal(result.readFloatLE(58), 0)
  assert(Math.abs(result.readFloatLE(62) - 10 ** (-1 / 20)) < 1e-6)
  assert.equal(result.readFloatLE(66), 0)
  assert.equal(source.getChannelData(0)[2], 0.5)
  const quiet = await encodeExport(buf([0, 0, 0]), { ...defaultRender, normalization: '-3' })
  assert(quiet.slice(44).every((n) => n === 0))
})

test('Triangular dither affects only encoded PCM with independent samples per channel', async () => {
  const draws = [0.96, 0.1, 0.1, 0.87, 0.6, 0.6, 0.1, 0.5]
  const source = buf([0, 0])
  const result = Buffer.from(
    await encodeExport(source, { ...defaultRender, dither: true }, () => draws.shift()),
  )
  assert.deepEqual([...result.subarray(44)], [1, 0, 255, 255, 0, 0, 0, 0])
  assert.equal(draws.length, 0)
  const stereo = await encodeExport(source, { ...defaultRender, bits: 24 }, () =>
    assert.fail('Dither disabled'),
  )
  assert(stereo.slice(44).every((n) => n === 0))
  await assert.rejects(encodeExport(source, { ...defaultRender, bits: 32, dither: true }), /WAV/)
  await assert.rejects(encodeExport(source, { ...defaultRender, rate: 48000 }), /buffer/)
})

test('Duration, estimated size and buffer limits are checked before rendering', () => {
  const p = { bpm: 120, tracks: [{ clips: [{ start: 2, duration: 18 }] }] }
  assert.deepEqual(renderPlan(p, { ...defaultRender, tail: 1 }), {
    seconds: 11,
    bytes: 44 + 44100 * 11 * 4,
    frames: 44100 * 11,
  })
  for (const change of [
    { rate: 999999 },
    { bits: 12 },
    { channels: 0 },
    { tail: -10 },
    { normalization: '1' },
    { dither: 1 },
  ])
    assert.throws(() => renderPlan(p, { ...defaultRender, ...change }), /WAV/)
  p.tracks[0].clips[0].duration = 3200
  assert.throws(() => renderPlan(p, { ...defaultRender, rate: 96000 }), /memory/)
  assert.throws(() => renderPlan(p, { ...defaultRender, rate: 48000, bits: 32 }), /memory/)
  p.tracks[0].clips[0].duration = 3800
  assert.throws(() => renderPlan(p, defaultRender), /30 minutes/)
})

test('Device groups preserve reviewed order and omit missing, duplicate or disconnected endpoints', () => {
  const devices = [
    { kind: 'audioinput', deviceId: 'b', label: 'Vocal' },
    { kind: 'audioinput', deviceId: 'b', label: 'Alias' },
    { kind: 'audioinput', deviceId: '' },
    { kind: 'audioinput', deviceId: 'a' },
    { kind: 'videoinput', deviceId: 'cam' },
    { kind: 'audiooutput', deviceId: 'speakers', label: 'Speakers' },
  ]
  const midi = {
    inputs: new Map([
      ['one', { id: '1', name: 'Keys' }],
      ['two', { id: '2', state: 'disconnected' }],
    ]),
  }
  const groups = deviceGroups(devices, midi)
  assert.deepEqual(groups, {
    input: [
      { id: 'b', name: 'Vocal' },
      { id: 'a', name: 'Audio input 2' },
    ],
    output: [{ id: 'speakers', name: 'Speakers' }],
    midi: [{ id: '1', name: 'Keys' }],
  })
  assert.match(deviceChoices(groups.input, 'lost', '', 'Default').lost, /Disconnected/)
  assert.equal(deviceChoices(groups.input, 'b', '', 'Default').b, 'Vocal')
  assert.deepEqual(deviceGroups([]).midi, [])
})

test('The channel selector accepts all ports by default and filters channel messages with one-based numbers', () => {
  assert(midiChannelMatch(0x9f, 0))
  assert(midiChannelMatch(0x90, 1))
  assert(midiChannelMatch(0x8f, 16))
  assert(!midiChannelMatch(0x90, 16))
})

test('Explicit microphone check releases even on errors and late permission responses', async () => {
  const token = new AbortController()
  let stopped = 0
  const devices = {
    async getUserMedia(options) {
      assert.deepEqual(options, { audio: { deviceId: { exact: 'mic' } } })
      return {
        getTracks: () => [
          {
            stop() {
              stopped++
            },
          },
        ],
      }
    },
  }
  await inputCheck(devices, 'mic', token.signal)
  await assert.rejects(
    inputCheck(devices, 'mic', token.signal, () => {
      throw Error('Meter failed')
    }),
    /Meter/,
  )
  const late = inputCheck(devices, 'mic', token.signal, () =>
    assert.fail('No monitoring after closing the dialog'),
  )
  token.abort()
  await late
  assert.equal(stopped, 3)
})
