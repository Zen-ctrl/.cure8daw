import { clamp, trackUnits, thawTrack } from './music.js'
import { detachSidechain } from './dynamics.js'
import { scaleRecording, syncFades, unlinkFades } from './fades.js'

// A clipboard entry is independent of the source project, including mutable FX.
// Audio IDs remain opaque and are retained by the main-process document store.
export function capture(p, ti, ci, whole = false) {
  const t = p.tracks[ti],
    c = t?.clips[ci]
  if (!t || (!whole && !c)) throw Error('Choose a clip or track to copy.')
  // A freeze only represents its original tempo and placement. Copy the MIDI
  // source so cross-project edits can follow the destination's beat grid.
  if (t.frozen) whole = true
  const source = structuredClone(t.frozen ? thawTrack(t) : { ...t, clips: whole ? t.clips : [c] })
  if (!whole) unlinkFades(source.clips[0])
  const keys = [...new Set(source.clips.map((c) => c.audioId).filter(Boolean))]
  return { source, keys, whole, bpm: p.bpm }
}
export function destination(p, item, ti, beat) {
  const t = structuredClone(item.source)
  // A detached paste cannot safely reference a different project's channel.
  if (t.fx.sidechain) detachSidechain(t.fx)
  const base = item.whole ? t.clips.reduce((m, c) => Math.min(m, c.start), Infinity) : t.clips[0].start
  const start = Number.isFinite(beat) ? clamp(beat, 0, 1e7) : base
  for (const c of t.clips) {
    c.start = start + (c.start - base)
    // Retain musical grid positions for MIDI and source seconds for recordings.
    if (c.audioId || c.offline) scaleRecording(c, p.bpm, item.bpm)
    if (c.start > 1e7 || c.duration > 1e6 || c.duration < 0.01)
      throw Error('The copied clip would exceed this project’s timing limits.')
  }
  if (item.whole) syncFades(t)
  const to = p.tracks[ti],
    part = t.clips[0]
  const compatible =
    to &&
    !to.frozen &&
    part &&
    !item.whole &&
    (to.instrument === 'audio') === !!(part.audioId || part.offline)
  const occupied =
    compatible &&
    to.clips.some(
      (c) => part.start < c.start + c.duration - 1e-9 && c.start < part.start + part.duration - 1e-9,
    )
  const fresh = !compatible || occupied
  if (fresh && p.tracks.length >= 1024) throw Error('This project already has 1,024 tracks.')
  let units = 0
  for (const tr of [...p.tracks, t]) units += trackUnits(tr)
  if (units > 1500000) throw Error('This paste would exceed the project size limit.')
  return {
    fresh,
    apply() {
      if (fresh) {
        p.tracks.push(t)
        return [p.tracks.length - 1, t.clips.length ? 0 : -1]
      }
      to.clips.push(part)
      return [ti, to.clips.length - 1]
    },
  }
}
