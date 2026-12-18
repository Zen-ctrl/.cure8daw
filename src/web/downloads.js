// Only the main process has access to DownloadItems and filesystem paths.
// The editor can act on a download by its project-scoped ID, never a URL or path.
import { createHash, randomUUID } from 'node:crypto'
import { constants, lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { copyFile, lstat, mkdtemp, open, realpath, rmdir, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import { safeAgentUrl } from './policy.js'

const MiB = 1024 * 1024
const limits = { audio: 128 * MiB, midi: 16 * MiB }
const unsupported = 'Only audio and Standard MIDI downloads are supported.'
const changed = 'The download was moved or changed. Download it again.'
const oversize = (kind) =>
  kind === 'midi' ? 'MIDI files may be up to 16 MiB.' : 'Audio files may be up to 128 MiB.'

function fromWeb(value) {
  const url = new URL(value)
  return Boolean(safeAgentUrl(url.protocol === 'blob:' ? url.origin : value))
}

function description(item, audioExt) {
  const name = item.getFilename().normalize('NFKC').trim()
  const suffix = extname(name).toLowerCase()
  const stem = name.slice(0, -suffix.length).trim()
  if (
    !stem ||
    stem.startsWith('.') ||
    /[<>:"/\\|?*\p{Cc}\p{Cf}]/u.test(name) ||
    /^(con|prn|aux|nul|com\d|lpt\d|conin\$|conout\$) *(\.|$)/i.test(stem) ||
    /\.(exe|com|dll|cmd|bat|ps1|js|vbs|hta|lnk|url|scr|msi)(\.|$)/i.test(stem) ||
    /^(text\/|application\/(javascript|x-msdownload|x-msdos-program|x-dosexec|x-sh|x-bat|zip|pdf))/i.test(
      item.getMimeType(),
    ) ||
    !fromWeb(item.getURL()) ||
    !item.getURLChain().every(fromWeb)
  )
    return
  const kind = ['.mid', '.midi'].includes(suffix)
    ? 'midi'
    : audioExt.includes(suffix.slice(1))
      ? 'audio'
      : null
  if (kind) return { name: Array.from(stem).slice(0, 80).join('') + suffix, kind }
}

// Match the actual container, even for servers advertising octet-stream.
// The application's audio decoder and isolated MIDI parser run on import.
async function matches(bytes, size, ext, handle) {
  const tag = (offset, text) => bytes.toString('latin1', offset, offset + text.length) === text
  if (size < 12) return false
  switch (ext) {
    case '.mid':
    case '.midi': {
      if (
        size < 26 ||
        !tag(0, 'MThd') ||
        bytes.readUInt16BE(8) > 2 ||
        !bytes.readUInt16BE(10) ||
        !bytes.readUInt16BE(12)
      )
        return false
      const start = 8 + bytes.readUInt32BE(4)
      return (
        start >= 14 &&
        start + 8 <= bytes.length &&
        tag(start, 'MTrk') &&
        bytes.readUInt32BE(start + 4) <= size - start - 8
      )
    }
    case '.wav':
      return size >= 44 && (tag(0, 'RIFF') || tag(0, 'RF64')) && tag(8, 'WAVE') && bytes.includes('fmt ', 12)
    case '.aif':
    case '.aiff':
    case '.aifc':
      return size >= 54 && tag(0, 'FORM') && (tag(8, 'AIFF') || tag(8, 'AIFC')) && bytes.includes('COMM', 12)
    case '.flac':
      return size > 42 && tag(0, 'fLaC') && (bytes[4] & 127) === 0 && bytes.readUIntBE(5, 3) === 34
    case '.ogg':
    case '.opus':
      return (
        tag(0, 'OggS') &&
        bytes[4] === 0 &&
        (bytes.includes('OpusHead', 27) ||
          (ext === '.ogg' && (bytes.includes('vorbis', 27) || bytes.includes('FLAC', 27))))
      )
    case '.webm':
      return bytes.readUInt32BE() === 0x1a45dfa3 && bytes.includes('webm', 4)
    case '.m4a':
      return (
        size >= 24 &&
        tag(4, 'ftyp') &&
        bytes.readUInt32BE() <= size &&
        ['M4A ', 'isom', 'mp42', 'mp41', 'dash', 'iso2', 'avc1'].some((v) => tag(8, v))
      )
    case '.mp3':
    case '.aac': {
      let p = 0
      if (tag(0, 'ID3')) {
        if (bytes[3] < 2 || bytes[3] > 4 || bytes.subarray(6, 10).some((b) => b > 127)) return false
        p = 10 + bytes.subarray(6, 10).reduce((n, b) => n * 128 + b, 0)
        if (bytes[3] === 4 && bytes[5] & 16) p += 10
      }
      if (p + 4 >= size) return false
      // Album art can move the first frame beyond the initial verification block.
      if (p + 4 > bytes.length) {
        const frame = Buffer.alloc(4)
        if ((await handle.read(frame, 0, 4, p)).bytesRead !== 4) return false
        bytes = frame
        p = 0
      }
      if (bytes[p] !== 255) return false
      return ext === '.aac'
        ? (bytes[p + 1] & 0xf6) === 0xf0
        : (bytes[p + 1] & 0xe6) === 0xe2 &&
            (bytes[p + 1] & 24) !== 8 &&
            (bytes[p + 2] & 12) !== 12 &&
            (bytes[p + 2] & 240) !== 240
    }
    default:
      return false
  }
}

async function verify(file, record, keep = false) {
  const info = await lstat(file)
  if (!info.isFile() || info.nlink !== 1 || relative(file, await realpath(file))) throw Error(changed)
  const handle = await open(file, 'r')
  try {
    const { size, dev, ino } = await handle.stat()
    if (!size || size > limits[record.kind] || dev !== info.dev || ino !== info.ino || size !== info.size)
      throw Error(changed)
    if (record.digest && size !== record.received) throw Error(changed)
    const digest = createHash('sha256')
    const data = Buffer.allocUnsafe(keep ? size : Math.min(size, MiB))
    let pos = 0
    while (pos < size) {
      const base = keep ? pos : 0
      const length = Math.min(MiB, size - pos)
      let used = 0
      while (used < length) {
        const { bytesRead } = await handle.read(data, base + used, length - used, pos + used)
        if (!bytesRead) throw Error(changed)
        used += bytesRead
      }
      const chunk = data.subarray(base, base + length)
      if (!pos && !(await matches(chunk, size, extname(record.name), handle)))
        throw Error('Unrecognized media header.')
      digest.update(chunk)
      pos += length
    }
    const hash = digest.digest('hex')
    if (record.digest && hash !== record.digest) throw Error(changed)
    if ((await handle.stat()).size !== size) throw Error(changed)
    return { hash, size, data: keep ? data : undefined }
  } finally {
    await handle.close()
  }
}

async function publish(folder, temporary, name) {
  const ext = extname(name),
    base = basename(name, ext)
  for (let i = 1; i <= 1000; i++) {
    const path = join(folder, i === 1 ? name : base + ' (' + i + ')' + ext)
    if (dirname(path) !== folder) throw Error('Invalid name.')
    try {
      await copyFile(temporary, path, constants.COPYFILE_EXCL)
      return path
    } catch (err) {
      if (err.code !== 'EEXIST') throw err
    }
  }
  throw Error('Too many files with this name.')
}

export function createDownloads({ session, owner, root, notify, documents, parse, audioExt }) {
  const folder = resolve(root)
  const records = new Map()
  let expected
  function expectSample({ url, title, author, soundId }) {
    expected = { url, meta: { title, author, soundId }, until: performance.now() + 20000 }
  }
  const entries = (tab) => [...records.values()].filter((r) => r.tab === tab)
  const list = (tab) =>
    entries(tab)
      .reverse()
      .map(({ id, name, kind, status, received, total, error, sample }) => ({
        ...(sample ? { sample } : {}),
        id,
        name,
        kind,
        status,
        received,
        total,
        ...(error ? { error } : {}),
      }))
  function find(tab, id) {
    const record = records.get(id)
    if (!record || record.tab !== tab) throw Error('Choose a download in this project.')
    return record
  }
  function active(r) {
    return records.get(r.id) === r && r.status === 'downloading'
  }
  function finish(r, status, error) {
    if (!active(r)) return
    r.status = status
    r.item = null
    r.error = error
    notify(r.tab)
  }
  function stop(r, error) {
    if (!active(r)) return
    const item = r.item
    finish(r, error ? 'failed' : 'cancelled', error)
    try {
      item?.cancel()
    } catch {
      /* A terminal download may have already released its item. */
    }
  }
  function onDownload(event, item, contents) {
    let tab, desc, total
    const block = (message) => {
      event.preventDefault()
      if (tab && message) notify(tab, message)
    }
    try {
      tab = owner(contents)
      if (!tab) return block()
      desc = description(item, audioExt)
      total = Math.max(0, item.getTotalBytes())
    } catch {
      return block(unsupported)
    }
    if (!desc) return block(unsupported)
    if (!Number.isSafeInteger(total) || total > limits[desc.kind]) return block(oversize(desc.kind))
    if ([...records.values()].filter(active).length >= 4) return block('Wait for a download to finish.')
    const history = entries(tab)
    if (history.length >= 128 || history.reduce((n, r) => n + r.received, 0) >= 1024 * MiB)
      return block('This project has reached its browser download limit.')
    if (
      expected &&
      performance.now() < expected.until &&
      item.getURL() === expected.url &&
      desc.name.endsWith('.mp3')
    ) {
      desc.sample = expected.meta
      expected = null
    }
    const r = { ...desc, tab, item, id: randomUUID(), status: 'downloading', received: 0, total }
    // An unpredictable, non-media name is used until the content has been checked.
    const temporary = join(folder, '.cure8-' + r.id + '.part')
    try {
      mkdirSync(folder, { recursive: true })
      if (!lstatSync(folder).isDirectory() || relative(folder, realpathSync.native(folder)))
        throw Error('Invalid location.')
      item.setSavePath(temporary)
    } catch {
      return block('Cannot save to the browser downloads folder.')
    }
    records.set(r.id, r)
    let last = 0
    item.on('updated', () => {
      if (!active(r)) return
      r.received = Math.max(0, item.getReceivedBytes())
      r.total = Math.max(0, item.getTotalBytes())
      if (Math.max(r.total, r.received) > limits[r.kind]) return stop(r, oversize(r.kind))
      if (Date.now() - last >= 120) {
        last = Date.now()
        notify(tab)
      }
    })
    item.once('done', async (_, state) => {
      r.item = null
      try {
        if (!active(r)) return
        if (state === 'cancelled') return finish(r, 'cancelled')
        if (state !== 'completed') return finish(r, 'failed', 'Download interrupted.')
        if (relative(temporary, item.getSavePath())) throw Error(changed)
        const { size, hash } = await verify(temporary, r)
        if (!active(r)) return
        r.file = await publish(folder, temporary, r.name)
        r.name = basename(r.file)
        r.digest = hash
        r.received = r.total = size
        finish(r, 'ready')
      } catch {
        finish(
          r,
          'failed',
          r.kind === 'audio' ? 'Could not save a valid audio file.' : 'Could not save a valid MIDI file.',
        )
      } finally {
        if (
          await realpath(folder).then(
            (p) => !relative(p, folder),
            () => false,
          )
        )
          await unlink(temporary).catch(() => {})
      }
    })
    notify(tab)
  }

  async function checked(tab, id, keep) {
    const r = find(tab, id)
    if (r.status !== 'ready') throw Error('Wait for a completed download.')
    const result = await verify(r.file, r, keep).catch(() => {
      r.status = 'failed'
      r.error = changed
      if (records.has(id)) notify(tab)
      throw Error(changed)
    })
    if (find(tab, id).status !== 'ready') throw Error(changed)
    return { r, bytes: result.data }
  }
  async function importFile(tab, id) {
    const { r, bytes } = await checked(tab, id, true)
    if (r.kind === 'audio')
      return {
        audio: { id: documents.stash(tab, bytes), name: r.sample?.title || r.name, bytes, sample: r.sample },
      }
    // Feed the worker a private, verified copy. Its extension-based dispatch must
    // never follow a replacement of a public MIDI download into a project reader.
    const scratch = await mkdtemp(join(folder, '.midi-'))
    const path = join(scratch, r.name)
    try {
      await writeFile(path, bytes, { flag: 'wx' })
      const midi = await parse(path)
      find(tab, id)
      return { midi }
    } catch {
      throw Error('Could not import this MIDI file.')
    } finally {
      await unlink(path).catch(() => {})
      await rmdir(scratch).catch(() => {})
    }
  }
  async function reveal(tab, id) {
    const { r } = await checked(tab, id, false)
    const { shell } = await import('electron')
    shell.showItemInFolder(r.file)
  }
  function closeTab(tab) {
    for (const r of entries(tab)) {
      const item = r.item
      records.delete(r.id)
      try {
        item?.cancel()
      } catch {
        /* Already closed by the session. */
      }
    }
  }
  function dispose() {
    session.off('will-download', onDownload)
    for (const tab of new Set([...records.values()].map((r) => r.tab))) closeTab(tab)
  }
  session.on('will-download', onDownload)
  async function preview(tab, id) {
    const r = find(tab, id)
    if (!r.sample || r.kind !== 'audio' || r.received > 12 * MiB)
      throw Error('Analysis is available on short CC0 previews.')
    return (await checked(tab, id, true)).bytes
  }
  return {
    list,
    importFile,
    reveal,
    expectSample,
    preview,
    cancel: (tab, id) => stop(find(tab, id)),
    closeTab,
    dispose,
  }
}
