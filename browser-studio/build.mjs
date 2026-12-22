import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, mkdir, readdir, realpath, writeFile } from 'node:fs/promises'
import { dirname, resolve, posix, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parsers } from 'prettier/plugins/babel'
import sharp from 'sharp'
import { validateCatalog, validateExtension } from '../src/extensions/sdk.js'
import { normalizeTheme } from '../src/theme.js'
import { prepareImports } from './files-build.js'
import { zip } from './pack.mjs'

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)))
const read = async (path) => {
  const file = await realpath(join(root, path))
  assert(file.startsWith(root + sep), 'Unexpected file outside repository')
  return readFile(file)
}
const text = async (path) => (await read(path)).toString('utf8').replaceAll('\r\n', '\n')
const { version } = JSON.parse(await text('package.json'))
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const sizes = [16, 32, 48, 64, 128]
const icons = Object.fromEntries(sizes.map((n) => [n, 'assets/icon-' + n + '.png']))
const policy = [
  "default-src 'none'", "script-src 'self'", "worker-src 'self'", "object-src 'none'",
  "style-src 'self' 'unsafe-inline'", "font-src 'self' data:", "media-src 'self' blob:",
  "img-src 'self' data: blob:", "connect-src 'self'", "base-uri 'none'", "form-action 'none'",
].join('; ')

export function manifest(target) {
  assert(['chromium', 'firefox'].includes(target))
  return {
    manifest_version: 3,
    name: 'CURE8 Studio',
    version,
    description: 'Open a local music studio in a tab. Record, edit MIDI, write scores and export projects offline.',
    icons,
    incognito: 'not_allowed',
    action: { default_title: 'Open CURE8 Studio', default_icon: icons },
    commands: { _execute_action: { suggested_key: { default: 'Alt+Shift+8' } } },
    // Only the worker needs WebAssembly. The page also enforces the stricter
    // meta policy, which does not allow WASM or dynamic JavaScript evaluation.
    content_security_policy: { extension_pages: policy.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'") },
    ...(target === 'chromium' ? {
      minimum_chrome_version: '140',
      background: { service_worker: 'browser-studio/launch.js' },
    } : {
      browser_specific_settings: {
        gecko: {
          id: 'studio@cure8.media',
          strict_min_version: '140.0',
          data_collection_permissions: { required: ['none'] },
        },
      },
      background: { scripts: ['browser-studio/launch.js'] },
    }),
  }
}

async function builtins() {
  const catalog = validateCatalog(JSON.parse(await text('extensions/included/catalog.json')))
  const extensions = []
  for (const { id, sha256, ...meta } of catalog.extensions) {
    const bytes = await read('extensions/included/packages/' + id + '.cure8ext')
    assert.equal(digest(bytes), sha256, id + ' differs from the approved package')
    const item = JSON.parse(bytes.toString('utf8'))
    validateExtension(item)
    assert.equal(item.id, id)
    for (const [key, value] of Object.entries(meta)) assert.equal(item[key], value)
    extensions.push(item)
  }
  const themes = []
  for (const name of (await readdir(join(root, 'themes'))).sort()) {
    if (!name.endsWith('.cure8theme')) continue
    const theme = JSON.parse(await text('themes/' + name))
    normalizeTheme(theme)
    themes.push(theme)
  }
  // First-run tool setup must not parse or retain the artwork in theme files.
  const source = (name, items) => 'export const ' + name + ' = ' + JSON.stringify(items) + '\n'
  return {
    tools: source('catalog', catalog) + source('extensions', extensions),
    themes: source('themes', themes),
  }
}

// Keep the shared instrument panels. Omit desktop tests and native VST controls.
function productionApp(source) {
  const cut = (start, end, insertion = '') => {
    const a = source.indexOf(start)
    const b = source.indexOf(end, a)
    assert(a >= 0 && b > a, 'Review desktop test boundaries before rebuilding')
    source = source.slice(0, a) + insertion + source.slice(b)
  }
  cut('async function smoke() {', 'let booted = false,')
  cut('  const model = circuitModel(item, info)', '  const editor = config.mac && info.editor')
  cut("if (ready === 'sampleTest')", '    try {\n      if (ready) await locked(() => load(ready))', '{\n')
  return source
}

// Parse imports instead of copying the desktop src tree. Include dynamically
// imported workers, all AudioWorklets and the lazy score renderer.
async function references(source) {
  const deps = []
  const ast = await parsers.babel.parse(source, {})
  function visit(node) {
    if (!node || typeof node !== 'object') return
    if (['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration', 'ImportExpression'].includes(node.type)) {
      if (node.source) {
        assert(node.source.type === 'StringLiteral', 'Use literal imports in the browser editor')
        deps.push(node.source.value)
      }
    }
    if (node.type === 'NewExpression' && node.callee.name === 'URL') {
      const [path, base] = node.arguments
      if (base?.object?.type === 'MetaProperty') {
        assert(path.type === 'StringLiteral' && base.property.name === 'url')
        deps.push(path.value)
      }
    }
    for (const field of Object.keys(node)) if (!['loc', 'tokens', 'comments'].includes(field)) visit(node[field])
  }
  visit(ast.program)
  return deps
}

export async function editor() {
  const files = new Map()
  const generated = await prepareImports()
  const { tools, themes } = await builtins()
  generated.set('browser-studio/builtins.js', tools)
  generated.set('browser-studio/themes.js', themes)
  generated.set('src/app.js', productionApp(await text('src/app.js')))
  const include = async (path) => {
    if (files.has(path)) return
    assert((['atelier/palette.js','atelier/art.mjs'].includes(path) || /^(?:src|browser-studio|vendor\/vexflow|assets)\/[a-zA-Z0-9_./-]+\.js$/.test(path)) &&
      !path.includes('..') && !/^(?:src\/(?:main\.js|cli\/|plugins\/native\/)|browser-studio\/files-build\.js)/.test(path),
      'Unexpected browser module ' + path)
    const physical = path.replace(/^vendor\/vexflow\//, 'node_modules/vexflow/build/esm/')
    const js = (generated.get(path) ?? await text(physical))
      .replaceAll('../node_modules/vexflow/build/esm/', '../vendor/vexflow/')
      .replaceAll('\r\n', '\n')
    files.set(path, Buffer.from(js))
    for (const dep of await references(js)) {
      assert(/^\.\.?\//.test(dep), path + ' imports an external module ' + dep)
      await include(posix.join(posix.dirname(path), dep))
    }
  }
  await include('browser-studio/launch.js')
  await include('browser-studio/boot.js')
  assert(files.has('src/app.js'), 'The extension must load CURE8')
  const page = (await text('src/index.html'))
    .replace(/content="default-src [^"]+"/, 'content="' + policy + '"')
    .replace('<title>cure8daw</title>', '<title>CURE8 Studio</title>\n    <link rel="icon" href="../assets/icon-32.png" />')
    .replace('</head>', '  <link rel="stylesheet" href="../browser-studio/browser.css" />\n  </head>')
    .replace('src="app.js"', 'src="../browser-studio/boot.js"')
  assert(page.includes('src="../browser-studio/boot.js"') && page.includes(policy))
  files.set('src/index.html', Buffer.from(page))
  for (const [, css] of page.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)) {
    const file = posix.join('src', css)
    assert(/^(src|browser-studio)\/[\w/-]+\.css$/.test(file))
    files.set(file, Buffer.from(await text(file)))
  }
  for (const name of ['Geist', 'Lucide', 'VexFlow', 'bravura', 'academico', 'saxes', 'xmlchars']) {
    const path = 'assets/' + name + '-LICENSE.txt'
    files.set(path, Buffer.from(await text(path)))
  }
  for (const name of ['LICENSE', 'browser-studio/README.md', 'assets/mark.svg']) {
    files.set(name === 'browser-studio/README.md' ? 'README.md' : name, Buffer.from(await text(name)))
  }
  files.set('assets/geist.woff2', await read('assets/geist.woff2'))
  files.set('assets/atelier.wasm', await read('assets/atelier.wasm'))
  files.set('assets/audio-libav.wasm', await read('assets/audio-libav.wasm'))
  files.set('THIRD_PARTY.md', Buffer.from(await text('THIRD_PARTY.md')))
  const image = await read('assets/icon.png')
  for (const size of sizes) files.set(icons[size], await sharp(image).resize(size, size).png().toBuffer())
  return files
}

export async function build() {
  const output = join(root, 'build-cache', 'browser-studio')
  const base = await editor()
  for (const target of ['chromium', 'firefox']) {
    const files = new Map(base)
    files.set('manifest.json', Buffer.from(JSON.stringify(manifest(target), null, 2) + '\n'))
    const folder = join(output, target)
    await mkdir(folder, { recursive: true })
    assert.equal(await realpath(folder), folder)
    for (const entry of await readdir(folder, { withFileTypes: true, recursive: true })) {
      const relative = posix.join(entry.parentPath.slice(folder.length).replaceAll('\\', '/'), entry.name).replace(/^\//, '')
      assert(entry.isDirectory() || (entry.isFile() && files.has(relative)), 'Use an empty output folder. Unexpected ' + relative)
    }
    for (const [path, bytes] of files) {
      const dest = join(folder, path)
      await mkdir(dirname(dest), { recursive: true })
      await writeFile(dest, bytes)
    }
    const label = target === 'chromium' ? 'Chromium' : 'Firefox'
    const name = 'CURE8-Studio-' + version + '-' + label + '.zip'
    const bytes = zip(files)
    await writeFile(join(output, name), bytes)
    console.log(name, bytes.length, 'bytes', digest(bytes))
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await build()
