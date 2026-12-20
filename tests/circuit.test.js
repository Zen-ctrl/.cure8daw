import test from 'node:test'
import assert from 'node:assert/strict'
import {
  auditionPhrase,
  checkCircuitAudio,
  circuitModel,
  circuitModels,
  circuitRack,
  circuitState,
  panelControls,
} from '../src/plugins/circuit.js'
import { circuitArt } from '../src/plugins/circuit-art.js'

// Synthetic scan and inspection results only. Never enumerate or load installed binaries here.
const plugin = (name, format = 'VST3') => ({ name, format })

test('A silent WAV cannot replace the source track, even with nonzero header bytes', () => {
  const wav = new Uint8Array(4096).fill(0x41, 0, 44)
  assert.throws(() => checkCircuitAudio(wav), /silence/)
  wav[wav.length - 1] = 1
  assert.doesNotThrow(() => checkCircuitAudio(wav))
})

test('Silent MIDI events do not start an audition or trigger a fallback demo', () => {
  const silent = { pitch: 50, start: 0, duration: 1, velocity: 0 }
  assert.throws(() => auditionPhrase([silent], 120), /audible/)
  const input = [silent, { ...silent, start: 16, velocity: 0.6 }]
  assert.deepEqual(auditionPhrase(input, 120).notes, [{ ...silent, velocity: 0.6 }])
})

test('Audition skips lead-in silence, preserves chords and trims the last note without editing the track', () => {
  const notes = [
    { pitch: 67, start: 82, duration: 10, velocity: 0.8 },
    { pitch: 60, start: 80, duration: 1, velocity: 0.5 },
    { pitch: 64, start: 80, duration: 1, velocity: 0.6 },
    { pitch: 61, start: 84, duration: 1, velocity: 0.2 },
  ]
  const original = structuredClone(notes)
  const sample = auditionPhrase(notes, 120)
  assert.equal(sample.duration, 2.7)
  assert.equal(sample.sampleRate, 44100)
  assert.deepEqual(
    sample.notes.map((n) => [n.start, n.duration, n.pitch, n.velocity]),
    [
      [2, 2, 67, 0.8],
      [0, 1, 60, 0.5],
      [0, 1, 64, 0.6],
    ],
  )
  assert.deepEqual(notes, original)
})

test('Audition uses a short test phrase for an empty source and caps the duration at slow tempos', () => {
  const drums = auditionPhrase([], 40, true)
  const keys = auditionPhrase([], 40)
  assert.equal(drums.duration, 4.7)
  assert.equal(drums.notes[0].pitch, 36)
  assert.equal(keys.notes[0].pitch, 60)
  for (const n of [...drums.notes, ...keys.notes]) {
    assert(n.start >= 0 && n.duration > 0 && n.start + n.duration <= (4 * 40) / 60)
  }
  assert.throws(() => auditionPhrase([], 0), /tempo/)
  assert.throws(() => auditionPhrase(Array(8193).fill(drums.notes[0]), 90), /dense/)
})

const info = {
  presets: ['Half', 'Full'],
  parameters: [
    { id: 42, name: 'Cutoff', value: 0.321987, unit: 'Hz' },
    { id: 0, name: 'Level', value: 0 },
    { id: 0xffffffff, name: 'LFO rate', value: 1 },
  ],
}

test('Circuit profiles map exact model names to unique illustrated panels in both native formats', () => {
  const ids = [
    'juno106',
    'jupiter8',
    'd50',
    'jv1080',
    'jx3p',
    'promars',
    'sh101',
    'sh2',
    'system1',
    'system8',
    'system100',
    'tb303',
    'tr808',
    'tr909',
    'srxdancetrax',
    'srxkeyboards',
    'srxorchestra',
    'srxworld',
    'concerto',
    'soundcanvasva',
  ]
  assert.deepEqual(circuitModels.map((m) => m.id).sort(), ids.sort())
  assert.equal(new Set(circuitModels.map((m) => m.title)).size, ids.length)
  for (const [index, model] of circuitModels.entries()) {
    assert.equal(model.number, String(index + 1).padStart(2, '0'))
    assert.match(model.accent, /^#[a-f0-9]{6}$/i)
    for (const format of ['VST2', 'VST3']) assert.equal(circuitModel(plugin(model.source, format)), model)
  }
})

test('Circuit handles platform suffixes without guessing from partial names, directories or effects', () => {
  for (const [name, format, id] of [
    ['Roland Cloud JUNO-106 VST3 x64.vst3', 'VST3', 'juno106'],
    ['Roland_JV-1080_(VST2i Win32).dll', 'VST2', 'jv1080'],
    ['Roland-Cloud-SRX_DANCE_TRAX [VST3].vst3', 'VST3', 'srxdancetrax'],
    ['TB-303 (x64).dll', 'VST2', 'tb303'],
    ['D-50-vst2-64bit.dll', 'VST2', 'd50'],
    ['ＴＲ－８０８.vst3', 'VST3', 'tr808'],
    ['Roland Cloud SYSTEM-100 (VST3 x64).vst3', 'VST3', 'system100'],
  ])
    assert.equal(circuitModel(plugin(name, format))?.id, id, name)
  for (const name of [
    'SYSTEM-10',
    'JUNO-1060',
    'JP-8',
    'SRX',
    'TR-808 FX',
    'JUNO-106.dll.bak',
    'My SH-101',
    'Concerto Hall',
    'CURE8 Ribbon',
    'Roland Cloud',
    '',
  ]) {
    assert.equal(circuitModel({ ...plugin(name), path: '/Roland Cloud/JUNO-106.vst3' }), null, name)
  }
  assert.equal(circuitModel(null), null)
  assert.equal(circuitModel(plugin('JUNO-106', 'AU'), { instrument: true, name: 'JUNO-106' }), null)
  assert.equal(circuitModel(plugin('JUNO-106'), { instrument: false, name: 'JUNO-106' }), null)
  assert.equal(circuitModel(plugin('Renamed'), { instrument: true, name: 'JUPITER-8' }).id, 'jupiter8')
  assert.equal(circuitModel(plugin('SYSTEM-1'), { instrument: true, name: 'SYSTEM-100' }).id, 'system100')
})

test('Rack keeps original scan indices and separate instances when prioritizing VST3', () => {
  const items = Object.freeze([
    plugin('Other'),
    { ...plugin('D-50', 'VST2'), id: 'one', architecture: 'x86' },
    plugin('D-50', 'AU'),
    { ...plugin('Roland D50'), id: 'two' },
    plugin('TR-909'),
    { ...plugin('D-50', 'VST2'), id: 'three', architecture: 'x64' },
  ])
  const rack = circuitRack(items)
  assert.equal(rack.length, circuitModels.length)
  assert.equal(rack.filter((r) => r.choices.length).length, 2)
  const choices = rack.find((r) => r.model.id === 'd50').choices
  assert.deepEqual(
    choices.map((c) => c.index),
    [3, 1, 5],
  )
  for (const { item, index } of choices) assert.equal(item, items[index])
  assert(circuitRack([]).every((r) => r.choices.length === 0))
})

test('Control groups keep native IDs and normalized values independent of presentation', () => {
  const names = ['Kick pitch', 'VCF resonance', 'Attack', 'LFO rate', 'DCO tune', 'Chorus', 'Master gain', '']
  const controls = panelControls({ parameters: names.map((name, i) => ({ name, id: 100 - i, value: 0.8 })) })
  assert.deepEqual(
    controls.map((c) => c.group),
    ['Rhythm', 'Filter', 'Envelope', 'Modulation', 'Oscillator', 'Effects', 'Output', 'Other'],
  )
  assert.equal(controls[7].name, 'Parameter 93')
  assert.match(controls[1].search, /vcf resonance 99 filter/)
  assert.deepEqual(
    panelControls(info).map((c) => [c.id, c.initial]),
    [
      [42, 0.321987],
      [0, 0],
      [0xffffffff, 1],
    ],
  )
})

test('Control metadata rejects duplicate or invalid native IDs and nonfinite input', () => {
  const p = { id: 0, name: 'A', value: 0.5 }
  for (const bad of [
    { id: -1 },
    { id: 4.5 },
    { id: 2 ** 32 },
    { id: '0' },
    { value: NaN },
    { value: Infinity },
  ])
    assert.throws(() => panelControls({ parameters: [{ ...p, ...bad }] }), /parameter/i)
  assert.throws(() => panelControls({ parameters: [p, { ...p, name: 'B' }] }), /parameter/i)
  const parameters = Array.from({ length: 8193 }, (_, id) => ({ ...p, id }))
  assert.equal(panelControls({ parameters }).length, 8192)
})

test('Startup preserves the plug-in defaults and publishes only explicitly edited parameters', () => {
  const calls = []
  const state = circuitState(info, (params, preset) => calls.push({ params, preset }))
  assert.equal(state.program, -1)
  assert.equal(state.count, 0)
  assert.deepEqual(state.controls.map(state.value), [0.321987, 0, 1])
  assert.deepEqual(calls, [])
  state.set(42, 0)
  state.set(0xffffffff, 0.125)
  state.set(0, 1)
  assert.deepEqual(calls[0], { params: { 42: 0 }, preset: undefined })
  assert.deepEqual(calls.at(-1).params, { 42: 0, 4294967295: 0.125, 0: 1 })
  assert.equal(state.count, 3)
  calls.at(-1).params[42] = 1
  assert.equal(state.value(state.controls[0]), 0)
  state.reset(42)
  assert.equal(state.edited(42), false)
  assert.equal(state.value(state.controls[0]), 0.321987)
  assert.deepEqual(calls.at(-1).params, { 4294967295: 0.125, 0: 1 })
})

test('Program changes discard old edits without sending startup values into the selected patch', () => {
  const calls = []
  const state = circuitState(info, (params, preset) => calls.push([params, preset]))
  state.set(42, 0.4)
  state.choose(0)
  assert.deepEqual(calls.at(-1), [{}, 0])
  assert.equal(state.count, 0)
  assert(state.controls.every((c) => state.value(c) === undefined))
  state.set(0, 0)
  state.set(42, 0.9)
  state.reset(42)
  assert.equal(state.value(state.controls[0]), undefined)
  assert.deepEqual(calls.at(-1), [{ 0: 0 }, 0])
  state.choose(1)
  state.set(42, 0.25)
  state.reset()
  assert.deepEqual(calls.at(-1), [{}, 1])
  assert.equal(state.program, 1)
  state.choose(-1)
  assert.deepEqual(calls.at(-1), [{}, undefined])
  assert.deepEqual(state.controls.map(state.value), [0.321987, 0, 1])
})

test('Invalid edits and unavailable programs never publish or mutate the current selection', () => {
  let updates = 0
  const state = circuitState(info, () => updates++)
  state.choose(1)
  state.set(42, 0.8)
  for (const program of [-2, 2, 0.5, '0', NaN]) assert.throws(() => state.choose(program), /program/i)
  for (const id of [1, -1, '42', '__proto__']) assert.throws(() => state.set(id, 0.7), /parameter/i)
  for (const value of [-0.01, 1.01, Infinity, NaN, '0.5'])
    assert.throws(() => state.set(42, value), /parameter/i)
  assert.equal(updates, 2)
  assert.equal(state.program, 1)
  assert.equal(state.value(state.controls[0]), 0.8)
  const empty = circuitState({ parameters: [], presets: [] }, () => updates++)
  assert.throws(() => empty.choose(0), /program/i)
  assert.equal(updates, 2)
})

test('Every panel has distinct deterministic local SVG artwork and unknown IDs cannot inject markup', () => {
  const art = new Set()
  for (const { id } of circuitModels) {
    const svg = circuitArt(id)
    assert.equal(circuitArt(id), svg)
    assert.match(svg, /^<svg [^>]*aria-hidden="true"[^>]*>.+<\/svg>$/s)
    assert.match(svg, /var\(--circuit-accent/)
    assert.doesNotMatch(svg, /<script|<image|<foreignObject|\s(?:on\w+|id|href)=|url\(|NaN|Infinity/i)
    art.add(svg)
  }
  assert.equal(art.size, circuitModels.length)
  for (const id of ['constructor', '__proto__', '"><script>bad()</script>']) assert(art.has(circuitArt(id)))
})
