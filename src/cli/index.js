#!/usr/bin/env node
import { parseArgs } from 'node:util'
import metadata from '../../package.json' with { type: 'json' }
import { packParts, readLimited } from '../files.js'
import { exportMidi } from '../imports/midi.js'
import { thawTrack } from '../music.js'
import { loadProject, destination } from './io.js'
import { loadAssets } from './operations.js'
import { createSession } from './session.js'
import { checkTree, serveStdio } from './stdio.js'

const build = {
  name: 'cure8',
  version: metadata.version,
  edition: metadata.cure8Edition ?? 'source',
  headless: true,
}
const help = `CURE8 ${build.version} · ${build.edition} · headless
Usage: cure8 COMMAND [INPUT] [options]

  new | demo -o song.cure8          Start a blank project or save the demo
  import INPUT -o song.cure8        Import MIDI, audio or a supported DAW project
  state [INPUT]                     Inspect tracks, clips, notes and theory
  tools                             Discover commands and limits as JSON
  apply [INPUT] -c edits.json       Run a JSON batch (default: read stdin)
  render INPUT -o mix.wav           Render stereo PCM, optionally --track N
  midi INPUT -o song.mid            Export MIDI, optionally --track N
  freeze | unfreeze INPUT --track N -o changed.cure8
  transcribe INPUT -o take.cure8    Keep the take and add muted MIDI, or use -o take.mid
  mcp [INPUT]                       MCP server over standard input/output
  stdio [INPUT]                     Newline-delimited JSON agent session
  version                           Report version and edition as JSON

Input: [INPUT] or -i FILE, --demo, or start blank. No account, model or display required.
  --name TEXT --bpm BPM             For blank projects and audio input
  --beat N                          Initial playhead in beats, starting at 0
  --track N --clip N                One-based focus for state
  --offset N --limit N              State page from offset 0, up to 512 items
  --mode melody|harmony|drums --grid BEATS  Transcription options
  --seconds N                       Limit WAV duration
  -c, --commands FILE|-             Array of actions or {commands,revision?,dryRun?}
  --asset FILE                      Allow an agent to import audio or MIDI by ID (repeatable)
  --dry-run                         Preview apply without writing
  -o, --output FILE                 Project destination (or command-specific export)
  --wav FILE --midi FILE            Additional apply outputs or agent export permissions
  --force                           Allow replacing existing named outputs
  --read-only                       Agent inspection and authorized exports only
  --pretty                          Indent one-shot JSON
  -v, --version                     Print version
  -h, --help                        Print this guide

Examples:
  cure8 apply --demo -c edits.json -o edit.cure8 --wav preview.wav --seconds 8
  cure8 mcp song.cure8 -o draft.cure8 --wav mix.wav --midi notes.mid
  cure8 stdio --name "My session" -o draft.cure8
Agent methods: tools, state, execute, save, export. Close stdin to end a session.
`
const options = {
  ...Object.fromEntries(
    ['demo', 'force', 'dry-run', 'pretty', 'read-only'].map((k) => [k, { type: 'boolean' }]),
  ),
  ...Object.fromEntries(
    ['name', 'bpm', 'track', 'clip', 'beat', 'offset', 'limit', 'seconds', 'mode', 'grid', 'wav', 'midi'].map(
      (k) => [k, { type: 'string' }],
    ),
  ),
  asset: { type: 'string', multiple: true },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
  input: { type: 'string', short: 'i' },
  output: { type: 'string', short: 'o' },
  commands: { type: 'string', short: 'c' },
}
function checkFlags(command, v) {
  const start = ['demo', 'input', 'bpm', 'name']
  const output = ['output', 'force']
  const agent = [...start, ...output, 'asset', 'beat', 'wav', 'midi', 'read-only']
  const allowed = {
    new: ['name', 'bpm', ...output],
    demo: output,
    import: ['input', 'name', 'bpm', ...output],
    state: [...start, 'track', 'clip', 'beat', 'offset', 'limit'],
    version: [],
    tools: [],
    apply: [...start, ...output, 'asset', 'beat', 'dry-run', 'commands', 'wav', 'midi', 'seconds'],
    render: ['demo', 'input', ...output, 'track', 'seconds'],
    midi: ['demo', 'input', ...output, 'track'],
    freeze: ['demo', 'input', ...output, 'track'],
    unfreeze: ['input', ...output, 'track'],
    transcribe: ['input', 'bpm', 'name', 'grid', 'mode', ...output],
    mcp: agent,
    stdio: agent,
  }
  if (!Object.hasOwn(allowed, command)) throw Error('Unknown command. Run cure8 help.')
  for (const [key, value] of Object.entries(v)) {
    if (!allowed[command].includes(key) && !(key === 'pretty' && !['mcp', 'stdio'].includes(command)))
      throw Error('--' + key + ' is not supported by ' + command + '.')
    if (typeof value === 'string' && !value.trim()) throw Error('Missing --' + key + ' value.')
  }
  if (
    ['import', 'render', 'midi', 'freeze', 'unfreeze', 'transcribe'].includes(command) &&
    !v.input &&
    !v.demo
  )
    throw Error('Choose an input file.')
  if (['freeze', 'unfreeze'].includes(command) && v.track == null) throw Error('Specify --track N.')
  if (v['read-only'] && v.output) throw Error('Remove the project output in read-only mode.')
  if (command === 'apply' && v.seconds != null && !v.wav) throw Error('--seconds requires --wav.')
  for (const k of ['bpm', 'track', 'clip', 'beat', 'offset', 'limit', 'seconds', 'grid'])
    if (k in v) {
      v[k] = Number(v[k])
      if (!Number.isFinite(v[k])) throw Error('Expected a number for --' + k + '.')
    }
  if (v.track != null && (!Number.isSafeInteger(v.track) || v.track < 1))
    throw Error('Track numbers start at 1.')
}
async function batch(file = '-') {
  const cap = 256 * 1024
  let data
  if (file === '-') {
    if (process.stdin.isTTY) throw Error('Supply --commands edits.json or pipe JSON to stdin.')
    const chunks = []
    let size = 0
    for await (const chunk of process.stdin) {
      if ((size += chunk.length) > cap) throw Error('Command batch exceeds 256 KiB.')
      chunks.push(chunk)
    }
    data = Buffer.concat(chunks)
  } else data = await readLimited(file, cap)
  let input
  try {
    input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data))
  } catch {
    throw Error('Expected a UTF-8 JSON command batch.')
  }
  if (!checkTree(input)) throw Error('Invalid command fields, nesting or number.')
  return Array.isArray(input) ? { commands: input } : input?.action ? { commands: [input] } : input
}

function plan(command, v) {
  const paths = {}
  if (v.output) {
    const format =
      command === 'render'
        ? 'wav'
        : command === 'midi' || (command === 'transcribe' && /\.midi?$/i.test(v.output))
          ? 'midi'
          : 'project'
    paths[format] = v.output
  }
  if (v.wav) paths.wav = v.wav
  if (v.midi) paths.midi = v.midi
  return paths
}
function denied(reason) {
  return Object.assign(Error(reason), { code: 'NOT_AUTHORIZED' })
}

async function main() {
  const { values: v, positionals, tokens } = parseArgs({ options, allowPositionals: true, tokens: true })
  const [command = 'help', input, ...extra] = positionals
  if (v.version) return console.log(JSON.stringify(build))
  if (v.help || command === 'help') return process.stdout.write(help)
  const flags = tokens.filter((t) => t.kind === 'option' && t.name !== 'asset').map((t) => t.name)
  if (new Set(flags).size !== flags.length) throw Error('Give each option only once.')
  if (extra.length || (v.input && input)) throw Error('Choose one input project.')
  if (input !== undefined) v.input = input
  checkFlags(command, v)
  const print = (result) => console.log(JSON.stringify(result, null, v.pretty ? 2 : 0))
  if (command === 'version') return print(build)
  const agent = command === 'mcp' || command === 'stdio'
  const paths = plan(command, v)
  const request = command === 'apply' ? await batch(v.commands) : null
  if (v['dry-run'] && request && typeof request === 'object') request.dryRun = true
  const preview = command === 'apply' && request?.dryRun === true
  if (!agent && !preview && !['tools', 'state'].includes(command) && !Object.keys(paths).length)
    throw Error('Choose an output with -o or preview edits with --dry-run.')
  const writers = {}
  if (!preview)
    for (const [format, path] of Object.entries(paths))
      writers[format] = await destination(format, path, v.force)
  const { project, media } = await loadProject(v.input, {
    ...v,
    demo: v.demo || command === 'demo',
    transcribe: command === 'transcribe',
  })
  const index = v.track - 1
  if (command === 'freeze') {
    const { freeze } = await import('./audio.js')
    project.tracks = (await freeze(project, index, media)).tracks
  }
  if (command === 'unfreeze') project.tracks[index] = thawTrack(project.tracks[index])
  const assets = await loadAssets(v.asset, media)
  const session = createSession(project, { beat: v.beat, media, assets })
  const tools = () => ({
    ...session.tools(),
    build,
    permissions: { edit: !v['read-only'], outputs: Object.keys(writers) },
  })
  const state = (params) => ({ ...session.state(params), warnings: session.project.warnings })
  if (command === 'tools') return print(tools())
  if (command === 'state')
    return print(
      state(
        Object.fromEntries(['track', 'clip', 'offset', 'limit'].filter((k) => k in v).map((k) => [k, v[k]])),
      ),
    )
  async function generate(format, { track, seconds, revision } = {}) {
    if (!Object.hasOwn(writers, format)) throw denied('No ' + format + ' output authorized at launch.')
    if (revision !== undefined && revision !== session.revision)
      throw Object.assign(Error('Stale revision. Read state before retrying.'), { code: 'STALE_REVISION' })
    const p = session.project
    if (track != null && !p.tracks[track - 1]) throw Error('Choose an existing track.')
    if (format === 'project') return packParts(p, media)
    if (format === 'midi') {
      if (seconds !== undefined) throw Error('seconds applies only to WAV.')
      return exportMidi(track ? { ...p, tracks: [p.tracks[track - 1]] } : p)
    }
    const { renderWav } = await import('./audio.js')
    return renderWav(p, media, { track, seconds })
  }
  if (agent) {
    await serveStdio(command, async (method, params) => {
      if (method === 'tools') return tools()
      if (method === 'state') return state(params)
      if (method === 'execute') {
        if (v['read-only']) throw denied('Read-only session.')
        return session.execute(params)
      }
      const format = method === 'save' ? 'project' : params.format
      const bytes = await generate(format, params)
      return { ...(await writers[format](bytes)), revision: session.revision }
    })
    return
  }
  const edits = command === 'apply' ? await session.execute(request) : undefined
  const outputs = []
  // Validate and render every requested format before publishing the first.
  const ready = []
  for (const format of Object.keys(writers))
    ready.push([
      format,
      await generate(format, {
        track: format === 'project' ? undefined : v.track,
        seconds: format === 'wav' ? v.seconds : undefined,
      }),
    ])
  for (const [format, data] of ready) outputs.push(await writers[format](data))
  const p = session.project
  print({
    ok: true,
    ...build,
    revision: session.revision,
    project: { name: p.name, bpm: p.bpm, tracks: p.tracks.length },
    warnings: p.warnings,
    edits,
    outputs,
  })
}
main().catch((e) => {
  console.error(JSON.stringify({ ok: false, error: { code: e.code ?? 'CLI_ERROR', message: e.message } }))
  process.exitCode = 1
})
