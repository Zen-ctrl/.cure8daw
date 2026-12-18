import { createHash } from 'node:crypto'
import { gunzip } from 'node:zlib'
import { promisify } from 'node:util'
import nativeFiles from './native-files.json' with { type: 'json' }

const decompress = promisify(gunzip)
const sha256 = (data) => createHash('sha256').update(data).digest('hex')

// The loader needs the SONAME. Store one regular file per library, never
// reproduce a link from an archive in a directory the app will execute from.
function libraryName(name) {
  if (!/^[a-zA-Z0-9_.-]+$/.test(name) || name.startsWith('.')) throw Error('Invalid engine component.')
  return name.replace(/(\.so\.\d+)\.\d+\.\d+$/, '$1').replace(/(\.\d+)\.\d+\.\d+\.dylib$/, '$1.dylib')
}

export function nativeFilesFor(target) {
  const members = nativeFiles[target]
  if (!members) return
  return Object.fromEntries(Object.entries(members).map(([name, hash]) => [libraryName(name), hash]))
}

// Only the flat, pinned llama.cpp release tarballs. Unrecognized records,
// links, extensions and directories never supply a filename or file content.
export async function nativeMembers(archive, spec, target, signal) {
  const allow = nativeFiles[target]
  if (!allow || archive.length !== spec.bytes || sha256(archive) !== spec.sha256)
    throw Error('Engine integrity check failed.')
  const tar = await decompress(archive, { maxOutputLength: 128 * 1024 * 1024 })
  const prefix = 'llama-' + spec.tag + '/'
  const found = new Map()
  for (let pos = 0; pos + 512 <= tar.length && tar[pos];) {
    signal?.throwIfAborted()
    const field = (offset, length) => tar.toString('utf8', pos + offset, pos + offset + length).split('\0')[0]
    const path = field(0, 100)
    const octal = field(124, 12).trim()
    if (!/^[0-7]{1,12}$/.test(octal)) throw Error('Invalid engine archive size.')
    const size = Number.parseInt(octal, 8)
    const regular = tar[pos + 156] === 0 || tar[pos + 156] === 48
    pos += 512
    const data = tar.subarray(pos, pos + size)
    pos += 512 * Math.ceil(size / 512)
    if (!regular || !path.startsWith(prefix)) continue
    const name = path.slice(prefix.length)
    if (!Object.hasOwn(allow, name)) continue
    const file = libraryName(name)
    const [bytes, hash] = allow[name]
    if (found.has(file) || size !== bytes || sha256(data) !== hash)
      throw Error('Unexpected native engine archive member.')
    found.set(file, data)
  }
  if (found.size !== Object.keys(allow).length) throw Error('Missing native engine components.')
  return found
}
