import { assemble, externalExtensions, MB } from './files-codec.js'
import { recoveryStore } from './files-recovery.js'
import { printStore } from '../src/instrument-print.js'

const audioFormats = ['wav', 'mp3', 'aif', 'aiff', 'aifc', 'caf', 'flac', 'ogg', 'm4a', 'aac', 'opus', 'webm']
const audioAccept = audioFormats.map((ext) => '.' + ext).join(',')
const projectAccept = ['cure8', ...externalExtensions, ...audioFormats].map((ext) => '.' + ext).join(',')
const extension = (file) => file.name.split('.').pop().toLowerCase()

export function pickFile(accept) {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.hidden = true
    document.body.append(input)
    const finish = (file) => {
      input.remove()
      resolve(file)
    }
    input.onchange = () => finish(input.files[0] || null)
    input.oncancel = () => finish(null)
    try {
      if (input.showPicker) input.showPicker()
      else input.click()
    } catch (error) {
      input.remove()
      reject(error)
    }
  })
}

export function fileName(name, format) {
  if (!/^[a-z0-9]{1,16}$/i.test(format)) throw Error('Invalid export format.')
  const suffix = '.' + format
  const clean = String(name || '')
    .slice(0, 240)
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  let stem =
    (clean.toLowerCase().endsWith(suffix.toLowerCase()) ? clean.slice(0, -suffix.length) : clean).replace(
      /^[ .]+|[ .]+$/g,
      '',
    ) || 'CURE8'
  if (/^(con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(stem)) stem = 'CURE8 ' + stem
  // Leave room for the extension and a browser-added duplicate number even
  // when the filename is all multibyte characters.
  const utf8 = new TextEncoder()
  if (utf8.encode(stem).length > 216) {
    const bytes = new Uint8Array(216)
    stem = stem.slice(0, utf8.encodeInto(stem, bytes).read).trimEnd()
  }
  return stem + suffix
}

// Use the browser's download manager. No extension-wide downloads permission,
// filesystem navigation or writes to a path from the project are necessary.
export function download(name, format, body, mime = 'application/octet-stream') {
  const anchor = document.createElement('a')
  anchor.download = fileName(name, format)
  const url = URL.createObjectURL(new Blob([body], { type: mime }))
  anchor.href = url
  document.body.append(anchor)
  try {
    anchor.click()
    return anchor.download
  } finally {
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  }
}

export function run(job) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./files-worker.js', import.meta.url), { type: 'module' })
    const timeout = setTimeout(() => finish('File processing timed out. Try a smaller project.'), 90000)
    function finish(error, result) {
      clearTimeout(timeout)
      worker.terminate()
      if (error) reject(Error(error))
      else resolve(result)
    }
    worker.onmessage = (e) => finish(e.data.error, e.data.result)
    worker.onerror = worker.onmessageerror = () => finish('Could not process this project.')
    try {
      worker.postMessage(job)
    } catch (error) {
      finish(error.message)
    }
  })
}

async function audioFile(file) {
  if (!audioFormats.includes(extension(file))) throw Error('Choose an audio file.')
  if (!file.size || file.size > 128 * MB) throw Error('Choose a nonempty audio file up to 128 MB.')
  return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }
}

function confirmClose(downloaded) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog')
    const text = document.createElement('h2')
    text.textContent = downloaded ? 'Did the project download?' : 'Save changes before closing this tab?'
    dlg.append(text)
    if (downloaded) {
      const message = document.createElement('p')
      message.textContent =
        'Check your downloads for ' + downloaded + '. If you cancelled, keep this tab open and save again.'
      dlg.append(message)
    }
    const actions = downloaded
      ? [
          ['cancel', 'Keep open'],
          ['confirm', 'Downloaded, close tab'],
        ]
      : [
          ['cancel', 'Cancel'],
          ['discard', 'Discard'],
          ['save', 'Download .cure8'],
        ]
    for (const [value, label] of actions) {
      const button = document.createElement('button')
      button.textContent = label
      button.onclick = () => dlg.close(value)
      dlg.append(button)
    }
    dlg.onclose = () => {
      dlg.remove()
      resolve(dlg.returnValue)
    }
    document.body.append(dlg)
    dlg.showModal()
  })
}

export function browserIO() {
  const bank = new Map()
  const fileBacked = new WeakSet()
  const tabs = new Map()
  const recovery = recoveryStore()
  let clipboard = new Set()
  let guarded = false
  let pending = Promise.resolve()
  const create = (id = crypto.randomUUID(), dirty = false) => {
    tabs.set(id, { key: crypto.randomUUID(), ids: new Set(), dirty, revision: 0, protectedRevision: -1 })
    return id
  }
  create('home')
  function tab(id) {
    const row = tabs.get(id)
    if (!row) throw Error('That project is no longer open.')
    return row
  }
  function stash(id, blob) {
    const key = crypto.randomUUID()
    tab(id).ids.add(key)
    bank.set(key, blob)
    return key
  }
  function sweep() {
    const held = new Set(clipboard)
    const removed = []
    for (const doc of tabs.values()) for (const key of doc.ids) held.add(key)
    for (const key of bank.keys()) {
      if (held.has(key)) continue
      bank.delete(key)
      removed.push(key)
    }
    return removed
  }
  async function addAudio(file, id) {
    const { name, bytes } = await audioFile(file)
    return { audio: { name, bytes, id: stash(id, new Blob([bytes])) } }
  }
  async function open(file, id, recovering = false) {
    if (!file) return
    const suffix = recovering ? 'cure8' : extension(file)
    if (audioFormats.includes(suffix)) return addAudio(file, id)
    if (suffix !== 'cure8' && !externalExtensions.includes(suffix))
      throw Error('Choose .cure8, MIDI, ALS, FLP, LMMS or audio. Open packages in CURE8 desktop.')
    const { project, media, imported } = await run({ op: 'open', file, suffix })
    const dirty = recovering || !!imported
    const doc = create(undefined, dirty)
    // Each file gets independent media IDs, even if it was copied on disk.
    const remap = new Map()
    for (const track of project.tracks)
      for (const clip of track.clips) {
        const key = clip.audioId
        if (!key) continue
        if (!remap.has(key)) {
          const part = media.get(key)
          if (part) fileBacked.add(part)
          remap.set(key, part ? stash(doc, part) : crypto.randomUUID())
        }
        clip.audioId = remap.get(key)
      }
    return { id: doc, project, imported, dirty }
  }
  function snapshot(project) {
    const used = new Map()
    for (const t of project.tracks)
      for (const c of t.clips) if (bank.has(c.audioId)) used.set(c.audioId, bank.get(c.audioId))
    return used
  }
  function queue(task) {
    const promise = pending.then(task)
    pending = promise.catch(() => {})
    return promise
  }
  async function persist(doc, revision, packed, media) {
    const active = new Set([...tabs.values()].map((t) => t.key))
    await recovery.save(doc.key, packed, media, active)
    doc.protectedRevision = revision
  }
  globalThis.addEventListener('beforeunload', (event) => {
    if (
      !guarded &&
      ![...tabs.values()].some(
        (doc) => doc.dirty || (doc.downloaded && doc.protectedRevision !== doc.revision),
      )
    )
      return
    event.preventDefault()
    event.returnValue = true
  })
  return {
    async guard(value) {
      guarded = !!value
    },
    async changed(value, id) {
      const doc = tab(id)
      doc.dirty = !!value
      doc.downloaded = null
      if (value) doc.revision++
    },
    async project(type, id) {
      if (type === 'new' || type === 'demo') return { id: create() }
      if (type === 'folder') throw Error('Open project folders in CURE8 desktop.')
      return open(await pickFile(projectAccept), id)
    },
    drop: (file, id) => open(file, id),
    async audio(id) {
      const file = await pickFile(audioAccept)
      return file ? addAudio(file, id) : null
    },
    async voiceFile() {
      const file = await pickFile(audioAccept)
      return file ? audioFile(file) : null
    },
    async stash(bytes, id) {
      if (!bytes?.byteLength || bytes.byteLength > 256 * MB) throw Error('Invalid recording size.')
      return stash(id, new Blob([bytes]))
    },
    instrumentPrint: printStore({
      owner: tab,
      media: bank,
      encode: (bytes) => new Blob([bytes]),
      measure: async (project, bank) => (await run({ op: 'pack', project, bank })).bytes,
    }),
    async load(key) {
      const blob = bank.get(key)
      if (!blob) return
      const bytes = new Uint8Array(await blob.arrayBuffer())
      // Detach both user files and IndexedDB-backed slices after first read.
      // Clearing old recovery copies must not invalidate a reopened session.
      if (fileBacked.has(blob) && bank.get(key) === blob) bank.set(key, new Blob([bytes]))
      return bytes
    },
    async share(id, keys) {
      const known = keys.filter((key) => bank.has(key))
      if (id === 'clipboard') {
        clipboard = new Set(known)
        return sweep()
      }
      const doc = tab(id)
      for (const key of known) doc.ids.add(key)
      return []
    },
    async closeDoc(id) {
      const doc = tab(id)
      if (doc.dirty) {
        const action = await confirmClose()
        if (action === 'save') return 'save'
        if (action !== 'discard') return null
      } else if (doc.downloaded) {
        // A download hand-off does not report whether Save As was cancelled.
        if ((await confirmClose(doc.downloaded)) !== 'confirm') return null
      }
      tabs.delete(id)
      return sweep()
    },
    async checkSketch(project, ids, frames) {
      if (
        !Array.isArray(ids) ||
        ![0, 2].includes(ids.length) ||
        !Number.isInteger(frames) ||
        frames < 1 ||
        frames > 14400000
      )
        throw Error('Invalid voice sketch size.')
      const media = snapshot(project)
      const keys = new Set()
      for (const key of ids) {
        if (typeof key !== 'string' || key.length !== 36 || bank.has(key) || keys.has(key))
          throw Error('Invalid sketch reference.')
        keys.add(key)
        media.set(key, { size: 44 + frames * 4 })
      }
      const { bytes } = await run({ op: 'pack', project, bank: media })
      if (bytes > 512 * MB - 4096) throw Error('Not enough project space for these parts.')
    },
    async save(project, as, id) {
      const doc = tab(id)
      const revision = doc.revision
      const media = snapshot(project)
      const packed = await run({ op: 'pack', project, bank: media })
      const name = download(project.name, 'cure8', assemble(packed, media))
      if (revision === doc.revision) {
        doc.dirty = false
        doc.downloaded = name
        // Save can beat the renderer's debounce. Reuse the compressed header
        // as a safety copy if the browser download was blocked or cancelled.
        // Queue failures keep the unload warning active for this revision.
        queue(() => persist(doc, revision, packed, media))
      }
      return name
    },
    async render(name, bytes) {
      return download(name, 'wav', bytes, 'audio/wav')
    },
    async midi(project) {
      return download(project.name, 'mid', await run({ op: 'midi', project }), 'audio/midi')
    },
    async visualExport(name, format, bytes) {
      const magic = format === 'png' ? [137, 80, 78, 71, 13, 10, 26, 10] : [26, 69, 223, 163]
      if (
        !['png', 'webm'].includes(format) ||
        !(bytes instanceof Uint8Array) ||
        bytes.length < 16 ||
        bytes.length > 96 * MB ||
        magic.some((v, i) => bytes[i] !== v)
      )
        throw Error('Invalid visual export.')
      return download(name, format, bytes, format === 'png' ? 'image/png' : 'video/webm')
    },
    async autosave(project, id) {
      const doc = tab(id)
      const revision = doc.revision
      const media = snapshot(project)
      const frozen = structuredClone(project)
      return queue(async () => {
        const packed = await run({ op: 'pack', project: frozen, bank: media })
        return persist(doc, revision, packed, media)
      })
    },
    async recentRecovery() {
      await pending
      return recovery.list()
    },
    async recover(key) {
      await pending
      key ||= (await recovery.list())[0]?.key
      if (!key) return
      const copy = await recovery.read(key)
      if (!copy) throw Error('That recovery copy is no longer available.')
      return open(assemble(copy.row, copy.bank), null, true)
    },
    clearRecovery: () =>
      queue(async () => {
        await recovery.clear()
        for (const doc of tabs.values()) doc.protectedRevision = -1
      }),
  }
}
