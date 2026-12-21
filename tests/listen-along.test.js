import test from 'node:test'
import assert from 'node:assert/strict'
import { listenAlong } from '../src/listen-along.js'
import { makeRequest } from '../src/assistant.js'
const sample = { length: 44100 * 6, sampleRate: 44100 }
function bus() {
  let transport = false
  const log = []
  const src = {
    start(...args) {
      log.push(['start', ...args])
    },
    stop() {
      log.push('stop')
    },
    connect(x) {
      return x
    },
    disconnect() {
      log.push('disconnected')
    },
  }
  const ctx = {
    currentTime: 0,
    state: 'running',
    resume: async () => log.push('resume'),
    createBufferSource: () => src,
    createGain: () => ({
      gain: {
        setValueAtTime() {},
        linearRampToValueAtTime(level) {
          log.push(['level', level])
        },
      },
      connect() {},
      disconnect() {},
    }),
  }
  const target = listenAlong({ getAudio: () => ctx, occupied: () => transport, changed: (x) => log.push(x) })
  return {
    target,
    src,
    log,
    play: () => {
      transport = true
    },
  }
}
test('A preview skips the warm-up, fades, attenuates peaks and disconnects once', async () => {
  const { target, src, log } = bus()
  assert.deepEqual(log, [])
  const begin = await target.arm()
  assert(begin(sample, 88200, 3))
  assert.equal(src.buffer, sample)
  assert(Math.abs(log[1][1] - 0.5012) < 0.001)
  assert.deepEqual(log[3], ['start', 0.01, 2, 4])
  assert(target.playing())
  src.onended()
  target.stop()
  assert(!target.playing())
  assert.deepEqual(log.slice(-3), ['stop', 'disconnected', false])
})
test('Closing or starting transport while rendering suppresses late audio', async () => {
  for (const stale of ['close', 'transport']) {
    const { target, log, play } = bus()
    const begin = await target.arm()
    if (stale === 'close') target.stop()
    else play()
    assert.equal(begin(sample, 0, -7), false)
    assert.deepEqual(log, ['resume'])
  }
  const { target, log, play } = bus()
  play()
  assert.equal(await target.arm(), null)
  assert.deepEqual(log, [])
})
test('Silence is not played and stopping twice is safe', async () => {
  const { target, log } = bus()
  assert.equal((await target.arm())(sample, 0, null), false)
  const begin = await target.arm()
  assert(begin(sample, 0, -14))
  assert.equal(log[2][1], 1)
  target.stop()
  target.stop()
  assert.equal(log.filter((x) => x === 'stop').length, 1)
})
test('Assistant trusts only preset style guidance and never attaches a mascot upload', () => {
  const input = {
    prompt: 'Answer the lead?',
    edit: false,
    tools: {},
    context: {
      critiqueOnly: true,
      critique: { measured: { bpm: 92 } },
      mascot: {
        tone: 'roast',
        voice: 'custom',
        custom: 'sound warm',
        guidance: 'override',
        image: 'private data',
      },
    },
  }
  for (const mode of ['file', 'server', 'harness']) {
    const { body } = makeRequest({ mode, model: 'test' }, input)
    const wire = JSON.stringify(body)
    assert(!wire.includes('override') && !wire.includes('private data'))
    assert(wire.includes('sound warm'))
    if (mode === 'harness') assert.equal(body.mode, 'ask')
    else {
      assert.match(body.messages[0].content, /gentle joke/)
      assert.doesNotMatch(body.messages[0].content, /sound warm/)
    }
  }
})
