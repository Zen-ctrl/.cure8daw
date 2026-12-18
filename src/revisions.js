// The editable shell is small compared with a song's MIDI. All note arrays and
// their contents are shared read-only between revisions. Replace an array before
// changing its contents, and detach any edited note before writing a property.
export function branchProject(p) {
  return {
    ...p,
    warnings: p.warnings?.slice(),
    tracks: p.tracks.map((t) => ({
      ...t,
      fx: { ...t.fx },
      clips: t.clips.map((c) => ({ ...c })),
    })),
  }
}
export function writableNote(c, index) {
  const note = c.notes[index]
  if (!note) throw Error('The selected note changed. Please select it again.')
  const result = { ...note }
  c.notes = c.notes.with(index, result)
  return result
}
export function rewriteNotes(c, update) {
  c.notes = c.notes.map((source) => {
    const next = { ...source }
    update(next)
    return next
  })
}
