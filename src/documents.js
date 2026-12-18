// Project paths never leave the main process. Every open tab owns its own save
// destination and recovery writer. Rendered audio is retained for undo and copy.
import { randomUUID } from 'node:crypto'
import { join, resolve, sep } from 'node:path'
import { mkdir, readdir, stat, unlink } from 'node:fs/promises'
import { atomic, packParts, recoveryWriter } from './files.js'

const pathKey = (p) => (process.platform === 'linux' ? resolve(p) : resolve(p).toLowerCase())

export class Documents {
  constructor(data) {
    this.data = data
    this.folder = join(data, 'Recovery')
    this.media = new Map()
    this.tabs = new Map()
    this.clipboard = new Set()
    this.files = new Map()
    this.create('home')
  }
  create(id = randomUUID(), path = '', dirty = false) {
    const recovery = join(this.folder, 'session-' + randomUUID() + '.cure8')
    this.tabs.set(id, { path, dirty, ids: new Set(), recovery, writer: recoveryWriter(recovery) })
    return id
  }
  get(id) {
    const doc = this.tabs.get(id)
    if (!doc) throw Error('That project is no longer open.')
    return doc
  }
  owner(file) {
    if (!file) return
    const key = pathKey(file)
    for (const [id, d] of this.tabs) if (d.path && pathKey(d.path) === key) return id
  }
  get dirty() {
    return [...this.tabs.values()].some((tab) => tab.dirty)
  }
  // A second native file could use the same audio IDs for different recordings.
  open(project, bank, file = '') {
    if (file && this.owner(file)) return { existing: this.owner(file) }
    const id = this.create(undefined, file, !file)
    const replacements = new Map()
    for (const t of project.tracks)
      for (const c of t.clips) {
        if (!c.audioId) continue
        const old = c.audioId
        if (!replacements.has(old)) {
          const bytes = bank.get(old)
          replacements.set(old, bytes ? this.stash(id, bytes) : randomUUID())
        }
        c.audioId = replacements.get(old)
      }
    return { id, project, dirty: !file }
  }
  stash(id, bytes) {
    const d = this.get(id),
      key = randomUUID()
    this.media.set(key, bytes)
    d.ids.add(key)
    return key
  }
  share(id, ids) {
    const keys = ids.filter((key) => this.media.has(key))
    if (id === 'clipboard') {
      this.clipboard = new Set(keys)
      return this.sweep()
    }
    const doc = this.get(id)
    for (const key of keys) doc.ids.add(key)
    return []
  }
  sweep() {
    const held = new Set(this.clipboard),
      removed = []
    for (const d of this.tabs.values()) for (const key of d.ids) held.add(key)
    for (const key of this.media.keys())
      if (!held.has(key)) {
        this.media.delete(key)
        removed.push(key)
      }
    return removed
  }
  close(id) {
    this.get(id)
    this.tabs.delete(id)
    return this.sweep()
  }
  async save(id, file, p) {
    const d = this.get(id),
      conflict = this.owner(file)
    if (pathKey(file).startsWith(pathKey(this.folder) + sep))
      throw Error('Choose a location outside the automatic recovery folder.')
    if (conflict && conflict !== id)
      throw Error('This file is open in a different tab. Use Save as to choose another file.')
    await atomic(file, packParts(p, this.media))
    d.path = file
    d.dirty = false
  }
  async autosave(id, p) {
    const d = this.get(id)
    this.ready ??= mkdir(this.folder, { recursive: true })
    await this.ready
    await d.writer.save(p, this.media)
  }
  async recoveries() {
    await Promise.all([...this.tabs.values()].map((d) => d.writer.flush()))
    const names = await readdir(this.folder).catch(() => [])
    const files = [
      join(this.data, 'Recovery.cure8'),
      ...names.filter((s) => /^session-[0-9a-f-]{36}\.cure8$/.test(s)).map((n) => join(this.folder, n)),
    ]
    const list = (
      await Promise.all(
        files.map(async (f) => {
          const st = await stat(f).catch(() => null)
          if (!st?.isFile()) return
          const key = randomUUID()
          return { key, file: f, time: st.mtimeMs, bytes: st.size }
        }),
      )
    )
      .filter(Boolean)
      .sort((a, b) => b.time - a.time)
    this.files.clear()
    return list.map(({ key, file, ...info }) => {
      this.files.set(key, file)
      return { key, ...info }
    })
  }
  // Only the app's own UUID-named recovery copies are rotated. Open projects
  // and the previous version's recovery file always survive housekeeping.
  async rotate() {
    const names = await readdir(this.folder).catch(() => [])
    const open = new Set([...this.tabs.values()].map((d) => d.recovery))
    const files = []
    for (const n of names) {
      const f = join(this.folder, n)
      if (
        !/^session-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.cure8$/.test(n) ||
        open.has(f)
      )
        continue
      const st = await stat(f).catch(() => null)
      if (st?.isFile()) files.push({ f, time: st.mtimeMs })
    }
    for (const { f } of files.sort((a, b) => b.time - a.time).slice(16)) await unlink(f).catch(() => {})
  }
}
