// SPDX-License-Identifier: GPL-3.0-or-later
import { copyFileSync, cpSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'
import {
  compile,
  destination,
  dpf,
  formats,
  linux,
  mac,
  modules,
  out,
  repo,
  run,
  source,
  target,
  windows,
  work,
  zig,
} from './toolchain.mjs'

// Some hosts omit the automation-output queue for instruments that only
// accept input parameters. Do not log to stderr in the audio callback.
// Stage a patched copy under the build directory, leaving upstream intact.
const wrapper = join(work, 'distrho')
cpSync(join(dpf, 'distrho'), wrapper, { recursive: true })
const processor = join(wrapper, 'src/DistrhoPluginVST3.cpp')
const logging = 'DISTRHO_SAFE_ASSERT_RETURN(outparamsptr != nullptr,);'
const original = readFileSync(processor, 'utf8')
assert.equal(original.split(logging).length, 2)
writeFileSync(processor, original.replace(logging, 'if (!outparamsptr) return;'))

for (const { name, title, kind, index, code, id } of modules) {
  const manifest = JSON.parse(
    readFileSync(join(repo, 'extensions/included/packages', id + '.cure8ext'), 'utf8'),
  )
  assert.equal(manifest.id, id)
  assert.equal(manifest.name, title)
  const synth = Number(kind.startsWith('Instrument'))
  // The wrapper and the DSP must both see exactly the same plug-in identity.
  writeFileSync(
    join(work, 'DistrhoPluginInfo.h'),
    `#pragma once
#define C8_INDEX ${index}
#define DISTRHO_PLUGIN_BRAND "CURE8"
#define DISTRHO_PLUGIN_MAKER "CURE8"
#define DISTRHO_PLUGIN_NAME "${name}"
#define DISTRHO_PLUGIN_LABEL "${name.replaceAll(' ', '')}"
#define DISTRHO_PLUGIN_HOMEPAGE "https://cure8.media"
#define DISTRHO_PLUGIN_URI "https://cure8.media/companions/${id}"
#define DISTRHO_PLUGIN_LICENSE "GPL-3.0-or-later"
#define DISTRHO_PLUGIN_BRAND_ID Cr8d
#define DISTRHO_PLUGIN_UNIQUE_ID ${code}
#define DISTRHO_PLUGIN_NUM_INPUTS ${synth ? 0 : 2}
#define DISTRHO_PLUGIN_NUM_OUTPUTS 2
#define DISTRHO_PLUGIN_IS_SYNTH ${synth}
#define DISTRHO_PLUGIN_IS_RT_SAFE 1
#define DISTRHO_PLUGIN_WANT_MIDI_INPUT ${synth}
#define DISTRHO_PLUGIN_WANT_TIMEPOS ${synth || id === 'echo-lane' ? 1 : 0}
#define DISTRHO_PLUGIN_HAS_UI 0
#define DISTRHO_PLUGIN_VST3_CATEGORIES "${kind}"
`,
  )
  for (const format of formats) {
    const { bundle, file } = destination(format, name)
    const symbols = join(dpf, 'utils', 'symbols', format)
    const flags = windows
      ? ['-shared']
      : mac
        ? ['-bundle', '-Wl,-exported_symbols_list,' + symbols + '.exp', '-framework', 'CoreFoundation']
        : [
            '-shared',
            '-fPIC',
            '-Wl,--version-script=' + symbols + '.version',
            '-Wl,-z,defs',
            '-ldl',
            '-pthread',
          ]
    const dir = dirname(file)
    mkdirSync(dir, { recursive: true })
    assert.equal(realpathSync(dir), dir)
    const build = join(work, id + '-' + format + (windows ? '.dll' : '.so'))
    compile([
      '-DDISTRHO_PLUGIN_TARGET_' + format.toUpperCase(),
      join(source, 'Plugin.cpp'),
      'distrho/DistrhoPluginMain.cpp',
      ...flags,
      '-o',
      build,
    ])
    const bytes = readFileSync(build)
    for (const root of [dpf, repo]) {
      assert(
        !bytes.includes(root) && !bytes.includes(root.replaceAll('\\', '/')),
        'Private build path in binary',
      )
    }
    copyFileSync(build, file)
    if (mac) {
      writeFileSync(
        join(bundle, 'Contents', 'Info.plist'),
        `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>media.cure8.companions.${id}.${format}</string>
  <key>CFBundleExecutable</key><string>${name}</string>
  <key>CFBundleName</key><string>${name}</string>
  <key>CFBundlePackageType</key><string>BNDL</string>
  <key>CFBundleVersion</key><string>0.1.0</string>
  <key>CFBundleShortVersionString</key><string>0.1.0</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
</dict>
</plist>
`,
      )
      run('codesign', ['--force', '--sign', '-', '--timestamp=none', bundle])
      run('codesign', ['--verify', '--strict', bundle])
    }
    console.log(target, name, format, statSync(file).size, 'bytes')
  }
}
const notices = join(out, 'notices')
mkdirSync(notices, { recursive: true })
assert.equal(realpathSync(notices), notices)
copyFileSync(join(source, 'README.md'), join(out, 'README.md'))
copyFileSync(join(repo, 'LICENSE'), join(out, 'LICENSE'))
copyFileSync(join(dpf, 'LICENSE'), join(notices, 'DPF.txt'))
if (formats.includes('vst2'))
  copyFileSync(join(dpf, 'distrho/src/xaymar-vst2/LICENSE'), join(notices, 'compatibility.txt'))
if (zig) {
  const names = ['libcxx.txt', 'libcxxabi.txt', 'libunwind.txt', 'ZIG.txt']
  if (!linux) names.push('MINGW.txt')
  for (const item of names) copyFileSync(join(repo, 'src/plugins/native/notices', item), join(notices, item))
}
