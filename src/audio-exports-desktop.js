import { lstat, open, realpath, unlink } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join } from 'node:path'
import { audioExporter, numbered } from './audio-exports.js'

const changed = () => Error('The output folder changed. Choose a folder again.')
const same = (a, b) => a?.dev === b?.dev && a?.ino === b?.ino

// Canonicalize the directory chosen in the native picker once and recheck
// its identity before every write. A batch only holds one file open at a time.
async function directory(selected) {
  if (!isAbsolute(selected)) throw changed()
  const root = await realpath(selected)
  const folder = await lstat(root, { bigint: true })
  if (!folder.isDirectory() || /\.asar(?:[\\/]|$)/i.test(root)) throw changed()
  async function check() {
    const info = await lstat(root, { bigint: true })
    if (!info.isDirectory() || !same(info, folder) || (await realpath(root)) !== root) throw changed()
  }

  const next = new Map()
  return async ({ leaf, bytes }) => {
    await check()
    const key = leaf.toUpperCase()
    // Exclusive creation protects source files, links, and simultaneous
    // exports from another instance, even if the picker confirmed Replace.
    for (let i = next.get(key) || 1; i <= 10000; i++) {
      const name = numbered(leaf, i)
      const target = join(root, name)
      let output, info
      try {
        output = await open(target, 'wx', 0o600)
      } catch (error) {
        if (error.code === 'EEXIST') continue
        throw error
      }
      try {
        info = await output.stat({ bigint: true })
        await check()
        await output.writeFile(bytes)
        await output.close()
        next.set(key, i + 1)
        return name
      } catch (error) {
        await output.close().catch(() => {})
        const unfinished = await lstat(target, { bigint: true }).catch(() => null)
        if (info && same(info, unfinished)) await unlink(target).catch(() => {})
        throw error
      }
    }
    throw Error('Choose another name or an empty output folder.')
  }
}

export function desktopAudioExporter({ saveAs, chooseFolder }) {
  return audioExporter({
    async single({ leaf, format, bytes }) {
      const file = await saveAs(leaf.slice(0, -format.length - 1), format)
      if (!file) return null
      if (extname(file).toLowerCase() !== '.' + format || /[:\\/\0]/.test(basename(file)))
        throw Error('Choose a .' + format + ' filename.')
      const write = await directory(dirname(file))
      return write({ leaf: basename(file), bytes })
    },
    async begin(count) {
      const folder = await chooseFolder(count)
      return folder ? { kind: 'folder', add: await directory(folder) } : null
    },
  })
}
