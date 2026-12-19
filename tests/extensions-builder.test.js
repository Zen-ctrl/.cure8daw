import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeRequest } from '../src/assistant.js'
import { buildExtension } from '../src/extensions/builder.js'
import { resolveCommands, validateExtension } from '../src/extensions/sdk.js'

test('builds a named, editable package from ordered steps without a model', async () => {
  const pkg = await buildExtension('Transpose up 7 semitones and add 20% reverb.', { name: '  Café Lift! ' })
  assert.equal(pkg.name, 'Café Lift!')
  assert.equal(pkg.id, 'cafe-lift')
  assert.equal(pkg.category, 'MIDI')
  assert.deepEqual(validateExtension(JSON.parse(JSON.stringify(pkg))), pkg)
  assert.deepEqual(resolveCommands(pkg), [
    { action: 'transpose', value: 7 },
    { action: 'reverb', value: 20 },
  ])
  assert.deepEqual(resolveCommands(pkg, { transpose: -12, reverb: 0 }), [
    { action: 'transpose', value: -12 },
    { action: 'reverb', value: 0 },
  ])
  assert.throws(() => resolveCommands(pkg, { transpose: -1.5 }))
})

test('local writing, clip, arrangement and mix requests use the DAW units', async () => {
  for (const [prompt, category, commands] of [
    ['Create four bars of drums', 'Writing', [{ action: 'drums', bars: 4 }]],
    ['Add an eight-bar bass line', 'Writing', [{ action: 'bass', bars: 8 }]],
    [
      'Write a I-V-vi-IV progression',
      'Writing',
      [{ action: 'progression', degrees: [1, 5, 6, 4], beats: 4 }],
    ],
    ['Humanize then duplicate', 'MIDI', [{ action: 'humanize' }, { action: 'duplicate' }]],
    ['Quantise the selected clip, then reverse', 'MIDI', [{ action: 'quantize' }, { action: 'reverse' }]],
    ['Pitch down an octave', 'MIDI', [{ action: 'transpose', value: -12 }]],
    ['Move the clip back two bars', 'Arrangement', [{ action: 'move', value: -2 }]],
    [
      'Set volume to -6.5 dB then lower by 2 dB',
      'Mixing',
      [
        { action: 'setVolume', value: -6.5 },
        { action: 'volume', value: -2 },
      ],
    ],
  ]) {
    const pkg = await buildExtension(prompt)
    assert.equal(pkg.category, category)
    assert.deepEqual(resolveCommands(pkg), commands)
  }
})

test('assistant gets only the request and limited music catalog, no project or package metadata', async () => {
  const prompt = 'Make a personal variation for my secret recording'
  const response = {
    action: 'melody',
    bars: 8,
    degrees: [0, 2, 4, 6, 5, 4, 2, 0],
    rhythm: 'syncopated',
  }
  const ask = async ({ tools, ...payload }) => {
    assert.deepEqual(payload, { prompt, edit: true, context: { extension: true } })
    assert.deepEqual(Object.keys(tools).sort(), [
      'arpeggio',
      'bass',
      'chords',
      'drums',
      'duplicate',
      'humanize',
      'melody',
      'move',
      'pad',
      'progression',
      'quantize',
      'reverb',
      'reverse',
      'setVolume',
      'transpose',
      'volume',
    ])
    assert.ok(Object.values(tools).every((v) => typeof v === 'string'))
    return response
  }
  const pkg = await buildExtension(prompt, { ask, name: 'First draft', context: { project: 'PRIVATE' } })
  assert.doesNotMatch(JSON.stringify(pkg), /secret|PRIVATE/)
  assert.deepEqual(resolveCommands(pkg), [response])
  response.degrees[0] = 5
  assert.equal(resolveCommands(pkg)[0].degrees[0], 0)
})

test('local decoding omits fixed targets only for extensions and the agent gets no project', async () => {
  const ask = async (request) => {
    const schema = (context) =>
      makeRequest({ mode: 'bundled' }, { ...request, context }).body.response_format.json_schema.schema
        .properties.commands.items.oneOf
    const keys = (variants, action) =>
      Object.keys(variants.find((v) => v.properties.action.enum.includes(action)).properties)
    const ordinary = schema({})
    const extension = schema(request.context)
    assert.deepEqual(keys(ordinary, 'duplicate'), ['action', 'track', 'clip'])
    assert.deepEqual(keys(ordinary, 'transpose'), ['action', 'track', 'clip', 'value'])
    assert.deepEqual(keys(ordinary, 'progression'), [
      'action',
      'degrees',
      'beats',
      'seventh',
      'start',
      'track',
      'name',
      'velocity',
    ])
    assert.deepEqual(keys(extension, 'duplicate'), ['action'])
    assert.deepEqual(keys(extension, 'transpose'), ['action', 'value'])
    assert.deepEqual(keys(extension, 'progression'), ['action', 'degrees', 'beats', 'seventh'])
    assert.deepEqual(makeRequest({ mode: 'harness' }, request).body, {
      version: 1,
      mode: 'edit',
      prompt: request.prompt,
      tools: request.tools,
      context: { extension: true },
    })
    return { commands: [{ action: 'transpose', value: 2 }, { action: 'duplicate' }] }
  }
  await buildExtension('Raise pitch by two semitones and copy', { ask })
})

test('assistant batches can repeat controls and keep additional values as literals', async () => {
  const commands = Array.from({ length: 7 }, (_, value) => ({ action: 'transpose', value }))
  const pkg = await buildExtension('Build a sequence', { ask: async () => ({ commands }) })
  assert.equal(pkg.controls.length, 6)
  assert.equal(new Set(pkg.controls.map((c) => c.id)).size, 6)
  assert.deepEqual(resolveCommands(pkg), commands)
  assert.equal(resolveCommands(pkg, { 'transpose-2': -3 })[1].value, -3)
  assert.equal(commands[1].value, 1)
})

test('unsupported steps and invalid values fail without returning partial packages', async () => {
  for (const prompt of [
    '',
    '   ',
    'x'.repeat(1201),
    'delete the project',
    'create 17 bars of drums',
    'transpose 37 semitones',
    'duplicate then export the song',
    'do not reverse',
    'add 105% reverb',
    'humanize track 2',
    'reverse clip 3',
    'transpose track two',
    'transpose 2 notes',
  ])
    await assert.rejects(buildExtension(prompt))
  await assert.rejects(buildExtension('run a script'), /Try .*transpose/)
  await assert.rejects(buildExtension('duplicate', { name: '<script>' }))
})

test('model output is treated as untrusted commands and never silently replaced with local steps', async () => {
  for (const bad of [
    null,
    'duplicate',
    { commands: [] },
    { commands: Array(13).fill({ action: 'duplicate' }) },
    { action: 'file', op: 'save' },
    { action: 'constructor' },
    { action: 'setTrack', volume: 0 },
    { action: 'transpose', value: 7, track: 1 },
    { action: 'duplicate', clip: 0 },
    { action: 'reverb', value: '$reverb' },
    { action: 'transpose', value: NaN },
    { commands: [{ action: 'duplicate' }], script: 'unexpected' },
    { commands: [{ action: 'humanize' }, { action: 'browser', op: 'show' }] },
  ])
    await assert.rejects(buildExtension('duplicate', { ask: async () => bad }))
  await assert.rejects(
    buildExtension('duplicate', {
      ask: async () => {
        throw Error('Canceled.')
      },
    }),
    /Canceled/,
  )
})
