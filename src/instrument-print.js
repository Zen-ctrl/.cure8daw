// Measure the same project the user will save. Only the new WAV's size is
// needed for the layout. No new entry is visible to the audio or file cache
// until the renderer has accepted the edit.
const maxPrint = 44 + 180 * 44100 * 6
const maxSession = 512 * 1024 * 1024

export function printStore({ owner, media, encode, measure }) {
  // One focused editor, one outstanding print. Keep a short-lived receipt
  // separate from the document even if the renderer closes during preflight.
  let pending
  return async function instrumentPrint(op, token, project, bytes) {
    if (op === 'commit' || op === 'cancel') {
      if (!pending || token !== pending.key) throw Error('This print is no longer pending.')
      const { key, tab, payload, timer } = pending
      clearTimeout(timer)
      pending = undefined
      if (op === 'commit') {
        tab.ids.add(key)
        media.set(key, payload)
      }
      return
    }
    if (op !== 'stage' || pending) throw Error('Finish the current instrument print first.')
    const tab = owner(token)
    if (!(bytes instanceof Uint8Array) || bytes.length < 48 || bytes.length > maxPrint)
      throw Error('Invalid instrument render size.')
    const clip = project.tracks.at(-1)?.clips[0]
    if (!clip || clip.audioId) throw Error('Expected a new instrument recording.')
    const key = crypto.randomUUID()
    clip.audioId = key
    const bank = new Map()
    let total = 0
    for (const lane of project.tracks) {
      for (const item of lane.clips) {
        const id = item.audioId
        if (!id || bank.has(id)) continue
        const asset = media.get(id)
        if (!asset && id !== key) continue // The project codec validates offline references.
        const size = id === key ? bytes.length : (asset.size ?? asset.length)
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
    const payload = encode(bytes)
    const timer = setTimeout(() => {
      if (pending?.key === key) pending = undefined
    }, 60000)
    timer.unref?.()
    pending = { key, tab, payload, timer }
    return key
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
  const out = additions.at(-1)
  const next = { ...project, tracks: [...tracks, ...additions] }
  const key = await api.instrumentPrint('stage', tab, next, bytes)
  let accepted = false
  try {
    check()
    if (!active()) return false
    out.clips[0].audioId = key
    media.set(key, buffer)
    apply()
    accepted = true
  } finally {
    if (!accepted) media.delete(key)
    await api.instrumentPrint(accepted ? 'commit' : 'cancel', key)
  }
  return true
}
