import { readdirSync } from 'node:fs'

// The upstream N-API package includes several operating systems in one tarball.
// Exclude all but the native binary so Lite stays small and macOS signs only local code.
export function packageCli(config, host) {
  const binding = {
    win32_x64: 'win32-x64-msvc',
    linux_x64: 'linux-x64-gnu',
    darwin_arm64: 'darwin-arm64',
    darwin_x64: 'darwin-x64',
  }[host]
  const dir = 'node_modules/node-web-audio-api'
  const native = 'node-web-audio-api.' + binding + '.node'
  const available = readdirSync(dir).filter((file) => file.endsWith('.node'))
  if (!binding || !available.includes(native)) throw Error('Missing offline audio engine for ' + host)
  for (const file of available) if (file !== native) config.files.push('!' + dir + '/' + file)
  config.asarUnpack = [dir + '/' + native]
  if (host === 'win32_x64') {
    config.extraFiles = [{ from: 'build-cache/cure8.exe', to: 'cure8.exe' }]
  } else config.extraResources.push({ from: 'desktop/cure8', to: 'cure8' })
  for (const [name, file] of [
    ['node-web-audio-api', 'LICENSE'],
    ['caller', 'LICENSE'],
    ['webidl-conversions', 'LICENSE.md'],
  ]) {
    config.extraResources.push({
      from: 'node_modules/' + name + '/' + file,
      to: 'cli-licenses/' + name + '.txt',
    })
  }
}
