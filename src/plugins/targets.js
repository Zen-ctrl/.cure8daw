import { splitClip } from '../music.js'

// The selector values are project indices, never positions in the filtered
// list. Keep the empty placeholder distinct from the first track or clip.
function eligible(clip, instrument) {
  if (!clip || !(clip.duration > 0) || clip.offline) return false
  if (clip.audioId) return !instrument
  return clip.notes.some((n) => n.start < clip.duration && (n.velocity ?? 0.8) > 0)
}

export function pluginTargets(tracks, instrument) {
  return tracks.flatMap((track, index) => {
    if (instrument ? track.frozen : track.volume <= -60) return []
    const clips = track.clips.flatMap((clip, index) =>
      eligible(clip, instrument) ? [{ index, name: clip.name, start: clip.start }] : [],
    )
    return clips.length ? [{ index, name: track.name, clips }] : []
  })
}

// Print a single clip in isolation so a late clip doesn't allocate a long
// buffer of silence. Preserve the original time separately for placement.
export function renderSource(track, clipIndex, instrument) {
  if (!track) throw Error('Choose a source track again.')
  if (instrument && track.frozen) throw Error('Unfreeze the MIDI track before using an instrument.')
  if (!instrument && track.volume <= -60) throw Error('Raise the track volume before rendering an effect.')
  if (clipIndex == null) {
    if (track.clips.some((c) => eligible(c, instrument))) return track
    throw Error(instrument ? 'Choose a track with audible MIDI notes.' : 'Choose a track with audio or notes.')
  }
  const clip = Number.isInteger(clipIndex) && track.clips[clipIndex]
  if (!eligible(clip, instrument)) throw Error('Choose a playable clip again.')
  return { ...track, clips: [{ ...clip, start: 0 }] }
}

// Shift the sidechain detector along with a single-clip effect print. This
// only touches the detached render project. A clip crossing the left edge
// needs its MIDI or sample offset trimmed rather than just changing start.
export function alignDetector(project, index, placement) {
  if (!(placement > 0)) return
  const source = project.tracks[index]
  const key = source.fx.compressor && project.tracks[source.fx.sidechain - 1]
  if (!key || key === source) return
  key.clips = key.clips.flatMap((c) => {
    if (c.start + c.duration <= placement) return []
    if (c.start >= placement) return [{ ...c, start: c.start - placement }]
    const left = { ...c }
    const right = splitClip({ clips: [left] }, left, placement, project.bpm)
    return [{ ...right, start: 0 }]
  })
}

export function targetFields(instrument) {
  return (
    '<label for="ctTrack">' +
    (instrument ? 'MIDI source' : 'Effect source') +
    '</label>' +
    '<select id="ctTrack" aria-describedby="ctTargetHint" disabled></select>' +
    '<label for="ctClip">Render range</label>' +
    '<select id="ctClip" aria-describedby="ctTargetHint" translate="no" disabled></select>'
  )
}

export const targetHint = '<small id="ctTargetHint" role="status"></small>'

export function bindTargets(root, targets, targetIndex, instrument, onChange) {
  const track = root.querySelector('#ctTrack')
  const clip = root.querySelector('#ctClip')
  const hint = root.querySelector('#ctTargetHint')
  const buttons = root.querySelectorAll('[data-do^="freeze"]')
  function option(value, text, disabled = false) {
    const item = track.ownerDocument.createElement('option')
    item.value = String(value)
    item.textContent = text
    item.disabled = disabled
    return item
  }
  const prompt = instrument ? 'Select a MIDI track…' : 'Select a source track…'
  const none = instrument ? 'No playable MIDI tracks' : 'No playable tracks'
  track.replaceChildren(option('', targets.length ? prompt : none, true))
  for (const t of targets) track.append(option(t.index, t.index + 1 + ' · ' + t.name))
  track.disabled = !targets.length
  track.value = targets.some((t) => t.index === targetIndex) ? String(targetIndex) : ''
  function refreshClips() {
    const source = targets.find((t) => String(t.index) === track.value)
    clip.replaceChildren(option('', 'Whole track'))
    if (source) {
      for (const c of source.clips) {
        const location = ' · Beat ' + +(c.start + 1).toFixed(3)
        clip.append(option(c.index, c.index + 1 + ' · ' + (c.name || 'Clip') + location))
      }
    }
    clip.value = ''
    clip.disabled = !source
  }
  function read() {
    return {
      index: track.value === '' ? null : Number(track.value),
      clipIndex: clip.value === '' ? null : Number(clip.value),
    }
  }
  function update(notify) {
    const { index, clipIndex } = read()
    for (const b of buttons) b.disabled = index == null
    if (!targets.length) {
      hint.textContent = instrument
        ? 'Add MIDI notes or unfreeze a MIDI track to render this instrument.'
        : 'Add audio or notes, relink missing media or raise the track volume.'
    } else if (index == null) {
      hint.textContent = instrument
        ? 'Choose a MIDI source above. Only tracks with playable notes are listed.'
        : 'Choose a source above. Only tracks with playable audio or notes are listed.'
    } else {
      hint.textContent =
        clipIndex == null
          ? 'Rendering mutes the original track. You can unmute it later.'
          : 'The new audio starts at this clip. The original track keeps its mute setting.'
    }
    if (notify && index != null) onChange(index, clipIndex)
  }
  track.onchange = () => {
    refreshClips()
    update(true)
  }
  clip.onchange = () => update(true)
  refreshClips()
  update(false)
  return read
}
