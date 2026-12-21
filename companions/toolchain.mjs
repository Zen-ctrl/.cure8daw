// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, realpathSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

export const source = dirname(fileURLToPath(import.meta.url))
export const repo = resolve(source, '..')
const { values } = parseArgs({
  options: {
    target: { type: 'string' },
    dpf: { type: 'string' },
    zig: { type: 'string' },
    format: { type: 'string', default: 'both' },
  },
})
export const target = values.target
assert(
  ['windows-x64', 'macos-arm64', 'macos-x64', 'linux-x64'].includes(target),
  'Missing or invalid --target',
)
assert(['vst2', 'vst3', 'both'].includes(values.format), 'Use --format vst2, vst3 or both')
export const formats = values.format === 'both' ? ['vst2', 'vst3'] : [values.format]
export const windows = target === 'windows-x64'
export const mac = target.startsWith('macos-')
export const linux = target === 'linux-x64'
export const arch = target.endsWith('arm64') ? 'arm64' : 'x86_64'
export const zig = values.zig
assert(values.dpf, 'Use --dpf <DPF checkout>')
export const dpf = realpathSync(values.dpf)
export const revision = '4238e1c7f0351bbe488d79f0899c540543ac7583'
const git = spawnSync('git', ['-C', dpf, 'rev-parse', 'HEAD'], { encoding: 'utf8' })
assert.equal(git.stdout?.trim(), revision, 'Use the DPF revision pinned in companions/README.md')
const changes = spawnSync(
  'git',
  ['-C', dpf, 'status', '--porcelain', '--', 'distrho', 'utils/symbols', 'LICENSE'],
  { encoding: 'utf8' },
)
assert(changes.status === 0 && !changes.stdout.trim(), 'DPF source must be clean')
assert(!windows || zig, 'Windows targets require --zig <path/to/zig>')
assert(!mac || (!zig && process.platform === 'darwin'), 'Apple builds use the native Xcode toolchain')
assert(!linux || zig || process.platform === 'linux', 'Linux targets require Linux or --zig')
const cache = resolve(process.env.CURE8_COMPANIONS_BUILD || join(repo, 'build-cache/companions'))
export const out = join(cache, target)
export const work = join(cache, 'scratch', target)
mkdirSync(work, { recursive: true })
assert.equal(realpathSync(work), work, 'Unexpected build path')
const env = {
  ...process.env,
  ZIG_GLOBAL_CACHE_DIR: process.env.ZIG_GLOBAL_CACHE_DIR || join(cache, 'global'),
  ZIG_LOCAL_CACHE_DIR: join(cache, 'local'),
}
export function run(command, args) {
  const proc = spawnSync(command, args, { cwd: work, env, stdio: 'inherit' })
  if (proc.error) throw proc.error
  assert.equal(proc.status, 0, command + ' failed')
}
const flags = zig
  ? ['c++', '-target', windows ? 'x86_64-windows-gnu' : 'x86_64-linux-gnu.2.28', '-s']
  : mac
    ? ['-arch', arch, '-mmacosx-version-min=11.0']
    : ['-s']
if (zig)
  assert.equal(spawnSync(zig, ['version'], { encoding: 'utf8' }).stdout?.trim(), '0.13.0', 'Use Zig 0.13.0')
export function compile(args) {
  run(zig || (mac ? 'clang++' : 'g++'), [
    ...flags,
    '-std=c++17',
    '-O2',
    '-DNDEBUG',
    '-fvisibility=hidden',
    '-fvisibility-inlines-hidden',
    '-ffp-contract=off',
    '-I' + source,
    '-I.',
    '-Idistrho',
    '-fmacro-prefix-map=' + repo + '=.',
    ...args,
  ])
}

export const modules = [
  { code: 'C8Ab', title: 'Answer Back', kind: 'Instrument|Synth' },
  { code: 'C8Bb', title: 'Break Builder', kind: 'Instrument|Drum' },
  { code: 'C8Gs', title: 'Glass Steps', kind: 'Instrument|Synth' },
  { code: 'C8Mc', title: 'Midnight Changes', kind: 'Instrument|Piano' },
  { code: 'C8Pr', title: 'Pocket Reset', kind: 'Instrument|Drum' },
  { code: 'C8El', title: 'Echo Lane', kind: 'Fx|Delay' },
  { code: 'C8Sl', title: 'Side Light', kind: 'Fx|Spatial' },
  { code: 'C8Vr', title: 'Velvet Room', kind: 'Fx|Reverb' },
].map(({ code, title, kind }, index) => ({
  code,
  title,
  kind,
  index,
  name: 'CURE8 ' + title,
  id: title.toLowerCase().replace(' ', '-'),
}))
assert.equal(new Set(modules.map((m) => m.code)).size, modules.length)

export function destination(format, name) {
  const folder = join(out, format.toUpperCase())
  const bundle = join(folder, name + (format === 'vst3' ? '.vst3' : '.vst'))
  const file = mac
    ? join(bundle, 'Contents', 'MacOS', name)
    : format === 'vst2'
      ? join(folder, name + (windows ? '.dll' : '.so'))
      : windows
        ? join(bundle, 'Contents', 'x86_64-win', name + '.vst3')
        : join(bundle, 'Contents', 'x86_64-linux', name + '.so')
  return { bundle, file }
}
