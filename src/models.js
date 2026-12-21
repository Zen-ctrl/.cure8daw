import { lstatSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, statfs, rename, unlink, open } from 'node:fs/promises'
import { join } from 'node:path'
import assets from './ai-assets.json' with { type: 'json' }

const largeSet = assets.models.large.files
const smallSet = assets.models.small.files
export const optional = largeSet[0].name
export function installed(dir, largeModel = false) {
  const files = largeModel ? largeSet : smallSet
  return files.every(({ name, bytes }) => {
    const entry = lstatSync(join(dir, name), { throwIfNoEntry: false })
    return entry?.isFile() && entry.size === bytes
  })
}
export async function remove(dir, largeModel) {
  for (const { name } of largeModel ? largeSet : smallSet)
    await unlink(join(dir, name)).catch((e) => {
      if (e.code !== 'ENOENT') throw e
    })
}
async function download(url, bytes, signal) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const target = new URL(url)
    if (
      target.protocol !== 'https:' ||
      target.username ||
      target.password ||
      target.port ||
      !/(^|\.)(hf\.co|huggingface\.co)$/.test(target.hostname)
    )
      throw Error('Unexpected model download destination.')
    const resp = await fetch(url, { signal, redirect: 'manual' })
    const next = resp.headers.get('location')
    if (resp.status >= 300 && resp.status < 400 && next) {
      await resp.body?.cancel()
      url = new URL(next, url).href
      continue
    }
    const length = resp.headers.get('content-length')
    if (!resp.ok || !resp.body || (length !== null && Number(length) !== bytes)) {
      await resp.body?.cancel()
      throw Error('Hugging Face download failed or changed size (' + resp.status + ').')
    }
    return resp.body
  }
  throw Error('Too many model download redirects.')
}
export async function install(dir, largeModel, signal, progress = () => {}, diskStats = statfs) {
  signal?.throwIfAborted()
  await mkdir(dir, { recursive: true })
  const set = largeModel ? largeSet : smallSet
  const total = set.reduce((n, x) => n + x.bytes, 0),
    fs = await diskStats(dir)
  if (fs.bavail * fs.bsize < total + 4e9)
    throw Error('Free at least ' + Math.ceil(total / 1e9 + 4) + ' GB on this drive first.')
  const stage = await mkdtemp(join(dir, '.qwen-stage-'))
  const added = [],
    backups = []
  let keepBackup = false
  let done = 0,
    last = 0
  try {
    for (const { url, name, bytes, sha256 } of set) {
      const body = await download(url + '?download=true', bytes, signal)
      const hash = createHash('sha256'),
        fd = await open(join(stage, name), 'wx')
      let len = 0
      try {
        for await (const chunk of body) {
          signal?.throwIfAborted()
          len += chunk.length
          done += chunk.length
          if (len > bytes) throw Error('Unexpected model size.')
          await fd.writeFile(chunk)
          hash.update(chunk)
          if (Date.now() - last > 300) {
            progress(Math.round((done / total) * 100))
            last = Date.now()
          }
        }
        if (len !== bytes || hash.digest('hex') !== sha256) throw Error('Model integrity check failed.')
      } finally {
        await fd.close()
      }
    }
    // Make the set visible only after every shard has passed its digest check.
    for (const { name } of set) {
      signal?.throwIfAborted()
      const dest = join(dir, name)
      const previous = lstatSync(dest, { throwIfNoEntry: false })
      if (previous) {
        if (!previous.isFile() || previous.nlink !== 1) throw Error('Unexpected model destination.')
        const backup = join(stage, name + '.original')
        await rename(dest, backup)
        backups.push([backup, dest])
      }
      await rename(join(stage, name), dest)
      added.push(dest)
    }
  } catch (err) {
    try {
      for (const file of added) await unlink(file)
      for (const [backup, dest] of backups) await rename(backup, dest)
    } catch (rollback) {
      keepBackup = true
      throw new AggregateError([err, rollback], 'Model repair interrupted. Recovery files remain in ' + stage)
    }
    throw err
  } finally {
    if (!keepBackup) await rm(stage, { recursive: true, force: true })
  }
  return join(dir, set[0].name)
}
