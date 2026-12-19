// External agent using CURE8's optional local GGUF runner. The same program
// works with Lite when the caller supplies its own runtime and model directory.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { askAI, stopAI } from '../src/assistant.js'

const [, , executable, runtime, folder, weights] = process.argv
if (!folder)
  throw Error('Usage: node examples/qwen-agent.mjs <launcher> <runtime-dir> <empty-output-dir> [model.gguf]')
const dir = resolve(folder)
await mkdir(dir, { recursive: true })
if ((await readdir(dir)).length) throw Error('Choose an empty output directory.')
const child = spawn(
  resolve(executable),
  [
    'stdio',
    '--name',
    'Low Orbit',
    '--bpm',
    '112',
    '-o',
    join(dir, 'Low Orbit.cure8'),
    '--wav',
    join(dir, 'Low Orbit.wav'),
    '--midi',
    join(dir, 'Low Orbit.mid'),
  ],
  { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] },
)
const closed = once(child, 'close')
const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
let id = 0
async function call(method, params = {}) {
  child.stdin.write(JSON.stringify({ id: ++id, method, params }) + '\n')
  const { value, done } = await lines.next()
  if (done) throw Error('Session closed before a response.')
  const response = JSON.parse(value)
  if (response.id !== id || !response.ok) throw Error(response.error?.message ?? 'Unexpected response.')
  return response.result
}
try {
  const { tools, build } = await call('tools')
  const state = await call('state')
  const config = weights ? { mode: 'file', path: resolve(weights) } : { mode: 'bundled' }
  // Limit the model to one musical decision. It receives no paths or shell.
  const pattern = await askAI(resolve(runtime), config, {
    prompt: 'Compose a sparse four bar melody with an ascending motif resolving to the tonic.',
    edit: true,
    tools: { melody: tools.melody },
    context: { project: state.project, diatonicChords: state.diatonicChords },
  })
  if (pattern.action !== 'melody' || !Array.isArray(pattern.degrees)) throw Error('Expected a melody.')
  console.log('Model proposal', JSON.stringify(pattern))
  const commands = [
    { action: 'chords', bars: 4 },
    { action: 'bass', bars: 4 },
    { action: 'drums', bars: 4 },
    pattern,
  ]
  const edit = { commands, revision: state.revision }
  const preview = await call('execute', { ...edit, dryRun: true })
  if (!preview.wouldEdit || preview.revision !== state.revision) throw Error('Unexpected preview.')
  const { revision } = await call('execute', edit)
  await call('save', { revision })
  await call('export', { format: 'midi', revision })
  await call('export', { format: 'wav', revision })
  console.log(build.edition, (await call('state')).project)
} finally {
  stopAI()
  child.stdin.end()
  const [status] = await closed
  if (status !== 0) process.exitCode = 1
}
