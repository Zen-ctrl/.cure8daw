// Track taps are always pre-compressor and pre-fader. This allows a muted
// guide, solo audition, and mutual keying without creating feedback loops.
export const compressorDefaults = Object.freeze({
  compressor: false,
  sidechain: 0,
  threshold: -20,
  ratio: 4,
  compAttack: 10,
  compRelease: 160,
  makeup: 0,
  compMix: 1,
})
export const compressorRanges = Object.freeze({
  threshold: [-60, 0],
  ratio: [1, 20],
  compAttack: [0.1, 200],
  compRelease: [10, 2000],
  makeup: [-12, 24],
  compMix: [0, 1],
})
export const limiterDefaults = Object.freeze({ limiter: false, ceiling: -1, limiterRelease: 95 })
export const limiterRanges = Object.freeze({ ceiling: [-24, 0], limiterRelease: [10, 1500] })

function readNumbers(target, raw, ranges) {
  for (const [key, [lo, hi]] of Object.entries(ranges))
    if (Number.isFinite(raw?.[key])) target[key] = Math.max(lo, Math.min(hi, raw[key]))
}

export function readMasterDynamics(p, source) {
  if (typeof source.limiter === 'boolean') p.limiter = source.limiter
  readNumbers(p, source, limiterRanges)
}

export function readTrackDynamics(fx, source, index, count) {
  if (typeof source?.compressor === 'boolean') fx.compressor = source.compressor
  readNumbers(fx, source, compressorRanges)
  const key = source?.sidechain
  if (key == null) return
  if (Number.isInteger(key) && key >= 0 && key <= count && key !== index + 1) fx.sidechain = key
  else detachSidechain(fx)
}

export function detachSidechain(fx) {
  // Never substitute the track's own signal for a lost external input.
  if (fx.sidechain !== 0) {
    fx.sidechain = 0
    fx.compressor = false
  }
}

// User-facing indices are one-based, 0 means listen to this track.
// Use identity while editing so a reordered channel keeps its old source.
export function remapSidechains(p, before) {
  if (!p.tracks.some((t) => t.fx.sidechain)) return
  const after = new Map(p.tracks.map((t, i) => [t, i + 1]))
  for (const t of p.tracks) {
    if (!t.fx.sidechain) continue
    const next = after.get(before[t.fx.sidechain - 1])
    if (!next || next === after.get(t)) detachSidechain(t.fx)
    else t.fx.sidechain = next
  }
}

export function sidechainSources(p) {
  const keys = new Set()
  const solo = p.tracks.some((t) => t.solo)
  for (const t of p.tracks) {
    if (!t.fx?.compressor || !t.fx.sidechain || t.mute || (solo && !t.solo) || t.volume <= -60) continue
    keys.add(t.fx.sidechain - 1)
  }
  return keys
}

// Scope a detached render copy to the requested channel and its detector.
// The guide's audio never reaches the master, including delay or reverb.
// This marker is transient and never imported from a project file.
export const detectorOnly = Symbol('detectorOnly')
export function mixBars(p) {
  // Ignore guide lanes for duration but include all other muted or soloed tracks.
  const end = p.tracks.reduce((time, track) => track[detectorOnly] ? time :
    track.clips.reduce((last, c) => Math.max(last, c.start + c.duration), time), 0)
  // A sub-nanobeat rounding error at a bar boundary must not add a silent bar.
  return Math.max(4, Math.ceil((end - 1e-9) / 4))
}
export function selectStem(p, i) {
  const target = p.tracks[i]
  const track = { ...target, fx: { ...target.fx }, mute: false, solo: false }
  const key = track.fx.compressor && track.fx.sidechain && p.tracks[track.fx.sidechain - 1]
  p.tracks = [track]
  if (!key || key === target) {
    if (track.fx.sidechain) detachSidechain(track.fx)
    return
  }
  // Leave fades and reversed windows intact, even if the key outlasts the stem.
  const end = 4 * mixBars(p)
  p.tracks.push({
    ...key,
    clips: key.clips.filter((c) => c.start < end),
    [detectorOnly]: true,
    mute: true,
    solo: false,
    fx: { ...key.fx, compressor: false, sidechain: 0 },
  })
  track.fx.sidechain = 2
}
