import test from 'node:test'
import assert from 'node:assert/strict'
import { encodeMix, wav } from '../src/sound.js'

for (const count of [1, 2]) {
  test('WAV interleaving at block boundaries for ' + count + ' input channel(s)', async () => {
    let seed = 23
    const length = 3 * 65536 + 19
    const channels = Array.from({ length: count }, () => {
      const a = Float32Array.from({ length }, () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0
        return seed / 1700000000
      })
      a.set([-Infinity, NaN, Infinity, 1, -1, -0.5, 0.5, 0, 0.25, -0.25], 65531)
      return a
    })
    const input = { length, sampleRate: 48000, numberOfChannels: count, getChannelData: i => channels[i] }
    const bytes = await encodeMix(input)
    assert.deepEqual(bytes, wav(input))
    const v = new DataView(bytes.buffer)
    assert.equal(v.getUint32(40, true), length * 4)
    for (let i = 0; i < length; i++) {
      for (let c = 0; c < 2; c++) {
        const value = channels[c % count][i]
        const expected = Number.isFinite(value) ? Math.round(Math.max(-1, Math.min(1, value)) * 32767) : 0
        assert.equal(v.getInt16(44 + i * 4 + c * 2, true), expected || 0)
      }
    }
  })
}
