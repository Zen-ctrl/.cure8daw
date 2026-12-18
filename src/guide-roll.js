import { scales } from './music.js'
import { spelledPitch } from './note-aid.js'

// Build the labels once per pitch for the visible editor. Only visible note
// elements read these values, and nothing is stored on the project's notes.
export function rollGuide(p, t, c) {
  if (
    t.frozen ||
    t.instrument === 'drums' ||
    t.instrument === 'audio' ||
    c.audioId ||
    c.audioPath ||
    c.offline
  )
    return null
  const scale = scales[p.scale]
  return Array.from({ length: 128 }, (_, pitch) => {
    const degree = 1 + scale.indexOf((pitch + 12 - p.root) % 12)
    const name = spelledPitch(p, pitch)
    const description = degree === 1 ? 'Tonic' : degree ? 'Degree ' + degree : 'Outside scale'
    return {
      degree,
      name,
      title: name + ' · ' + description,
      mark: degree === 1 ? 'aid-tonic' : degree ? '' : 'aid-outside',
    }
  })
}

// The drag preview repositions an existing note without re-rendering the
// piano roll. Reuse the exact same lookup for its pitch and tooltip.
export function updateGuidePitch(element, pitch, velocity) {
  const entry = element.closest('#rollGrid')?.pitchGuide?.[pitch]
  if (!entry || velocity <= 0 || element.classList.contains('ghost')) return
  element.classList.toggle('aid-tonic', entry.degree === 1)
  element.classList.toggle('aid-outside', !entry.degree)
  element.title = entry.title + ' · ' + Math.round(velocity * 127)
}
