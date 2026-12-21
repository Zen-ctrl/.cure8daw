import fs from 'node:fs'
import { resolve } from 'node:path'
import { verifyCli } from './desktop/verify-cli.mjs'
import { build, Platform } from 'electron-builder'
import { checkPackPaths } from './scripts/pack-paths.mjs'
import { packageCli } from './scripts/cli-package.mjs'
checkPackPaths()
const config = JSON.parse(fs.readFileSync('build-settings.json', 'utf8'))
const lite = process.argv.includes('--lite')
packageCli(config, 'win32_x64')
config.extraMetadata = { cure8Edition: lite ? 'lite' : 'full' }
// Both editions upgrade the same app. Label the installer and Windows Apps
// entry while preserving the executable, profile, shortcut and upgrade key.
config.nsis.uninstallDisplayName = 'CURE8 DAW ' + (lite ? 'Lite' : 'Full') + ' ${version} Beta'
config.nsis.include = 'desktop/windows-setup.nsh'
if (lite) {
  config.extraResources = config.extraResources.filter((entry) => entry.from !== 'runtime')
  config.nsis.artifactName = 'cure8daw-${version}-Lite-Setup.exe'
  config.directories = { output: 'dist/lite' }
}
if (process.argv.includes('--circuit')) {
  if (!lite || !process.argv.includes('--dir')) throw Error('Circuit preview requires --lite --dir.')
  config.appId = 'studio.cure8.circuit.preview'
  config.directories = { output: 'build-cache/circuit-preview' }
  config.extraMetadata.cure8CircuitPreview = true
}
for (const required of [
  'build-cache/cure8.exe',
  'src/plugins/bin/cure8host.exe',
  'src/plugins/bin/cure8host32.exe',
  'src/plugins/bin/cure8host-source.zip',
  ...(lite
    ? []
    : [
        'runtime/Qwen3-0.6B-Q8_0.gguf',
        'runtime/llama-server.exe',
        'runtime/llama-LICENSE.txt',
        'runtime/Qwen-LICENSE.txt',
      ]),
]) {
  if (!fs.existsSync(required)) throw Error('Missing ' + required + '. Run prepare.ps1 first.')
}
await build({
  targets: Platform.WINDOWS.createTarget(process.argv.includes('--dir') ? 'dir' : 'nsis'),
  config,
  publish: 'never',
})
await verifyCli(
  resolve(config.directories?.output ?? 'dist', 'win-unpacked', 'cure8.exe'),
  config.extraMetadata.cure8Edition,
)
