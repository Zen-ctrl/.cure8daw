// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict'
import { join } from 'node:path'
import {
  compile,
  destination,
  formats,
  linux,
  modules,
  run,
  source,
  target,
  windows,
  work,
} from './toolchain.mjs'

const os = { win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform]
assert.equal(target, os + '-' + process.arch, 'Run the test on a matching target host')
const dsp = join(work, windows ? 'dsp-test.exe' : 'dsp-test')
compile([join(source, 'dsp-test.cpp'), '-o', dsp])
run(dsp, [])
const check = join(work, windows ? 'check.exe' : 'check')
compile([
  '-I' + join(source, '../src/plugins/native'),
  join(source, 'check.cpp'),
  ...(windows ? ['-municode'] : linux ? ['-ldl'] : []),
  '-o',
  check,
])
for (const { name, index } of modules) {
  for (const format of formats) {
    run(check, [format, destination(format, name).file, String(index)])
  }
}
