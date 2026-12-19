// Static discovery only. Loading a bundle requires separate, explicit consent.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, open, readdir, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, extname, isAbsolute, join, resolve } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const cpus = new Map([[0x01000007, 'x64'], [0x0100000c, 'arm64']])

// A normal 64-bit Mach-O bundle or a universal binary with 32/64-bit fat headers.
// Read only the table and individual slice headers, without Xcode or Rosetta.
export async function architectures(executable) {
  const f = await open(executable, 'r')
  try {
    const { size } = await f.stat()
    const read = async (position, length) => {
      if (!Number.isSafeInteger(position) || position < 0 || position + length > size)
        throw Error('Invalid Mach-O offset')
      const buf = Buffer.alloc(length)
      if ((await f.read(buf, 0, length, position)).bytesRead !== length) throw Error('Truncated Mach-O')
      return buf
    }
    const slice = (buf) => buf.readUInt32LE(0) === 0xfeedfacf && [6, 8].includes(buf.readUInt32LE(12))
      ? cpus.get(buf.readUInt32LE(4)) : undefined
    const head = await read(0, 32)
    if (slice(head)) return [slice(head)]
    const magic = head.readUInt32BE(0)
    if (magic !== 0xcafebabe && magic !== 0xcafebabf) return []
    const count = head.readUInt32BE(4)
    if (!count || count > 64) return []
    const stride = magic === 0xcafebabe ? 20 : 32
    const table = await read(8, count * stride)
    const result = new Set()
    for (let i = 0; i < table.length; i += stride) {
      const cpu = cpus.get(table.readUInt32BE(i))
      if (!cpu) continue
      const start = stride === 20 ? table.readUInt32BE(i + 8) : Number(table.readBigUInt64BE(i + 8))
      const length = stride === 20 ? table.readUInt32BE(i + 12) : Number(table.readBigUInt64BE(i + 16))
      if (start < 8 + table.length || length < 32 || start + length > size) continue
      if (slice(await read(start, 32)) === cpu) result.add(cpu)
    }
    return [...result]
  } finally {
    await f.close()
  }
}

async function executableName(plist) {
  const { stdout } = await run('/usr/bin/plutil', ['-extract', 'CFBundleExecutable', 'raw', '-o', '-', plist],
    { timeout: 4000, maxBuffer: 4096 })
  return stdout.replace(/\r?\n$/, '')
}

async function nodeInfo(file, directory = false) {
  const info = await lstat(file, { bigint: true })
  if (directory ? !info.isDirectory() : !info.isFile()) throw Error('Unexpected plug-in bundle layout')
  return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':')
}

export async function bundleStamp(bundle, executable) {
  const contents = join(bundle, 'Contents')
  const dir = join(contents, 'MacOS')
  if ((await realpath(bundle)) !== bundle) throw Error('Plug-in bundle moved')
  const parts = [
    await nodeInfo(bundle, true), await nodeInfo(contents, true), await nodeInfo(dir, true),
    await nodeInfo(join(contents, 'Info.plist')), await nodeInfo(executable),
  ]
  return parts.join('|')
}

export async function scanMacBundles(extraDirs, {
  roots = ['/Library/Audio/Plug-Ins/VST3', join(homedir(), 'Library/Audio/Plug-Ins/VST3')],
  arch = process.arch,
  resolveName = executableName,
} = {}) {
  const seen = new Set()
  const records = new Map()
  let remaining = 25000
  async function visit(candidate, depth) {
    if (depth > 12 || --remaining < 0 || !(await lstat(candidate)).isDirectory()) return
    const path = await realpath(candidate)
    if (seen.has(path)) return
    seen.add(path)
    const ext = extname(path)
    if (ext.toLowerCase() !== '.vst3') {
      for (const child of await readdir(path, { withFileTypes: true })) {
        if (remaining <= 0) break
        if (child.isDirectory()) await visit(join(path, child.name), depth + 1).catch(() => {})
      }
      return
    }
    const contents = join(path, 'Contents')
    const plist = join(contents, 'Info.plist')
    await nodeInfo(contents, true)
    await nodeInfo(join(contents, 'MacOS'), true)
    const info = await lstat(plist)
    if (!info.isFile() || info.size > 4 * 1024 * 1024) return
    const name = await resolveName(plist)
    if (!name || name === '.' || name === '..' || /[/\\\0-\x1f]/.test(name)) return
    const executable = join(contents, 'MacOS', name)
    const stamp = await bundleStamp(path, executable)
    if (!(await architectures(executable)).includes(arch)) return
    const id = createHash('sha256').update(path).digest('hex').slice(0, 32)
    const item = { id, name: basename(path, ext), path, format: 'VST3', architecture: arch }
    records.set(id, { item, executable, stamp })
  }
  for (const dir of [...extraDirs.slice(0, 64), ...roots]) {
    if (typeof dir === 'string' && isAbsolute(dir)) await visit(resolve(dir), 0).catch(() => {})
  }
  return records
}
