// Run this external client from the repository root. The SDK belongs to the client only.
// Copy this file into a separate directory, run npm install @modelcontextprotocol/sdk@1 there,
// then return here and run node /path/to/mcp-agent.mjs ./fresh-output [path/to/cure8].
// With no executable argument, install CURE8's dependencies first using npm ci.
import assert from 'node:assert/strict'
import { mkdir, readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const [, , folder, executable] = process.argv
if (!folder) throw Error('Usage: node mcp-agent.mjs <empty-output-directory> [path-to-cure8]')
const dir = resolve(folder)
await mkdir(dir, { recursive: true })
if ((await readdir(dir)).length) throw Error('Use an empty output directory.')
const project = join(dir, 'glass-answer.cure8')
const wav = join(dir, 'glass-answer.wav')
const midi = join(dir, 'glass-answer.mid')

// Grant access to these three destinations at launch. Tool calls never supply paths.
const args = ['mcp', '--demo', '--output', project, '--wav', wav, '--midi', midi]
const transport = new StdioClientTransport({
  command: executable ? resolve(executable) : process.execPath,
  args: executable ? args : [resolve('src/cli/index.js'), ...args],
})
const client = new Client({ name: 'glass-answer', version: '1.0.0' })
async function call(name, params = {}) {
  const result = await client.callTool({ name, arguments: params })
  if (result.isError) throw Error(result.content[0].text)
  return result.structuredContent ?? JSON.parse(result.content[0].text)
}

try {
  await client.connect(transport)
  const { tools } = await client.listTools()
  assert.ok(tools.some((tool) => tool.name === 'cure8_execute'))
  const catalog = await call('cure8_tools')
  const before = await call('cure8_state')
  const commands = [
    { action: 'addTrack', name: 'Glass Answer', instrument: 'lead', volume: -10 },
    { action: 'addClip', duration: 4 },
    {
      action: 'addNotes',
      notes: [72, 75, 77, 72].map((pitch, start) => ({ pitch, start, duration: 0.6, velocity: 0.7 })),
    },
  ]
  for (const { action } of commands) assert.ok(Object.hasOwn(catalog.tools, action))
  const edit = { revision: before.revision, commands }
  const preview = await call('cure8_execute', { ...edit, dryRun: true })
  assert.equal(preview.revision, before.revision)
  assert.equal(preview.wouldEdit, true)
  const { revision } = await call('cure8_execute', edit)
  assert.equal(revision, before.revision + 1)
  // Replaying that same request must not create the track twice.
  await assert.rejects(call('cure8_execute', edit), /stale revision/i)
  const after = await call('cure8_state')
  assert.equal(after.project.trackCount, before.project.trackCount + 1)
  await call('cure8_save', { revision })
  await call('cure8_export', { format: 'wav', seconds: 2, revision })
  await call('cure8_export', { format: 'midi', revision })
} finally {
  await client.close()
}

const [session, audio, notes] = await Promise.all([project, wav, midi].map((file) => readFile(file)))
assert.equal(session.toString('ascii', 0, 8), 'CURE8DAW')
assert.equal(audio.toString('ascii', 0, 4), 'RIFF')
assert.equal(audio.toString('ascii', 8, 12), 'WAVE')
assert.equal(audio.length - 44, 2 * audio.readUInt32LE(28)) // Two seconds of PCM.
assert.ok(audio.subarray(44).some((sample) => sample !== 0))
assert.equal(notes.toString('ascii', 0, 4), 'MThd')
assert.ok(notes.includes('MTrk'))
console.log('Saved project, two-second WAV and MIDI in', dir)
