// Opt in after building the matching CURE8 Atelier fixtures and host.
// $env:CURE8_TEST_PLUGIN_UI = '1'; node --test tests/plugin-ui.test.js
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { tmpdir } from 'node:os'
import { mkdtemp, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { createRequire } from 'node:module'

for (const edition of ['Full', 'Lite']) {
  test(
    'Hidden ' +
      edition +
      ' editor routes clips through native Atelier VST3, Circuit VST2 and an identity effect',
    {
      skip: process.platform !== 'win32' || process.env.CURE8_TEST_PLUGIN_UI !== '1',
      timeout: 110000,
    },
    async (t) => {
      const profile = await mkdtemp(join(tmpdir(), 'cure8-plugin-ui-'))
      t.after(() => rm(profile, { recursive: true, force: true, maxRetries: 5 }))
      const electron = createRequire(import.meta.url)('electron')
      const { stdout } = await promisify(execFile)(
        electron,
        [
          '--mute-audio',
          '--disable-audio-output',
          '--disable-gpu',
          '--disable-background-networking',
          '--use-fake-device-for-media-stream',
          fileURLToPath(new URL('plugin-ui.cjs', import.meta.url)),
          profile,
          edition,
        ],
        { timeout: 100000, windowsHide: true },
      )
      const result = stdout.split(/\r?\n/).find((line) => line.startsWith('CURE8 UI '))
      assert.ok(result, stdout)
      t.diagnostic(result)
      assert.deepEqual(JSON.parse(result.slice(9)).edition, edition)
    },
  )
}
