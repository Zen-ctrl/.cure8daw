// Store only musical data. Slice boundaries are relative to the chosen sound,
// so the same edited MIDI clip can be used with a new source at another rate.
export function readPhraseMap(from, to) {
  const map = from.voiceMap
  const edges = map?.edges
  if (
    !Array.isArray(edges) ||
    edges.length < 2 ||
    edges.length > 17 ||
    edges[0] !== 0 ||
    edges.at(-1) !== 1 ||
    !edges.every((v, i) => Number.isFinite(v) && (!i || v > edges[i - 1])) ||
    !Number.isInteger(map.root) ||
    map.root < 0 ||
    map.root > 127
  )
    return
  to.voiceMap = { edges: [...edges], root: map.root }
  for (const [i, n] of to.notes.entries()) {
    const src = from.notes[i]
    if (Number.isInteger(src.slice) && src.slice >= 0 && src.slice < edges.length - 1) {
      n.slice = src.slice
      n.reverse = src.reverse === true
      n.unpitched = src.unpitched === true
    }
  }
}
