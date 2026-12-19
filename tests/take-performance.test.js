import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  performancePlan,
  voicing,
  liveNote,
  playedNotes,
  midiVoice,
  voiceEcho,
} from '../src/take-performance.js'
import { scales } from '../src/music.js'

const fMinor = { root: 5, scale: 'Minor' }
const plan = (settings = {}) => performancePlan(fMinor, settings)
const frame = (pitch, cents = 0, start = 0) => ({
  pitch,
  cents,
  notes: [{ pitch, start, duration: 0.2, velocity: 0.7 }],
})
function fake() {
  const events = []
  const port = Object.assign(new EventTarget(), { state: 'connected', send: (value) => events.push(value) })
  return { events, port }
}
test('a sung pitch plays the same key, octave and chord as its separate clip', () => {
  const settings = plan({ mode: 'triad', octave: 1 })
  const sample = frame(65)
  const before = structuredClone(sample)
  const note = liveNote(sample, settings)
  assert.equal(note.label, 'Fm')
  assert.deepEqual(note.pitches, [77, 80, 84])
  const notes = playedNotes(sample.notes, settings)
  assert.deepEqual(
    notes.map((n) => n.pitch),
    note.pitches,
  )
  assert.deepEqual(sample, before)
  assert.ok(notes.every((n) => n.start === 0 && n.duration === 0.2 && n.velocity === 0.7))
  assert.deepEqual(voicing(plan({ mode: 'seventh' }), 65).pitches, [65, 68, 72, 75])
  assert.deepEqual(voicing(plan({ mode: 'scale' }), 66).pitches, [67])
  assert.deepEqual(voicing(plan({ mode: 'single' }), 66).pitches, [66])
  assert.deepEqual(voicing(plan({ mode: 'triad', fixed: true }), 53).pitches, [65, 68, 72])
  assert.deepEqual(voicing(plan({ mode: 'triad', fixed: true }), 77).pitches, [65, 68, 72])
})
test('a low note follows the singer while the upper voices can stay fixed or move', () => {
  const fixed = plan({ mode: 'bassTriad', fixed: true })
  assert.deepEqual(voicing(fixed, 53).pitches, [41, 65, 68, 72])
  assert.deepEqual(voicing(fixed, 65).pitches, [53, 65, 68, 72])
  const follow = plan({ mode: 'bassTriad', octave: 1 })
  assert.deepEqual(voicing(follow, 65).pitches, [53, 77, 80, 84])
  assert.deepEqual(voicing(follow, 53).pitches, [41, 65, 68, 72])
  assert.deepEqual(voicing(follow, 5).pitches, [17, 20, 24])
  assert.deepEqual(voicing(plan({ mode: 'bassTriad', octave: -1 }), 65).pitches, [41, 53, 56, 60])
})

test('every scale keeps the whole voicing in MIDI bounds across octaves', () => {
  for (const [scale, intervals] of Object.entries(scales))
    for (const root of [0, 5, 11])
      for (const octave of [-2, 0, 2]) {
        const p = performancePlan({ root, scale }, { mode: 'seventh', octave })
        for (const n of [0, 1, 12, 35, 60, 87, 107, 126, 127]) {
          const { pitches } = voicing(p, n)
          assert.equal(new Set(pitches).size, 4)
          assert.ok(
            pitches.every((k) => k >= 0 && k <= 127 && intervals.includes((k - root + 12) % 12)),
            scale + ' ' + root + ' ' + n,
          )
        }
      }
})
test('rests, invalid pitches and expressive tuning stay distinct', () => {
  assert.equal(liveNote(frame(null), plan()), null)
  assert.equal(liveNote(frame(128), plan()), null)
  assert.equal(liveNote(frame(60, 14), plan({ bend: 'smooth' })).cents, 0)
  assert.equal(liveNote(frame(60, 45), plan()).cents, 0)
  assert.equal(liveNote(frame(60, -45), plan({ bend: 'free' })).cents, -45)
})
test('explicit MIDI channel sends attack just once, updates expression and releases only owned notes', () => {
  const { events, port } = fake()
  const p = plan({ mode: 'triad', bend: 'free', channel: 3, dynamics: true })
  const out = midiVoice(port, p)
  const note = liveNote(frame(65, 50), p)
  out.update(note, 0.25)
  out.update(note, 0.25)
  assert.deepEqual(events, [
    [226, 0, 80],
    [178, 11, 64],
    [146, 65, 89],
    [146, 68, 89],
    [146, 72, 89],
  ])
  out.update({ ...note, attack: 1 }, 0.25)
  assert.equal(events.filter((e) => e[0] === 146).length, 6)
  out.dispose()
  assert.deepEqual(events.slice(-5), [
    [130, 65, 0],
    [130, 68, 0],
    [130, 72, 0],
    [226, 0, 64],
    [178, 11, 127],
  ])
  const count = events.length
  out.update(note, 1)
  out.dispose()
  assert.equal(events.length, count)
})
test('one local cable echo is filtered while other instruments and channels remain playable', () => {
  const { events, port } = fake()
  port.name = 'Loop cable'
  const p = plan({ channel: 3 })
  const out = midiVoice(port, p)
  out.update(liveNote(frame(65), p), 0.25)
  out.dispose()
  for (const data of events) {
    assert.equal(voiceEcho({ name: 'Keyboard' }, data), false)
    assert.equal(voiceEcho(port, [data[0] + 1, ...data.slice(1)]), false)
    assert.equal(voiceEcho(port, data), true)
    assert.equal(voiceEcho(port, data), false)
  }
})

test('bend range tracks the receiver setting and stays in 14-bit bounds', () => {
  for (const [range, cents, expected] of [
    [1, 100, 16383],
    [1, -100, 0],
    [2, 100, 12288],
    [12, 100, 8875],
    [0, 100, 12288],
  ]) {
    const { events, port } = fake()
    const p = plan({ range, bend: 'free' })
    const out = midiVoice(port, p)
    out.update(liveNote(frame(65, cents), p), 0.25)
    out.dispose()
    assert.deepEqual(events[0], [224, expected & 127, expected >> 7])
    assert.deepEqual(events.at(-1), [224, 0, 64])
  }
})

test('partial MIDI send failure, port disconnect and stale input all end sounding notes', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const cause of ['send', 'unplug', 'timeout']) {
    const { port, events } = fake()
    const p = plan({ mode: 'triad' })
    const warnings = []
    if (cause === 'send')
      port.send = (data) => {
        if (data[0] === 144 && data[1] === 68) throw Error('offline')
        events.push(data)
      }
    const out = midiVoice(port, p, (x) => warnings.push(x))
    out.update(liveNote(frame(65), p), 0.2)
    if (cause === 'unplug') {
      port.state = 'disconnected'
      port.dispatchEvent(new Event('statechange'))
    }
    if (cause === 'timeout') t.mock.timers.tick(500)
    assert.deepEqual(
      events.filter((e) => e[0] === 128).map((e) => e[1]),
      events.filter((e) => e[0] === 144).map((e) => e[1]),
    )
    assert.equal(warnings.length, Number(cause !== 'timeout'))
    out.dispose()
  }
})
