// Measure the same project the user will save. Only the new WAV sizes are
// needed for the layout. No new entry is visible to the audio or file cache
// until the renderer has accepted the edit.
const maxPrint = 44 + 180 * 44100 * 6
const maxSession = 512 * 1024 * 1024

export function printStore({ owner, media, encode, measure }) {
  // One focused editor, one outstanding group. Keep a short-lived receipt
  // separate from the document even if the renderer closes during preflight.
  let pending
  return async function instrumentPrint(op, token, project, bytes) {
    if (op === 'commit' || op === 'cancel') {
      if (!pending || token !== pending.key) throw Error('This print is no longer pending.')
      const { tab, payload, timer } = pending
      clearTimeout(timer)
      pending = undefined
      if (op === 'commit') {
        for (const [key, data] of payload) {
          tab.ids.add(key)
          media.set(key, data)
        }
      }
      return
    }
    if (op !== 'stage' || pending) throw Error('Finish the current instrument print first.')
    const tab = owner(token)
    const waves = Array.isArray(bytes) ? bytes : [bytes]
    if (!waves.length || waves.length > 3) throw Error('Invalid instrument recording count.')
    const files = new Map()
    for (const [i, wave] of waves.entries()) {
      if (!(wave instanceof Uint8Array) || wave.length < 48 || wave.length > maxPrint)
        throw Error('Invalid instrument render size.')
      const track = project.tracks.at(i - waves.length)
      const clip = track?.clips[0]
      if (track?.instrument !== 'audio' || !clip || clip.audioId)
        throw Error('Expected a new instrument recording.')
      clip.audioId = crypto.randomUUID()
      files.set(clip.audioId, wave)
    }
    const keys = [...files.keys()]
    const key = keys[0]
    const bank = new Map()
    let total = 0
    for (const lane of project.tracks) {
      for (const item of lane.clips) {
        const id = item.audioId
        if (!id || bank.has(id)) continue
        const asset = files.get(id) ?? media.get(id)
        if (!asset) continue // The project codec validates offline references.
        const size = asset.size ?? asset.length
        total += size
        if (total > maxSession)
          throw Error('This print would exceed the 512 MB project limit. Try a shorter part or 16-bit PCM.')
        bank.set(id, { length: size, size })
      }
    }
    // Allow a little space for changes in compression between platforms.
    if ((await measure(project, bank)) > maxSession - 4096)
      throw Error('Not enough project space. Try a shorter part or 16-bit PCM.')
    if (pending || owner(token) !== tab) throw Error('Project changed. Try the print again.')
    const payload = Array.from(files, ([id, wave]) => [id, encode(wave)])
    const timer = setTimeout(() => {
      if (pending?.key === key) pending = undefined
    }, 60000)
    timer.unref?.()
    pending = { key, tab, payload, timer }
    return Array.isArray(bytes) ? keys : key
  }
}

// Recheck the tab, revision and dialog after the async boundary. Apply the
// visible change synchronously, then acknowledge or abandon the staged WAV.
export async function commitPrint({
  api,
  tab,
  project,
  additions,
  lane,
  bytes,
  buffer,
  media,
  active,
  check,
  apply,
}) {
  const tracks = project.tracks.map((t) => (t === lane ? { ...t, mute: true, solo: false } : t))
  const buffers = Array.isArray(bytes) ? buffer : [buffer]
  if (
    !Array.isArray(buffers) ||
    buffers.length !== (Array.isArray(bytes) ? bytes.length : 1) ||
    buffers.length > additions.length
  )
    throw Error('Incomplete instrument recordings.')
  // Browser Studio runs the store in process. Give it private clip objects.
  const next = { ...project, tracks: [...tracks, ...structuredClone(additions)] }
  const receipt = await api.instrumentPrint('stage', tab, next, bytes)
  const keys = Array.isArray(receipt) ? receipt : [receipt]
  let accepted = false
  try {
    check()
    if (!active()) return false
    for (const [i, key] of keys.entries()) {
      additions.at(i - keys.length).clips[0].audioId = key
      media.set(key, buffers[i])
    }
    apply()
    accepted = true
  } finally {
    if (!accepted)
      for (const [i, key] of keys.entries()) {
        media.delete(key)
        delete additions.at(i - keys.length).clips[0].audioId
      }
    await api.instrumentPrint(accepted ? 'commit' : 'cancel', keys[0])
  }
  return true
}
