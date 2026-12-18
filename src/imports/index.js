import { mkdir, readFile, realpath, stat, writeFile, lstat, open } from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { gunzipSync, inflateSync, crc32 } from 'node:zlib'
import yauzl from 'yauzl'
import { logicArchive, logicFolder, logicFile } from './logic.js'
import { live } from './ableton.js'
import { flStudio } from './flp.js'
import { lmms } from './lmms.js'
import { midi } from './midi.js'
export { exportMidi } from './midi.js'

const MiB = 1024 * 1024
const inputLimit = 128 * MiB
const expandedLimit = 192 * MiB
const formats = /\.(als|alc|flp|logicx?|lso|fsc|mmp|mmpz|mpt|mid|midi|kar|rmi)$/i
const audio = /\.(wav|mp3|aif|aiff|aifc|caf|flac|ogg|m4a|aac|opus|webm)$/i
const slash = (s) => s.replaceAll('\\', '/')
const baseName = (s) => path.posix.basename(slash(s))

function parse(data, name) {
  if (data.length > inputLimit) throw new Error('Project data exceeds 128 MiB.')
  const suffix = path.extname(name).toLowerCase()
  const title = path.basename(name, path.extname(name))
  switch (suffix) {
    case '.als':
    case '.alc':
      if (data[0] === 31 && data[1] === 139) data = gunzipSync(data, { maxOutputLength: expandedLimit })
      return live(data, title)
    case '.mmpz':
    case '.mmp':
    case '.mpt':
      if (data.length >= 6 && data[4] === 0x78 && data[0] !== 0x3c) {
        const size = data.readUInt32BE(0)
        if (size > expandedLimit) throw new Error('Expanded LMMS project exceeds 192 MiB.')
        data = inflateSync(data.subarray(4), { maxOutputLength: expandedLimit })
        if (size !== data.length) throw new Error('Incomplete LMMS compressed project.')
      }
      return lmms(data, title)
    case '.flp':
    case '.fsc':
      return flStudio(data, title)
    case '.mid':
    case '.midi':
    case '.kar':
    case '.rmi':
      return midi(data, title)
    default:
      throw new Error(
        'Unsupported project type. Use ALS, ALC, FLP, FSC, Logic packages, MMP, MMPZ, MPT, MIDI or a ZIP project.',
      )
  }
}

function within(root, file) {
  const rel = path.relative(root, file)
  return !!rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)
}

async function knownAudio(root, ref) {
  if (!ref || !audio.test(ref) || ref.length > 2048) return
  const clean = slash(ref)
  if (clean.startsWith('//') || /[:\0-\x1f]/.test(clean.replace(/^[a-z]:\//i, ''))) return
  const dest = path.resolve(root, clean)
  if (!within(root, dest)) return
  try {
    // Avoid following embedded links into other directories or device paths.
    let cursor = root
    for (const part of path.relative(root, dest).split(path.sep)) {
      if (/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part) || /[ .]$/.test(part)) return
      cursor = path.join(cursor, part)
      if ((await lstat(cursor)).isSymbolicLink()) return
    }
    const resolved = await realpath(dest)
    if (!within(root, resolved) || !audio.test(resolved)) return
    const file = await stat(resolved)
    if (file.isFile() && file.size > 0) return resolved
  } catch {
    /* missing file, unavailable library or denied access */
  }
}

async function coreLibraries() {
  const libraryRoots = []
  if (process.platform === 'win32') {
    const base = process.env.ProgramData || 'C:/ProgramData'
    for (const edition of ['Suite', 'Standard', 'Intro', 'Lite'])
      for (const major of [13, 12, 11, 10])
        libraryRoots.push(
          path.join(base, 'Ableton', 'Live ' + major + ' ' + edition, 'Resources', 'Core Library'),
        )
  }
  const candidates = await Promise.all(libraryRoots.map((root) => realpath(root).catch(() => null)))
  return [...new Set(candidates.filter(Boolean))]
}

async function resolveMedia(project, dir, fromZip) {
  const links = new Map()
  let missing = 0
  function link(c, dest) {
    c.audioPath = dest || c.fileName || 'Missing sample'
    if (!dest) {
      c.offline = true
      missing++
    }
  }
  // Collapse repeated sample references before touching disk. Keep insertion
  // order for the reference cap and the ZIP extraction budget.
  for (const track of project.tracks)
    for (const c of track.clips)
      if (c.audioPath) {
        const ref = c.audioPath,
          flat = baseName(ref)
        const key = JSON.stringify([ref, c._absolute, !!c._core])
        if (!links.has(key) && links.size < 2048)
          links.set(key, {
            ref,
            core: c._core,
            paths: [...new Set([ref, c._absolute, flat].filter(Boolean))],
            clips: [],
          })
        delete c._core
        delete c._absolute
        c.fileName = flat.slice(0, 160)
        const entry = links.get(key)
        if (entry) entry.clips.push(c)
        else link(c)
      }
  const jobs = [...links.values()]
  const libraries = jobs.some((job) => job.core) ? await coreLibraries() : []
  const allRoots = [...new Set([...libraries, dir])]
  async function find(job) {
    if (fromZip) {
      const result = await fromZip(job.ref)
      if (result) return result
    }
    for (const root of job.core ? allRoots : [dir])
      for (const ref of job.paths) {
        const result = await knownAudio(root, ref)
        if (result) return result
      }
  }
  // Limit filesystem work to eight simultaneous lookups. Keep archive
  // reads serial because they reserve space in a shared extraction budget.
  let next = 0
  async function worker() {
    while (next < jobs.length) {
      const job = jobs[next++]
      const dest = await find(job)
      for (const c of job.clips) link(c, dest)
    }
  }
  await Promise.all(Array.from({ length: Math.min(jobs.length, fromZip ? 1 : 8) }, worker))
  if (missing)
    project.warnings.push(
      missing +
        ' offline audio clip' +
        (missing === 1 ? '' : 's') +
        '. Only project-local samples and trusted Core Library files are linked.',
    )
  return project
}

async function contents(zip, entry, limit) {
  if (entry.isEncrypted()) throw new Error('Password-protected projects cannot be imported.')
  if (entry.uncompressedSize > limit) throw new Error('ZIP entry exceeds its size limit.')
  const stream = await zip.openReadStreamPromise(entry)
  let size = 0
  const data = []
  for await (const part of stream) {
    if ((size += part.length) > limit) throw new Error('Expanded ZIP exceeds the import limit.')
    data.push(part)
  }
  const buffer = Buffer.concat(data, size)
  if (size !== entry.uncompressedSize || crc32(buffer) !== entry.crc32)
    throw new Error('Corrupted ZIP entry.')
  return buffer
}

async function archive(file, cacheDir) {
  const zip = await yauzl.openPromise(file, { autoClose: false, validateEntrySizes: true })
  try {
    if (zip.entryCount > 10000) throw new Error('ZIP contains too many entries.')
    const logicRows = []
    let budget = 256 * MiB
    const cached = new Map()
    async function materialize(entry) {
      if (!cacheDir || !audio.test(entry.fileName)) return
      if (cached.has(entry)) return cached.get(entry)
      cached.set(entry, undefined)
      if (entry.uncompressedSize > Math.min(budget, inputLimit) || !entry.uncompressedSize) return
      budget -= entry.uncompressedSize
      const data = await contents(zip, entry, inputLimit)
      const digest = createHash('sha256').update(data).digest('hex')
      const key = digest + path.extname(entry.fileName).toLowerCase()
      // Only the content hash forms the filename, never an archive path.
      await mkdir(cacheDir, { recursive: true })
      const root = await realpath(cacheDir)
      try {
        await writeFile(path.join(root, key), data, { flag: 'wx' })
      } catch (err) {
        if (err.code !== 'EEXIST') throw err
        const known = await knownAudio(root, key)
        if (
          !known ||
          (await stat(known)).size !== data.length ||
          createHash('sha256')
            .update(await readFile(known))
            .digest('hex') !== digest
        )
          throw Error('Invalid cached project audio.')
      }
      const resolved = await knownAudio(root, key)
      cached.set(entry, resolved)
      return resolved
    }
    const projects = [],
      byPath = new Map(),
      byName = new Map()
    for await (const entry of zip.eachEntry()) {
      const key = entry.fileName.toLowerCase()
      if (key.startsWith('__macosx/') || baseName(key).startsWith('._')) continue
      if (!key.endsWith('/'))
        logicRows.push({
          name: entry.fileName,
          size: entry.uncompressedSize,
          read: (limit) => contents(zip, entry, limit),
          path: () => materialize(entry),
        })
      if (formats.test(key)) projects.push(entry)
      else if (audio.test(key)) {
        const fileName = baseName(key)
        byPath.set(key, entry)
        byName.set(fileName, byName.has(fileName) ? null : entry)
      }
    }
    const preferred = projects.filter((e) => /\.(flp|als|logicx?|lso|mmp|mmpz)$/i.test(e.fileName))
    if (!preferred.length) {
      const logic = await logicArchive(logicRows, path.basename(file))
      if (logic) return logic
    }
    const choices = preferred.length ? preferred : projects
    if (!choices.length) throw new Error('No supported project file found inside the ZIP.')
    const chosen = choices.sort((a, b) => a.fileName.length - b.fileName.length)[0]
    const data = await contents(zip, chosen, inputLimit)
    const project = /\.(logicx?|lso)$/i.test(chosen.fileName)
      ? await logicFile(data, chosen.fileName)
      : parse(data, baseName(chosen.fileName))
    if (choices.length > 1)
      project.warnings.push(
        'Multiple projects in ZIP. Opened ' + baseName(chosen.fileName).slice(0, 100) + '.',
      )
    const dir = path.posix.dirname(chosen.fileName).toLowerCase()
    return await resolveMedia(project, path.dirname(file), async (ref) => {
      if (!audio.test(ref)) return
      const lower = slash(ref).toLowerCase()
      const entry =
        byPath.get(path.posix.join(dir, lower)) || byPath.get(lower) || byName.get(baseName(lower))
      if (entry) return materialize(entry)
    })
  } finally {
    zip.close()
  }
}

export async function importProject(file, cacheDir) {
  const resolved = await realpath(file)
  const info = await stat(resolved)
  if (info.isDirectory()) return logicFolder(resolved)
  if (!info.isFile()) throw new Error('Choose a project file.')
  if (/\.zip$/i.test(resolved)) return archive(resolved, cacheDir)
  if (info.size > inputLimit) {
    if (/\.(logicx?|lso)$/i.test(resolved)) {
      const handle = await open(resolved, 'r')
      const head = Buffer.alloc(4)
      try {
        await handle.read(head, 0, 4, 0)
      } finally {
        await handle.close()
      }
      if (head.readUInt32LE(0) === 0x04034b50) return archive(resolved, cacheDir)
    }
    throw new Error('Project exceeds 128 MiB.')
  }
  const bytes = await readFile(resolved)
  if (/\.(logicx?|lso)$/i.test(resolved)) {
    if (bytes.length >= 4 && bytes.readUInt32LE(0) === 0x04034b50) return archive(resolved, cacheDir)
    return logicFile(bytes, resolved)
  }
  const project = parse(bytes, resolved)
  if (!project.tracks.some((t) => t.clips.some((c) => c.audioPath))) return project
  return resolveMedia(project, path.dirname(resolved))
}
