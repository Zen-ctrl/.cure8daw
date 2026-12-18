// Shared by the Windows broker and the editor. A name match is a routing hint,
// never permission to run a DLL.
export function isVX(item) {
  return item?.format === 'VST2' && item.architecture === 'x86' && /^proteus[ _-]?vx$/i.test(item.name)
}

export function playableMidi(track) {
  return (
    !!track &&
    !track.frozen &&
    track.clips.some((c) => !c.audioId && c.notes.some((n) => n.start < c.duration))
  )
}

export function pluginNotes(track) {
  return track.clips.flatMap((c) =>
    c.audioId
      ? []
      : c.notes
          .filter((n) => n.start < c.duration)
          .map((n) => ({
            pitch: n.pitch,
            velocity: n.velocity,
            start: n.start + c.start,
            duration: Math.min(n.duration, c.duration - n.start),
          })),
  )
}

export function searchBank(presets, text, favorites = null) {
  const terms = text.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return presets.filter(
    (p) =>
      (!favorites || favorites.has(p.number)) &&
      terms.every((term) =>
        /^\d+$/.test(term)
          ? p.number === Number(term) || p.name.toLowerCase().includes(term)
          : p.name.toLowerCase().includes(term),
      ),
  )
}

export function midiAddress(p) {
  if (!p) return
  const { msb, lsb, program } = p
  if ([msb, lsb, program].some((v) => !Number.isInteger(v) || v < 0 || v > 127))
    throw Error('Choose a bank and program from 0 to 127.')
  return { msb, lsb, program }
}
