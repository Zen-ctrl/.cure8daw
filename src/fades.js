// Fade lengths are beats on the project timeline. A link joins exactly two
// opposing edges on one lane. Independent manual edges may overlap each other.
const EPS = 1e-8
const IN = { fade: 'fadeIn', curve: 'curveIn', link: 'linkIn' }
const OUT = { fade: 'fadeOut', curve: 'curveOut', link: 'linkOut' }
const end = (c) => c.start + c.duration
const shape = (value) => (value === 'linear' ? 'linear' : 'power')

function remove(c, edge) {
  delete c[edge.fade]
  delete c[edge.curve]
  delete c[edge.link]
}

function write(c, edge, beats, curve, id) {
  const length = Math.min(c.duration, beats)
  if (!Number.isFinite(length) || length <= 0) {
    remove(c, edge)
    return 0
  }
  c[edge.fade] = length
  c[edge.curve] = shape(curve)
  if (id) c[edge.link] = id
  else delete c[edge.link]
  return length
}

export function readFades(c, raw) {
  for (const edge of [IN, OUT]) {
    const beats = raw[edge.fade],
      id = raw[edge.link]
    if (!Number.isFinite(beats) || beats <= 0) continue
    if (id != null && (typeof id !== 'string' || !/^[a-zA-Z0-9_.:-]{1,64}$/.test(id))) continue
    write(c, edge, beats, raw[edge.curve], id)
  }
  return c
}

// The duplicate keeps the sound of its current edges, independent of the
// original pair. Copying an entire track can safely retain its own links.
export function unlinkFades(c) {
  delete c.linkIn
  delete c.linkOut
  return c
}

export function scaleRecording(c, bpm, sourceBpm) {
  if (sourceBpm === bpm) return
  c.duration = (c.duration * bpm) / sourceBpm
  if (c.fadeIn) c.fadeIn = (c.fadeIn * bpm) / sourceBpm
  if (c.fadeOut) c.fadeOut = (c.fadeOut * bpm) / sourceBpm
}

export function splitFades(left, right) {
  // A cut creates no new fades on the two inside edges.
  if (left.fadeOut) remove(left, OUT)
  if (right.fadeIn) remove(right, IN)
  if (left.fadeIn > left.duration) left.fadeIn = left.duration
  if (right.fadeOut > right.duration) right.fadeOut = right.duration
}

// Only a strict partial overlap can have an outgoing and an incoming clip.
// Exclude touches from floating point noise, coincident edges and containment.
function crosses(a, b) {
  return a.start < b.start - EPS && end(a) > b.start + EPS && end(a) < end(b) - EPS
}

// Linear time with constant extra space for live drag previews. The candidate
// can be on another lane. A third clip only blocks the edge it actually covers.
export function overlapPairs(track, clip) {
  let before,
    after,
    firstStart = Infinity,
    lastEnd = -Infinity
  const until = end(clip)
  for (const c of track.clips) {
    if (c === clip || c.start >= until - EPS || end(c) <= clip.start + EPS) continue
    if (c.start < clip.start - EPS) {
      if (before) firstStart = -Infinity
      before = c
    } else firstStart = Math.min(firstStart, c.start)
    if (end(c) > until + EPS) {
      if (after) lastEnd = Infinity
      after = c
    } else lastEnd = Math.max(lastEnd, end(c))
  }
  const pairs = []
  if (before && crosses(before, clip) && end(before) <= firstStart + EPS)
    pairs.push({ left: before, right: clip, duration: end(before) - clip.start })
  if (after && crosses(clip, after) && lastEnd <= after.start + EPS)
    pairs.push({ left: clip, right: after, duration: until - after.start })
  return pairs
}

// Reconcile existing links only. Moving two unrelated clips on top of each
// other must not silently alter their envelopes, nor should a save create one.
export function syncFades(track, transition) {
  const clips = track.clips
  let linked = false,
    ordered = true,
    prev = -Infinity
  for (const c of clips) {
    if (c.fadeIn > c.duration) c.fadeIn = c.duration
    if (c.fadeOut > c.duration) c.fadeOut = c.duration
    if (c.linkIn || c.linkOut) linked = true
    if (c.start < prev) ordered = false
    prev = c.start
  }
  if (!linked && !transition) return
  // Sweep once in time order, retaining the two latest previous ends. For
  // an isolated transition only the longest clip reaches the new start, and
  // the next start cannot fall inside the transition. Keep source order intact.
  const sorted = ordered ? clips : clips.slice().sort((a, b) => a.start - b.start)
  const pairs = new Map()
  let left,
    runnerUp = -Infinity
  for (let i = 0; i < sorted.length; i++) {
    const right = sorted[i]
    if (
      left &&
      crosses(left, right) &&
      runnerUp <= right.start + EPS &&
      (sorted[i + 1]?.start ?? Infinity) >= end(left) - EPS
    ) {
      const id = right.linkIn
      if (id && left.linkOut === id) {
        // Multiple matches for a single identifier are ambiguous.
        pairs.set(id, pairs.has(id) ? null : { left, right })
      } else if (transition && !left.fadeOut && !right.fadeIn &&
        transition.moving.has(left) !== transition.moving.has(right)) {
        // Link only newly joined edges. Reuse this sweep for the whole group.
        const token = crypto.randomUUID()
        const beats = end(left) - right.start
        write(left, OUT, beats, transition.curve, token)
        write(right, IN, beats, transition.curve, token)
        pairs.set(token, { left, right })
      }
    }
    if (!left || end(right) > end(left)) {
      if (left) runnerUp = end(left)
      left = right
    } else runnerUp = Math.max(runnerUp, end(right))
  }
  for (const c of clips) {
    if (c.linkIn && pairs.get(c.linkIn)?.right !== c) remove(c, IN)
    if (c.linkOut && pairs.get(c.linkOut)?.left !== c) remove(c, OUT)
  }
  for (const [id, pair] of pairs) {
    if (!pair) continue
    const { left, right } = pair,
      beats = end(left) - right.start
    write(left, OUT, beats, left.curveOut, id)
    write(right, IN, beats, left.curveOut, id)
  }
}

function editable(track, clip) {
  if (track.frozen) throw Error('Unfreeze the track before editing fades.')
  if (!clip || !track.clips.includes(clip)) throw Error('Select a clip on this track first.')
}

export function crossfade(track, clip, curve = 'power', include = () => true) {
  editable(track, clip)
  syncFades(track)
  const pairs = overlapPairs(track, clip).filter(include)
  for (const { left, right, duration } of pairs) {
    const id = left.linkOut || crypto.randomUUID()
    write(left, OUT, duration, curve, id)
    write(right, IN, duration, curve, id)
  }
  return pairs.length
}

export function clearFades(track, clip) {
  editable(track, clip)
  for (const c of track.clips) {
    if (clip.linkIn && c.linkOut === clip.linkIn) remove(c, OUT)
    if (clip.linkOut && c.linkIn === clip.linkOut) remove(c, IN)
  }
  remove(clip, IN)
  remove(clip, OUT)
}

export function setFade(track, clip, side, duration, curve) {
  editable(track, clip)
  if (side !== 'in' && side !== 'out') throw Error('Choose fade in or fade out.')
  if (!Number.isFinite(duration)) throw Error('Enter a fade length in beats.')
  const edge = side === 'in' ? IN : OUT,
    other = side === 'in' ? OUT : IN
  const id = clip[edge.link]
  // Changing either side by hand leaves the partner sounding as it did.
  if (id) for (const c of track.clips) if (c[other.link] === id) delete c[other.link]
  return write(clip, edge, duration, curve ?? clip[edge.curve])
}
