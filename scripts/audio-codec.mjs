// Rebuild the vendored, offline audio worker dependencies from a clean
// npm pack @libav.js/variant-obsolete@4.10.6 (extract it, then pass package/dist).
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
const dist = process.argv[2]
assert(dist, 'Pass the extracted dist folder.')
const prefix = 'libav-4.10.6.1.1-obsolete.wasm.'
async function pinned(ext, hash) {
  const bytes = await readFile(resolve(dist, prefix + ext))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), hash)
  return bytes
}
const js = (await pinned('js', '7144661368a298e53b283e037d83c692fcbd3069d296db73cbb861b4dbd2ac63')).toString()
const wasm = await pinned('wasm', '776274a707af3ba9b4f80e7c2ad34df4c650383b85d34bb019d74eb9e3997c65')
// Keep the notices and single-threaded factory. Omit the generic RPC worker
// and its UMD registration. Only the CURE8 worker supplies the WASM bytes.
const end = js.indexOf("if (typeof exports === 'object' && typeof module === 'object')")
assert(end > 250000 && js.slice(0,end).includes('var LibAVFactory'))
const wrapped = '// Adapted for CURE8 by scripts/audio-codec.mjs. See THIRD_PARTY.md.\n' +
  'const process = undefined, self = globalThis.self ?? {location:{href:import.meta.url}}\n' +
  js.slice(0, end) + '\nexport default LibAVFactory\n'
await writeFile(new URL('../assets/audio-libav.js', import.meta.url), wrapped.replace(/[ \t]+$/gm, ''))
await writeFile(new URL('../assets/audio-libav.wasm', import.meta.url), wasm)
