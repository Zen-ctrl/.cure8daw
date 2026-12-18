import { lstat, opendir, readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
import { metadata } from './logic-metadata.js'
import { logicData } from './logic-data.js'
import { midi } from './midi.js'
import { label, track } from './common.js'

const MiB = 1024 * 1024
const audio = /\.(?:wav|aif|aiff|aifc|caf|flac|mp3|ogg|aac|m4a|opus|webm)$/i
const sidecar = /\.(?:mid|midi)$/i
const keyOf = (s) => s.normalize('NFC').toLowerCase()
const safe = (name) =>
  name &&
  !/[:\\/\0-\x1f]/.test(name) &&
  !/[ .]$/.test(name) &&
  name !== '.' &&
  name !== '..' &&
  !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name)
const base = (name) => name.replaceAll('\\', '/').split('/').at(-1)
const error =
  'No readable Logic regions or local audio/MIDI assets were found. Include the media folder or import exported MIDI and audio stems.'
const isLogic = (name) => /\.(logicx|logic|lso)$/i.test(name)
function table(rows) {
  const map = new Map()
  for (const row of rows) {
    if (row.name.split('/').some((n) => !safe(n) || n.startsWith('._') || n === '__MACOSX')) continue
    const key = keyOf(row.name)
    if (map.has(key)) throw Error('Ambiguous duplicate file in the Logic project.')
    map.set(key, row)
  }
  return map
}
async function inspect(rows, name) {
  const files = table(rows)
  async function plist(key) {
    const f = files.get(key)
    if (f && f.size <= 2 * MiB) return metadata(await f.read(2 * MiB))
    return {}
  }
  const info = await plist('resources/projectinformation.plist')
  const variants = [...files.keys()].filter((k) => /^alternatives\/\d{1,6}\/projectdata$/.test(k)).sort()
  const current =
    variants.find((k) => Number(k.split('/')[1]) === Number(info.ActiveVariant)) ||
    variants.find((k) => Number(k.split('/')[1]) === 0) ||
    variants[0] ||
    'projectdata'
  const variant = current.slice(0, -'projectdata'.length)
  const meta = await plist(variant + 'metadata.plist')
  const data = files.get(current)
  if (!data && !isLogic(name) && !files.has('resources/projectinformation.plist')) throw Error(error)
  const title = label(name.replace(/\.(logicx|logic|lso)$/i, ''))
  const version = label(info.LastSavedFrom) || 'Logic'
  let p = data ? logicData(await data.read(128 * MiB), title) : null
  const arranged = p?._logicEmpty || p?.tracks?.some((t) => t.clips.length)
  if (p) delete p._logicEmpty
  if (!arranged) p = { name: title, tracks: [], warnings: [], bpm: 120 }
  p.warnings ??= []
  if (Number(meta.BeatsPerMinute) >= 20 && Number(meta.BeatsPerMinute) <= 999) {
    const bpm = Math.round(Number(meta.BeatsPerMinute) * 1000) / 1000
    if (p.bpm !== bpm)
      for (const t of p.tracks) for (const c of t.clips) if (c.audioPath) c.duration *= bpm / p.bpm
    p.bpm = bpm
    p.warnings = p.warnings.filter((w) => !w.startsWith('No readable Logic tempo'))
  }
  const root = String(meta.SongKey || '')
    .trim()
    .replace('♭', 'b')
    .replace('♯', '#')
  if (/^[A-G][#b]?$/.test(root)) {
    p.root =
      ({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[root[0]] +
        (root[1] === '#' ? 1 : root[1] === 'b' ? -1 : 0) +
        12) %
      12
    p.scale = /minor/i.test(meta.SongGenderKey) ? 'Minor' : 'Major'
  }
  if (variants.length > 1)
    p.warnings.push(
      'Opened alternative ' + current.split('/')[1] + ' of ' + variants.length + ' saved alternatives.',
    )
  if (
    meta.SongSignatureNumerator &&
    (+meta.SongSignatureNumerator !== 4 || +meta.SongSignatureDenominator !== 4)
  )
    p.warnings.push('The original meter differs from the 4/4 display.')
  const assets = new Map(),
    scores = []
  for (const [k, f] of files) {
    if (!/^(?:(?:media\/)?(?:audio files|bounces|midi files)\/)?[^/]+$/.test(k)) continue
    if (audio.test(k)) {
      const leaf = base(k)
      if (!assets.has(leaf) || k.startsWith('media/audio files/')) assets.set(leaf, f)
    } else if (sidecar.test(k)) scores.push(f)
  }
  if (!arranged) {
    // Recover separately supplied music only. Do not guess original regions,
    // song order, or MIDI pitches from filenames or an opaque data stream.
    let budget = 16 * MiB,
      units = 0
    for (const f of scores.slice(0, 32)) {
      if (f.size > budget) continue
      budget -= f.size
      let song
      try {
        song = midi(await f.read(16 * MiB), base(f.name))
      } catch {
        continue
      }
      if (!p.tracks.length && !meta.BeatsPerMinute) p.bpm = song.bpm
      for (const t of song.tracks) {
        for (const c of t.clips) units += 1 + c.notes.length
        if (units > 300000 || p.tracks.length >= 512) throw Error('Too much MIDI in the project folder.')
        p.tracks.push(t)
      }
    }
    for (const f of assets.values()) {
      if (p.tracks.length >= 512) throw Error('Too many recordings in the project folder.')
      const fileName = base(f.name),
        t = track(fileName, 'audio', -6)
      t.mute = p.tracks.length > 0
      t.clips.push({
        name: fileName,
        start: 0,
        duration: 4,
        notes: [],
        fileName,
        audioPath: fileName,
        _wholeAsset: true,
      })
      p.tracks.push(t)
    }
    if (!p.tracks.length) throw Error(error)
    p.warnings.unshift(
      'Media recovery only. The Logic arrangement could not be decoded. Audio files start at bar one on separate tracks. Extra audio tracks start muted. Verify the timing and tempo before saving.',
    )
  }
  p.warnings.unshift(
    version +
      ' · Original project left unchanged. Plug-ins, routing, automation and later tempo changes are omitted.',
  )
  let missing = 0,
    budget = 384 * MiB
  const cache = new Map()
  for (const t of p.tracks)
    for (const c of t.clips) {
      if (!c.audioPath) continue
      const fileName = base(c.audioPath),
        entry = assets.get(keyOf(fileName))
      if (entry && !cache.has(entry)) {
        if (entry.size > 0 && entry.size <= Math.min(budget, 128 * MiB)) {
          budget -= entry.size
          cache.set(entry, await entry.path())
        } else cache.set(entry, null)
      }
      const file = cache.get(entry)
      c.fileName = fileName
      c.audioPath = file || fileName
      c.offline = !file
      if (!file) missing++
    }
  if (missing)
    p.warnings.push(
      missing + ' recording references unavailable. Select an offline region to relink its sound.',
    )
  return p
}
export async function logicArchive(rows, archiveName) {
  const roots = new Map()
  for (const row of rows) {
    const match =
      /^(.*?)(?:alternatives\/\d{1,6}\/projectdata|resources\/projectinformation\.plist|projectdata)$/i.exec(
        row.name,
      )
    if (match && !/project file backups|__macosx|undo data/i.test(match[1]))
      roots.set(keyOf(match[1]), match[1])
  }
  if (!roots.size) return
  const prefix = [...roots.values()].sort((a, b) => a.length - b.length)[0]
  const parent = prefix.replace(/[^/]+\.logicx?\/$/i, '')
  const selected = []
  for (const row of rows) {
    const key = keyOf(row.name)
    if (key.startsWith(keyOf(prefix))) selected.push({ ...row, name: row.name.slice(prefix.length) })
    else if (parent !== prefix && key.startsWith(keyOf(parent + 'Audio Files/')))
      selected.push({ ...row, name: row.name.slice(parent.length) })
  }
  const p = await inspect(selected, base(prefix.slice(0, -1)) || archiveName.replace(/\.zip$/i, ''))
  if (roots.size > 1) p.warnings.push('Multiple Logic packages found. Opened ' + p.name + '.')
  return p
}
async function list(folder, optional = false) {
  if (optional) {
    let st
    try {
      st = await lstat(folder)
    } catch {
      return []
    }
    if (!st.isDirectory() || st.isSymbolicLink()) return []
  }
  const out = []
  for await (const e of await opendir(folder)) {
    if (out.length >= 10000) throw Error('Too many entries in the project folder.')
    if (safe(e.name) && !e.isSymbolicLink() && !e.name.startsWith('._')) out.push(e)
  }
  return out
}
export async function folderProject(root) {
  if (isLogic(root)) return root
  const entries = await list(root)
  if (entries.some((e) => e.isDirectory() && /^alternatives$/i.test(e.name))) return root
  const projects = entries.filter((e) =>
    e.isDirectory() ? isLogic(e.name) : e.isFile() && /\.(cure8|als|flp|logicx?|lso|mmpz?)$/i.test(e.name),
  )
  if (projects.length !== 1)
    throw Error(
      'Choose one project file or a single .logicx package. This folder contains ' +
        projects.length +
        ' candidate projects.',
    )
  return path.join(root, projects[0].name)
}
export async function logicFolder(root) {
  const rows = []
  let visited = 0
  async function walk(folder, prefix = '', optional = false) {
    for (const e of await list(folder, optional)) {
      if (++visited > 10000) throw Error('Too many entries in the Logic package.')
      const name = prefix + e.name,
        full = path.join(folder, e.name)
      if (
        e.isDirectory() &&
        /^(alternatives(?:\/\d{1,6})?|resources|media|(?:media\/)?(?:audio files|bounces|midi files))$/i.test(
          name,
        )
      )
        await walk(full, name + '/', true)
      if (
        !e.isFile() ||
        (!/\/?(ProjectData|ProjectInformation\.plist|MetaData\.plist)$/i.test(name) &&
          !audio.test(name) &&
          !sidecar.test(name))
      )
        continue
      const stat = await lstat(full)
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink > 1) continue
      const resolved = await realpath(full)
      if (path.relative(folder, resolved) !== e.name) continue
      rows.push({
        name,
        size: stat.size,
        path: async () => resolved,
        read: async (limit) => {
          if (stat.size > limit) throw Error('Logic project component too large.')
          return readFile(resolved)
        },
      })
    }
  }
  await walk(root)
  if (
    isLogic(root) &&
    rows.some((f) =>
      /^(?:resources\/projectinformation\.plist|alternatives\/\d+\/projectdata)$/i.test(f.name),
    ) &&
    !rows.some((f) => /^(media\/)?audio files\//i.test(f.name))
  )
    await walk(path.join(path.dirname(root), 'Audio Files'), 'Audio Files/', true)
  return inspect(rows, path.basename(root))
}
export async function logicFile(bytes, file) {
  return inspect([{ name: 'ProjectData', size: bytes.length, read: async () => bytes }], path.basename(file))
}
