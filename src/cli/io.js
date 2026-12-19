import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import {
  copyFile,
  link,
  lstat,
  mkdtemp,
  realpath,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { readLimited, unpack } from '../files.js'
import { clip, demo, normalize, project, track } from '../music.js'

export const audioExtension = /\.(wav|mp3|aif|aiff|aifc|caf|flac|ogg|m4a|aac|opus|webm)$/i
const MiB = 1024 * 1024

async function importAudio(file, { name, bpm, transcribe, mode = 'melody', grid }) {
  const bytes = await readLimited(file, 128 * MiB)
  const { audioDuration, transcribeAudio } = await import('./audio.js')
  const title = basename(file, extname(file))
  const p = project(name ?? title)
  if (bpm != null) p.bpm = bpm
  const take = transcribe ? await transcribeAudio(bytes, { bpm: p.bpm, mode, grid }) : null
  const duration = take?.duration ?? ((await audioDuration(bytes)) * p.bpm) / 60
  const id = randomUUID()
  p.tracks.push(
    track(title, 'audio', 0, [{ ...clip(title, 0, duration), audioId: id, fileName: basename(file) }]),
  )
  if (take) {
    const converted = track('Transcription', mode === 'drums' ? 'drums' : 'piano', 1, [
      clip(title, 0, duration, take.notes),
    ])
    converted.mute = true
    p.tracks.push(converted)
  }
  return { project: normalize(p), media: new Map([[id, bytes]]) }
}

async function external(file) {
  const { importProject } = await import('../imports/index.js')
  const cache = await mkdtemp(join(tmpdir(), 'cure8-import-'))
  try {
    if ((await stat(file)).isDirectory()) {
      const { folderProject } = await import('../imports/logic.js')
      file = await folderProject(await realpath(file))
    }
    const p = await importProject(file, cache)
    // The desktop importer validates references, including archive containment.
    // Store resolved media by ID and discard all paths before creating a session.
    const known = new Map(),
      media = new Map()
    let remaining = 384 * MiB
    for (const lane of p.tracks)
      for (const c of lane.clips) {
        const path = c.audioPath
        if (!path) continue
        c.fileName ||= basename(path)
        delete c.audioPath
        if (!c.offline && audioExtension.test(path) && !path.startsWith('\\\\')) {
          if (!known.has(path)) {
            try {
              const bytes = await readLimited(path, Math.min(remaining, 128 * MiB))
              if (!bytes.length) throw Error('Empty audio.')
              remaining -= bytes.length
              const id = randomUUID()
              known.set(path, id)
              media.set(id, bytes)
            } catch {
              known.set(path, null)
              p.warnings.push('Unable to embed ' + c.fileName + '.')
            }
          }
          c.audioId = known.get(path)
        }
        c.offline = !c.audioId
      }
    return { project: normalize(p), media }
  } finally {
    await rm(cache, { recursive: true, force: true })
  }
}

export async function loadProject(file, options = {}) {
  if (options.demo && file) throw Error('Choose a file or --demo.')
  if (options.transcribe && (!file || !audioExtension.test(file)))
    throw Error('Transcription requires an audio file.')
  if ((options.bpm != null || options.name != null) && (options.demo || (file && !audioExtension.test(file))))
    throw Error('--bpm and --name apply to new projects and audio input. Use edits for existing projects.')
  if (options.bpm != null && (!Number.isFinite(options.bpm) || options.bpm < 20 || options.bpm > 999))
    throw Error('Choose 20 to 999 BPM.')
  if (!file) {
    const p = options.demo ? demo() : project(options.name)
    if (options.bpm != null) p.bpm = options.bpm
    return { project: normalize(p), media: new Map() }
  }
  if (/\.cure8$/i.test(file)) return unpack(await readLimited(file))
  if (audioExtension.test(file)) return importAudio(file, options)
  return external(file)
}

const extensions = { project: /\.cure8$/i, wav: /\.wav$/i, midi: /\.midi?$/i }
async function identity(path) {
  try {
    const s = await lstat(path, { bigint: true })
    if (!s.isFile() || s.isSymbolicLink()) throw Error('Output must be a regular file.')
    return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':')
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
    return null
  }
}

// Snapshot the operator's destinations at launch. No tool accepts a path.
// A second save can replace our own file, but refuses intervening edits.
export async function destination(format, path, force = false) {
  if (!extensions[format]?.test(path))
    throw Error('Expected a ' + format + ' output file with the matching extension.')
  const file = join(await realpath(dirname(resolve(path))), basename(path))
  let last = await identity(file)
  if (last && !force)
    throw Object.assign(Error('Output exists. Use --force to replace ' + basename(file) + '.'), {
      code: 'OUTPUT_EXISTS',
    })
  return async (data) => {
    const temp = join(dirname(file), '.cure8-' + randomUUID() + '.tmp')
    try {
      await writeFile(temp, data, { flag: 'wx', mode: 0o600 })
      if ((await identity(file)) !== last)
        throw Object.assign(Error('Output changed outside this session.'), { code: 'OUTPUT_CHANGED' })
      if (last) await rename(temp, file)
      else {
        // Atomic no-replace publish on the same volume.
        try {
          await link(temp, file)
        } catch (e) {
          // FAT volumes and some sandboxes do not allow hard links.
          if (!['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV'].includes(e.code)) throw e
          await copyFile(temp, file, constants.COPYFILE_EXCL)
        }
        await unlink(temp)
      }
      last = await identity(file)
      return {
        format,
        file: basename(file),
        bytes: Array.isArray(data) ? data.reduce((n, b) => n + b.length, 0) : data.length,
      }
    } finally {
      await unlink(temp).catch(() => {})
    }
  }
}
