// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict'
import { copyFileSync, cpSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const source = dirname(fileURLToPath(import.meta.url))
// Share the release toolchain and plug-in bundle paths, isolate all build products.
process.env.CURE8_COMPANIONS_BUILD =
  process.env.CURE8_TRACE_BUILD || join(source, '..', 'build-cache', 'trace')
const { compile, destination, dpf, linux, mac, out, repo, run, target, windows, work, zig } =
  await import('../companions/toolchain.mjs')
const name = 'CURE8 Trace'
const { bundle, file } = destination('vst3', name)
assert.equal(
  target,
  { win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform] + '-' + process.arch,
  'Use a native build runner to test the emitted VST3 events',
)

// Hosts may leave the two output queues disconnected. Suppress diagnostics in
// the callback and let the tracker retry rejected events on the following hop.
const wrapper = join(work, 'distrho')
cpSync(join(dpf, 'distrho'), wrapper, { recursive: true })
const processor = join(wrapper, 'src/DistrhoPluginVST3.cpp')
let code = readFileSync(processor, 'utf8')
for (const [from, to] of [
  ['DISTRHO_SAFE_ASSERT_RETURN(outparamsptr != nullptr,);', 'if (!outparamsptr) return;'],
  [
    'DISTRHO_CUSTOM_SAFE_ASSERT_ONCE_RETURN("MIDI output unsupported", fHostEventOutputHandle != nullptr, false);',
    'if (!fHostEventOutputHandle) return false;',
  ],
  ['event.note_on.pitch = data[1];', 'event.note_on.pitch = data[1]; event.note_on.note_id = -1;'],
  ['event.note_off.pitch = data[1];', 'event.note_off.pitch = data[1]; event.note_off.note_id = -1;'],
]) {
  assert.equal(code.split(from).length, 2)
  code = code.replace(from, to)
}
writeFileSync(processor, code)
copyFileSync(join(source, 'DistrhoPluginInfo.h'), join(work, 'DistrhoPluginInfo.h'))
const symbols = join(dpf, 'utils', 'symbols', 'vst3')
const flags = windows
  ? ['-shared']
  : mac
    ? ['-bundle', '-Wl,-exported_symbols_list,' + symbols + '.exp', '-framework', 'CoreFoundation']
    : ['-shared', '-fPIC', '-Wl,--version-script=' + symbols + '.version', '-Wl,-z,defs', '-ldl', '-pthread']
const build = join(work, 'trace' + (windows ? '.dll' : '.so'))
compile([
  '-DDISTRHO_PLUGIN_TARGET_VST3',
  join(source, 'Plugin.cpp'),
  'distrho/DistrhoPluginMain.cpp',
  ...flags,
  '-o',
  build,
])
const bytes = readFileSync(build)
for (const root of [dpf, repo, work])
  assert(!bytes.includes(root) && !bytes.includes(root.replaceAll('\\', '/')), 'Local build path in binary')
const dir = dirname(file)
mkdirSync(dir, { recursive: true })
assert.equal(realpathSync(dir), dir)
copyFileSync(build, file)
if (mac) {
  writeFileSync(
    join(bundle, 'Contents', 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>media.cure8.trace.vst3</string>
  <key>CFBundleExecutable</key><string>CURE8 Trace</string>
  <key>CFBundleName</key><string>CURE8 Trace</string>
  <key>CFBundlePackageType</key><string>BNDL</string>
  <key>CFBundleVersion</key><string>0.1.0</string>
  <key>CFBundleShortVersionString</key><string>0.1.0</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
</dict>
</plist>
`,
  )
  run('strip', ['-x', file])
  run('codesign', ['--force', '--sign', '-', '--timestamp=none', bundle])
  run('codesign', ['--verify', '--strict', bundle])
}
const size = statSync(file).size
console.log(target, name, 'VST3', size, 'bytes')
assert(size < 1024 * 1024, 'Investigate increased plug-in size before shipping')

const notices = join(out, 'notices')
mkdirSync(notices, { recursive: true })
assert.equal(realpathSync(notices), notices)
copyFileSync(join(source, 'README.md'), join(out, 'README.md'))
copyFileSync(join(repo, 'LICENSE'), join(out, 'LICENSE'))
copyFileSync(join(dpf, 'LICENSE'), join(notices, 'DPF.txt'))
const license = readFileSync(join(wrapper, 'src/travesty/base.h'), 'utf8').split('*/')[0]
assert(license.includes('Copyright') && license.includes('permission notice'))
writeFileSync(join(notices, 'travesty.txt'), license + '*/\n')
if (zig) {
  for (const item of ['libcxx.txt', 'libcxxabi.txt', 'libunwind.txt', 'ZIG.txt', 'MINGW.txt'])
    copyFileSync(join(repo, 'src/plugins/native/notices', item), join(notices, item))
}

const check = join(work, windows ? 'check.exe' : 'check')
compile([
  '-I' + join(repo, 'src/plugins/native'),
  join(source, 'check.cpp'),
  ...(windows ? ['-municode'] : linux ? ['-ldl'] : []),
  '-o',
  check,
])
run(check, [file])
