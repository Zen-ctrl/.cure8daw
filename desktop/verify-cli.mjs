import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unpack } from '../src/files.js'
import metadata from '../package.json' with { type: 'json' }

// Always run the shipped launcher. The native renderer can expose different
// channel views in Node and in the desktop runtime, even at the same ABI.
export async function verifyCli(executable, edition) {
  const cwd = await mkdtemp(join(tmpdir(), 'cure8 cli '))
  const env = { ...process.env }
  for (const key of ['DISPLAY', 'WAYLAND_DISPLAY', 'ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS']) delete env[key]
  const run = (args, input = '') => {
    const result = spawnSync(executable, args, {
      cwd,
      env,
      input,
      windowsHide: true,
      encoding: 'utf8',
      timeout: 60000,
    })
    if (result.error) throw result.error
    assert.equal(result.status, 0, result.stderr)
    return result.stdout
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line))
  }
  try {
    const [version] = run(['version'])
    assert.equal(version.edition, edition)
    assert.equal(version.version, metadata.version)
    assert.equal(version.headless, true)
    const title = 'Séquence № 8'
    const commands = [
      { action: 'setProject', bpm: 120 },
      { action: 'addTrack', instrument: 'piano' },
      { action: 'addClip', duration: 4, notes: [{ pitch: 69, start: 0, duration: 1.5 }] },
    ]
    const requests = [
      ['execute', { commands, revision: 0, dryRun: true }],
      ['execute', { commands, revision: 0 }],
      ['execute', { commands, revision: 0 }],
      ['save', { revision: 1 }],
      ['export', { format: 'midi', revision: 1 }],
      ['export', { format: 'wav', revision: 1, seconds: 1 }],
    ]
    const input =
      requests.map(([method, params], id) => JSON.stringify({ id, method, params })).join('\n') + '\n'
    const replies = run(
      ['stdio', '--name', title, '-o', 'new track.cure8', '--wav', 'a.wav', '--midi', 'a.mid'],
      input,
    )
    assert.deepEqual(
      replies.map((item) => item.ok),
      [true, true, false, true, true, true],
      JSON.stringify(replies),
    )
    assert.equal(replies[2].error.code, 'STALE_REVISION')
    const { project } = unpack(await readFile(join(cwd, 'new track.cure8')))
    assert.equal(project.name, title)
    assert.equal(project.tracks.length, 1)
    assert.equal(project.tracks[0].clips[0].notes[0].pitch, 69)
    const [read] = run(['state', 'a.mid'])
    assert.equal(read.notes[0].pitch, 69)
    const wave = await readFile(join(cwd, 'a.wav'))
    assert.equal(wave.length, 44 + 44100 * 4)
    let peak = 0
    for (let i = 44; i < wave.length; i += 2) peak = Math.max(peak, Math.abs(wave.readInt16LE(i)))
    assert.ok(peak > 100 && peak < 32767, 'Invalid or silent packaged mix. Peak ' + peak)
    run(['freeze', 'new track.cure8', '--track', '1', '-o', 'frozen.cure8'])
    run(['render', 'frozen.cure8', '--seconds', '1', '-o', 'preview.wav'])
    const preview = await readFile(join(cwd, 'preview.wav'))
    assert.ok(
      preview.subarray(44).some((x) => x !== 0),
      'Silent frozen track',
    )
    console.log('CURE8 CLI', edition, version.version, 'passed, peak', peak)
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}
