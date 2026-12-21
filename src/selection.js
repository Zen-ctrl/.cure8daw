// Selection belongs to an editor tab, never to the saved project. Object
// identity survives scrolling, redraws, and clip index changes after deletion.
import { clamp, trackUnits } from './music.js'
import { detachSidechain } from './dynamics.js'
import { snapBeat } from './snapping.js'
import { lockedPitch } from './scale-lock.js'
import { scaleRecording, unlinkFades, syncFades } from './fades.js'

const clipAt = (s) => s.p.tracks[s.t]?.clips[s.c]
const primary = (s, kind) => (kind === 'notes' ? clipAt(s)?.notes[s.n] : clipAt(s))
const finish = (x) => x.start + x.duration
export function selection(s, kind = s.pick?.kind) {
  const pick = s.pick
  return pick &&
    pick.kind === kind &&
    pick.owner === (kind === 'notes' ? clipAt(s) : s.p) &&
    pick.items.has(primary(s, kind))
    ? pick
    : null
}

export function entries(s, kind, test = () => true) {
  const out = []
  if (kind === 'notes') {
    const notes = clipAt(s)?.notes ?? []
    for (let j = 0; j < notes.length; j++) if (test(notes[j], s.t, j)) out.push(notes[j])
  } else {
    s.p.tracks.forEach((t, i) => {
      for (let j = 0; j < t.clips.length; j++) if (test(t.clips[j], i, j)) out.push(t.clips[j])
    })
  }
  return out
}
export function pick(s, kind, items, anchor, focus) {
  const set = items instanceof Set ? items : new Set(items)
  const lead = set.has(focus) ? focus : set.values().next().value
  s.pick = null
  s.pickFocus = kind
  s.n = -1
  if (kind === 'clips') {
    s.c = -1
    if (lead) {
      for (let i = 0; i < s.p.tracks.length; i++) {
        const j = s.p.tracks[i].clips.indexOf(lead)
        if (j !== -1) {
          if (s.score) s.score.page = 0
          s.t = i
          s.c = j
          break
        }
      }
    }
  } else if (lead) s.n = clipAt(s)?.notes.indexOf(lead) ?? -1
  if (!lead || primary(s, kind) !== lead) return
  s.pick = {
    kind,
    items: set,
    owner: kind === 'notes' ? clipAt(s) : s.p,
    anchor: set.has(anchor) ? anchor : lead,
  }
}
export function selectAll(s, scope) {
  const kind = scope === 'notes' ? 'notes' : 'clips'
  const items = entries(s, kind, (_, i) => scope !== 'track' || i === s.t)
  pick(s, kind, items, null, primary(s, kind))
  if (scope === 'track') s.pickFocus = 'track'
  return items.length
}
export function extend(s, kind, hit, range, add) {
  const current = selection(s, kind)
  const lead = primary(s, kind)
  const base = current?.items ?? new Set(lead ? [lead] : [])
  const anchor = current?.anchor ?? lead
  const next = new Set(add ? base : [])
  if (range && anchor) {
    const lo = Math.min(anchor.start, hit.start),
      hi = Math.max(anchor.start, hit.start)
    let a = s.t,
      b = s.t
    if (kind === 'clips') {
      a = s.p.tracks.findIndex((t) => t.clips.includes(anchor))
      b = s.p.tracks.findIndex((t) => t.clips.includes(hit))
    }
    for (const item of entries(
      s,
      kind,
      (v, i) => i >= Math.min(a, b) && i <= Math.max(a, b) && v.start >= lo && v.start <= hi,
    ))
      next.add(item)
  } else if (next.has(hit)) next.delete(hit)
  else next.add(hit)
  pick(s, kind, next, range ? anchor : hit, next.has(hit) ? hit : lead)
}

// Logical coordinates include off-screen items that the renderer has recycled.
export function boxHits(s, kind, x, y, x2, y2) {
  const left = Math.min(x, x2),
    right = Math.max(x, x2),
    top = Math.min(y, y2),
    bottom = Math.max(y, y2)
  return entries(s, kind, (v, i) => {
    const row = kind === 'clips' ? i : 127 - v.pitch
    return row < bottom && row + 1 > top && v.start < right && finish(v) > left
  })
}

export function limits(items) {
  let start = Infinity,
    end = 0,
    low = 127,
    high = 0
  for (const v of items) {
    start = Math.min(start, v.start)
    end = Math.max(end, finish(v))
    if (v.pitch != null) {
      low = Math.min(low, v.pitch)
      high = Math.max(high, v.pitch)
    }
  }
  return { start, end, low, high }
}
function editable(s, group) {
  if (!group) throw Error('Choose clips or notes first.')
  if (
    group.kind === 'notes'
      ? s.p.tracks[s.t].frozen
      : s.p.tracks.some((t) => t.frozen && t.clips.some((c) => group.items.has(c)))
  )
    throw Error('Unfreeze the selected tracks before editing. The selection is unchanged.')
}
function capacity(p, count) {
  for (const t of p.tracks) count += trackUnits(t)
  if (count > 1500000) throw Error('The selection would exceed the project size limit.')
}
export function removeGroup(s, group = selection(s)) {
  editable(s, group)
  const keep = (x) => !group.items.has(x)
  if (group.kind === 'notes') {
    const c = clipAt(s)
    c.notes = c.notes.filter(keep)
  } else
    for (const t of s.p.tracks)
      if (t.clips.some((c) => group.items.has(c))) {
        t.clips = t.clips.filter(keep)
        syncFades(t)
      }
  pick(s, group.kind, [])
}
function intersect(a, b) {
  if (!a.length || !b.length) return false
  const order = (x, y) => x.start - y.start
  const left = a.toSorted(order),
    right = b.toSorted(order)
  let j = 0
  for (const c of left) {
    while (j < right.length && finish(right[j]) <= c.start + 1e-8) j++
    if (j === right.length) break
    if (right[j].start < finish(c) - 1e-8) return true
  }
  return false
}
export function previewMove(s, group, hit) {
  editable(s, group)
  const midi = group.kind === 'notes',
    bounds = limits(group.items)
  const px = midi ? s.rpx : s.px
  const others = (midi ? clipAt(s).notes : s.p.tracks[s.t].clips).filter((x) => !group.items.has(x))
  return (dx, dy, alt) => {
    const at =
      Math.abs(dx) < 1
        ? hit.start
        : snapBeat(hit.start + dx / px, s, {
            px,
            alt,
            edges: others,
            min: hit.start - bounds.start,
            max: hit.start + Math.max(0, (midi ? clipAt(s).duration : 1e7) - bounds.end),
            duration: hit.duration,
          })
    const pitch = midi ? clamp(-Math.round(dy / s.nh), -bounds.low, 127 - bounds.high) : 0
    return { delta: at - hit.start, pitch, px }
  }
}
export function notePitch(s, n, pitch) {
  return pitch ? lockedPitch(s, n.pitch + pitch) : n.pitch
}
// Prepare all lanes before writing any of them. One bad lane rejects the edit.
export function shiftGroup(s, group, { delta = 0, pitch = 0, duplicate = false, layer = false } = {}) {
  editable(s, group)
  const { items, kind } = group
  const { start, end } = limits(items)
  if (duplicate) delta = end - start
  if (!Number.isFinite(delta) || delta + start < -1e-8 || delta + end > 1e7)
    throw Error('This move is outside the timeline.')
  const chosen = [],
    focus = primary(s, kind)
  let lead
  if (kind === 'notes') {
    const c = clipAt(s)
    if (duplicate) capacity(s.p, items.size)
    const length = end + delta
    if (length > 1e6 && length > c.duration) throw Error('The clip would be too long.')
    if (duplicate && length > c.duration) {
      if (
        s.overlapMode === 'avoid' &&
        s.p.tracks[s.t].clips.some((o) => o !== c && o.start >= finish(c) && o.start < c.start + length)
      )
        throw Error('The next clip is in the way. Make space before duplicating.')
      c.duration = length
    }
    const notes = c.notes.map((n) => {
      if (!items.has(n)) return n
      const next = { ...n, start: Math.max(0, n.start + delta), pitch: notePitch(s, n, pitch) }
      chosen.push(next)
      if (n === focus) lead = next
      return duplicate ? n : next
    })
    c.notes = duplicate ? notes.concat(chosen) : notes
  } else {
    const pending = []
    let count = 0
    for (const t of s.p.tracks) {
      const parts = t.clips.filter((c) => items.has(c))
      if (!parts.length) continue
      const rest = duplicate ? t.clips : t.clips.filter((c) => !items.has(c))
      const next = parts.map((c) => {
        const fresh = { ...c, start: Math.max(0, c.start + delta) }
        if (duplicate) unlinkFades(fresh)
        if (c === focus) lead = fresh
        chosen.push(fresh)
        count += 1 + c.notes.length
        return fresh
      })
      const overlap = intersect(next, rest)
      if (overlap && !layer && s.overlapMode === 'avoid')
        throw Error('Occupied. Hold Shift while dragging to layer the clips.')
      pending.push({ t, rest, next, overlap })
    }
    if (duplicate) capacity(s.p, count)
    const moving = new Set(chosen)
    for (const { t, rest, next, overlap } of pending) {
      t.clips = rest.concat(next)
      const link = overlap && !layer && ['power', 'linear'].includes(s.overlapMode)
      syncFades(t, link ? { moving, curve: s.overlapMode } : undefined)
    }
  }
  pick(s, kind, chosen, null, lead)
}

export function captureGroup(s, group = selection(s)) {
  editable(s, group)
  const { items, kind } = group
  const { start, end } = limits(items)
  const label = items.size + ' ' + kind
  let rows = []
  if (kind === 'notes') {
    const t = s.p.tracks[s.t],
      c = clipAt(s)
    const notes = c.notes.filter((n) => items.has(n)).map((n) => ({ ...n, start: n.start - start }))
    rows = [{ ...t, clips: [{ name: label, start: 0, duration: Math.max(0.01, end - start), notes }] }]
  } else {
    for (const t of s.p.tracks) {
      const clips = t.clips
        .filter((c) => items.has(c))
        .map((c) => unlinkFades({ ...c, start: c.start - start }))
      if (clips.length) rows.push({ ...t, clips })
    }
  }
  const sources = new Map(rows.map((r, i) => [r.fx, i + 1]))
  rows = structuredClone(rows)
  for (const row of rows) {
    if (!row.fx?.sidechain) continue
    const key = sources.get(s.p.tracks[row.fx.sidechain - 1]?.fx)
    if (key) row.fx.sidechain = key
    else detachSidechain(row.fx)
  }
  const keys = [...new Set(rows.flatMap((t) => t.clips.map((c) => c.audioId).filter(Boolean)))]
  return { kind, rows, keys, bpm: s.p.bpm, label, source: rows[0], whole: false }
}

// A multi-lane paste gets its own tracks if any existing lane is incompatible.
export function groupDestination(s, item, index, beat) {
  const { p } = s,
    c = clipAt(s),
    t = p.tracks[s.t]
  const rows = structuredClone(item.rows)
  capacity(
    p,
    rows.reduce((v, r) => v + trackUnits(r), 0),
  )
  const phrase = rows[0].clips[0]
  if (
    item.kind === 'notes' &&
    index === s.t &&
    c &&
    !t.frozen &&
    t.instrument !== 'audio' &&
    !c.offline &&
    !c.audioId
  ) {
    const delta = Math.max(0, beat - c.start)
    const notes = phrase.notes.map((n) => ({ ...n, start: n.start + delta }))
    const end = delta + phrase.duration
    if (end > 1e6) throw Error('The pasted notes would exceed the clip length limit.')
    return {
      apply() {
        c.duration = Math.max(c.duration, end)
        c.notes = c.notes.concat(notes)
        return [s.t, s.c]
      },
      choose: () => pick(s, 'notes', notes),
    }
  }
  let fresh = index < 0 || index + rows.length > p.tracks.length
  for (const [i, row] of rows.entries()) {
    const target = p.tracks[index + i]
    for (const part of row.clips) {
      part.start += beat
      if (part.audioId || part.offline) scaleRecording(part, p.bpm, item.bpm)
      if (part.start > 1e7 || part.duration > 1e6 || part.duration < 0.01)
        throw Error('The pasted audio exceeds the timing limit.')
    }
    if (
      !target ||
      target.frozen ||
      (target.instrument === 'audio') !== (row.instrument === 'audio') ||
      intersect(target.clips, row.clips)
    )
      fresh = true
  }
  if (fresh && rows.length + p.tracks.length > 1024) throw Error('There is no room for more tracks.')
  return {
    apply() {
      const first = fresh ? p.tracks.length : index
      const j = fresh ? 0 : p.tracks[first].clips.length
      if (fresh) {
        for (const row of rows) if (row.fx?.sidechain) row.fx.sidechain += first
        p.tracks = p.tracks.concat(rows)
      } else
        rows.forEach((r, k) => {
          const t = p.tracks[first + k]
          t.clips = t.clips.concat(r.clips)
        })
      return [first, j]
    },
    choose: () =>
      pick(
        s,
        'clips',
        rows.flatMap((t) => t.clips),
      ),
  }
}
