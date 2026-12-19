// The group key is independent of media IDs. Reopening a .cure8 remaps the
// embedded WAV but preserves the connection to separately editable notes.
export const inputParts = {
  auto: 'Suggest from the sound',
  voice: 'Voice · concert treble',
  guitar: 'Guitar · staff + TAB',
  bassTab: 'Bass guitar · staff + TAB',
  piano: 'Piano · grand staff',
  kit: 'Drums · GM kit',
  altoSax: 'Alto sax · E♭',
  tenorSax: 'Tenor sax · B♭',
  sopranoSax: 'Soprano sax · B♭',
  bariSax: 'Baritone sax · E♭',
  treble: 'Other · treble',
  bass: 'Other · bass clef',
  viola: 'Viola · alto clef',
}
export const methods = { melody: 'Melody · single notes', harmony: 'Harmony · chords', drums: 'Drums · kit' }
export const staffOf = (part) => (part === 'voice' ? 'treble' : part)
export const methodOf = (part) => (part === 'kit' ? 'drums' : part === 'piano' ? 'harmony' : 'melody')
export const patchOf = (part) =>
  ({ kit: 'drums', bassTab: 'bass', bass: 'bass', guitar: 'pluck', voice: 'lead', viola: 'pad' })[part] ||
  (part.endsWith('Sax') ? 'lead' : 'piano')
export const suggestion = (result) =>
  Object.hasOwn(inputParts, result?.guess) && result.guess !== 'auto' ? result.guess : 'treble'

export const sketchMidi = ['vocalLead', 'vocalHarmony', 'mouthKick', 'mouthSnare', 'mouthHat']
export const sketchAudio = ['humWav', 'beatWav']
export const midiVersions = ['first', 'played', 'corrected', 'pass', 'tidy', ...sketchMidi]

export function readTake(c, out) {
  if (typeof c.takeId !== 'string' || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(c.takeId)) return
  if (!(out.audioId ? ['raw', 'clean', ...sketchAudio] : midiVersions).includes(c.takeRole)) return
  out.takeId = c.takeId
  out.takeRole = c.takeRole
  if (Object.hasOwn(inputParts, c.takePart)) out.takePart = c.takePart
  if (Object.hasOwn(methods, c.takeMethod)) out.takeMethod = c.takeMethod
  if (['live', 'post', 'audio'].includes(c.takeMode)) out.takeMode = c.takeMode
  if (c.takeRole === 'first' && c.takeExternal === true) out.takeExternal = true
  if (typeof c.takeGuess === 'string' && Object.hasOwn(inputParts, c.takeGuess)) out.takeGuess = c.takeGuess
}

// A clip can be duplicated, moved or split after a take. Prefer the selected
// copy, then the closest matching start. Never edit another version in place.
export function takeGroup(p, selected) {
  if (!selected?.takeId) return
  const entries = []
  for (const [i, t] of p.tracks.entries())
    for (const [j, c] of t.clips.entries()) {
      if (!t.frozen && c.takeId === selected.takeId) entries.push({ c, t, i, j })
    }
  const find = (role) =>
    entries
      .filter((x) => x.c.takeRole === role)
      .sort(
        (a, b) =>
          Number(b.c === selected) - Number(a.c === selected) ||
          Math.abs(a.c.start - selected.start) - Math.abs(b.c.start - selected.start) ||
          b.i - a.i,
      )[0]
  return {
    raw: find('raw'),
    clean: find('clean'),
    ...Object.fromEntries([...midiVersions, ...sketchAudio].map((role) => [role, find(role)])),
  }
}
export function takeNotes(notes, duration) {
  const out = []
  for (const { pitch, start, duration: len, velocity } of notes) {
    if (
      ![pitch, start, len, velocity].every(Number.isFinite) ||
      start < 0 ||
      start >= duration ||
      len <= 0 ||
      pitch < 0 ||
      pitch > 127 ||
      velocity <= 0
    )
      continue
    out.push({
      pitch: Math.round(pitch),
      start,
      duration: Math.min(len, duration - start),
      velocity: Math.min(1, velocity),
    })
  }
  return out
}
