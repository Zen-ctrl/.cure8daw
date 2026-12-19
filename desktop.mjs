// Native Linux/macOS beta packages. Windows continues to use prepare.ps1 + pack.mjs.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { chmod, copyFile, mkdir, mkdtemp, readFile, readdir, stat, writeFile, rm } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Arch, build, Platform } from 'electron-builder'
import sharp from 'sharp'
import { packageCli } from './scripts/cli-package.mjs'
import { checkPackPaths } from './scripts/pack-paths.mjs'
import defaults from './build-settings.json' with { type: 'json' }
import metadata from './package.json' with { type: 'json' }
import assets from './src/ai-assets.json' with { type: 'json' }
import { install } from './src/models.js'
import { desktopRuntime } from './src/runtime.js'

const root = fileURLToPath(new URL('.', import.meta.url))
export const hosts = {
  linux_x64: 'Linux-x64',
  darwin_arm64: 'macOS-arm64',
  darwin_x64: 'macOS-x64',
}

export function plan(host, lite, stage) {
  const label = hosts[host]
  if (!Object.hasOwn(hosts, host))
    throw Error('Use native Linux x64, macOS x64 or macOS arm64. Windows uses pack.mjs.')
  const edition = lite ? 'Lite' : 'Full'
  const mac = host.startsWith('darwin_')
  const extensions = mac ? ['dmg', 'zip'] : ['AppImage']
  const output = 'dist/desktop/' + label + '/' + edition
  const prefix = 'cure8daw-' + metadata.version + '-' + label + '-' + edition
  const artifacts = extensions.map((ext) => join(output, prefix + '.' + ext))
  const arch = host.endsWith('_arm64') ? Arch.arm64 : Arch.x64
  const targets = (mac ? Platform.MAC : Platform.LINUX).createTarget(extensions, arch)
  const config = structuredClone(defaults)
  packageCli(config, host)
  delete config.win
  delete config.nsis
  config.directories = { output }
  config.extraMetadata = { cure8Edition: edition.toLowerCase() }
  config.extraResources = config.extraResources.filter(
    (resource) => !['runtime', 'plugins'].includes(resource.to),
  )
  if (!lite) config.extraResources.push({ from: join(stage, 'runtime'), to: 'runtime', filter: ['*'] })
  config.artifactName = prefix + '.${ext}'
  const icon = join(stage, 'icon.png')
  if (mac) {
    config.extraResources.push({
      from: join(stage, 'plugins'),
      to: 'plugins',
      filter: ['cure8host', 'NOTICE.txt', 'cure8host-source.zip'],
    })
    config.mac = {
      icon,
      category: 'public.app-category.music',
      identity: '-',
      hardenedRuntime: true,
      notarize: false,
      entitlements: 'desktop/entitlements.plist',
      entitlementsInherit: 'desktop/entitlements.plist',
      extendInfo: {
        NSMicrophoneUsageDescription: 'Record vocals and instruments into your Cure 8 DAW project.',
      },
    }
    config.dmg = { sign: false, writeUpdateInfo: false }
  } else {
    config.linux = { icon, category: 'AudioVideo', executableName: 'cure8daw' }
    for (const assoc of config.fileAssociations ?? [])
      if (assoc.ext === 'cure8') assoc.mimeType = 'application/x-cure8'
  }
  return { output, artifacts, targets, config }
}

async function sha256(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

function run(tool, args, options = {}) {
  return execFileSync(tool, args, { stdio: 'inherit', ...options })
}

async function intelMac(stage, runtime) {
  const spec = assets.engines.darwin_x64
  if (spec.tag !== assets.engines.win32_x64.tag || !/^[0-9a-f]{40}$/.test(spec.commit))
    throw Error('Missing pinned Intel Mac source revision.')
  // The official release has no macOS Intel build. Use a static, CPU-only server.
  const src = join(stage, 'llama.cpp')
  const dir = join(stage, 'cmake')
  run('git', ['init', '-q', src])
  run('git', [
    '-C',
    src,
    'fetch',
    '--quiet',
    '--depth=1',
    'https://github.com/ggml-org/llama.cpp.git',
    spec.commit,
  ])
  run('git', ['-C', src, 'checkout', '--quiet', '--detach', spec.commit])
  const actual = run('git', ['-C', src, 'rev-parse', 'HEAD'], { stdio: 'pipe', encoding: 'utf8' }).trim()
  if (actual !== spec.commit || (await sha256(join(src, 'LICENSE'))) !== assets.engines.win32_x64.licenseHash)
    throw Error('Intel Mac source verification failed.')
  run('cmake', [
    '-S',
    src,
    '-B',
    dir,
    '-DCMAKE_BUILD_TYPE=Release',
    '-DCMAKE_OSX_ARCHITECTURES=x86_64',
    '-DCMAKE_OSX_DEPLOYMENT_TARGET=13.0',
    '-DBUILD_SHARED_LIBS=OFF',
    '-DGGML_NATIVE=OFF',
    '-DGGML_METAL=OFF',
    '-DGGML_BLAS=OFF',
    '-DGGML_OPENMP=OFF',
    '-DLLAMA_BUILD_TESTS=OFF',
    '-DLLAMA_BUILD_EXAMPLES=OFF',
    '-DLLAMA_BUILD_APP=OFF',
    '-DLLAMA_BUILD_SERVER=ON',
    '-DLLAMA_BUILD_UI=OFF',
    '-DLLAMA_USE_PREBUILT_UI=OFF',
    '-DLLAMA_OPENSSL=OFF',
  ])
  run('cmake', ['--build', dir, '--target', 'llama-server', '--parallel', '3'])
  await copyFile(join(dir, 'bin', 'llama-server'), join(runtime, 'llama-server'))
  await copyFile(join(src, 'LICENSE'), join(runtime, 'llama-LICENSE.txt'))
}

// Git checks out text as LF. Restore the publisher's line endings only if
// the resulting bytes match the pinned upstream license digest exactly.
export function qwenLicense(text) {
  const lf = text.replaceAll('\r\n', '\n')
  for (const body of [lf, lf.replaceAll('\n', '\r\n')]) {
    if (createHash('sha256').update(body).digest('hex') === assets.models.small.license.sha256)
      return body
  }
  throw Error('The Qwen license differs from the pinned model.')
}

async function prepareFull(stage, host) {
  const runtime = join(stage, 'runtime')
  await mkdir(runtime)
  if (host === 'darwin_x64') await intelMac(stage, runtime)
  else {
    const asset = assets.engines[host]
    const cache = resolve('build-cache', asset.url.split('/').at(-1))
    if (!existsSync(cache)) {
      const response = await fetch(asset.url, { signal: AbortSignal.timeout(300000) })
      if (!response.ok || !response.body) throw Error('Runtime download failed. HTTP ' + response.status)
      const bytes = Buffer.from(await response.arrayBuffer())
      if (bytes.length !== asset.bytes || createHash('sha256').update(bytes).digest('hex') !== asset.sha256)
        throw Error('Runtime download verification failed.')
      await writeFile(cache, bytes, { flag: 'wx' })
    }
    const dir = await desktopRuntime.stageEngine(cache, stage)
    if (!desktopRuntime.engineInstalled(stage)) throw Error('Incomplete native runtime')
    for (const name of await readdir(dir)) await copyFile(join(dir, name), join(runtime, name))
  }
  const exe = join(runtime, 'llama-server')
  await chmod(exe, 0o755)
  run(exe, ['--version'], { cwd: runtime })
  const spec = assets.models.small
  const weight = spec.files[0]
  const cache = resolve('build-cache', 'weights')
  const model = join(cache, weight.name)
  if (!existsSync(model)) await install(cache, false, AbortSignal.timeout(1200000), () => {})
  if ((await stat(model)).size !== weight.bytes || (await sha256(model)) !== weight.sha256)
    throw Error('Cached Qwen failed integrity verification.')
  const license = resolve('assets', 'Qwen-LICENSE.txt')
  await writeFile(join(runtime, 'Qwen-LICENSE.txt'), qwenLicense(await readFile(license, 'utf8')))
  await copyFile(model, join(runtime, weight.name))
}

async function makeIcon(stage) {
  const mark = await readFile('assets/mark.svg', 'utf8')
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" rx="240" fill="#000"/>' +
    mark.replace('<svg ', '<svg x="40" y="302" width="944" height="420" ') +
    '</svg>'
  await sharp(Buffer.from(svg)).png().toFile(join(stage, 'icon.png'))
}

export async function packageDesktop(lite) {
  process.chdir(root)
  checkPackPaths()
  const host = process.platform + '_' + process.arch
  if (!Object.hasOwn(hosts, host))
    throw Error('Native desktop build requires Linux x64 or macOS. For Windows use pack.mjs.')
  await mkdir('build-cache', { recursive: true })
  const stage = await mkdtemp(resolve('build-cache', 'desktop-'))
  try {
    const { config, targets, artifacts } = plan(host, lite, stage)
    await makeIcon(stage)
    if (process.platform === 'darwin')
      run('/bin/bash', ['src/plugins/native/build-mac.sh', join(stage, 'plugins')])
    if (!lite) await prepareFull(stage, host)
    const built = await build({ targets, config, publish: 'never' })
    const sums = []
    for (const file of artifacts) {
      if (!built.some((path) => resolve(path) === resolve(file)) || !(await stat(file)).size)
        throw Error('Missing desktop artifact ' + file)
      sums.push((await sha256(file)) + '  ' + basename(file))
      console.log('Built', file)
    }
    await writeFile(join(config.directories.output, 'SHA256SUMS'), sums.join('\n') + '\n')
  } finally {
    if (dirname(stage) === resolve('build-cache') && /^desktop-[a-zA-Z0-9]{6}$/.test(basename(stage)))
      await rm(stage, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.slice(2).some((arg) => arg !== '--lite')) throw Error('Usage: node desktop.mjs [--lite]')
  await packageDesktop(process.argv.includes('--lite'))
}
