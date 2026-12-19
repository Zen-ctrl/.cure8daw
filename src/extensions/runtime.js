import { stage } from '../control.js'
import { resolveCommands } from './sdk.js'

// Stage once. Humanization uses randomness, so committing must reuse the
// reviewed result. The original project and its history stay untouched.
export function previewExtension(state, pkg, values, beat, copyParts) {
  const commands = resolveCommands(pkg, values)
  const selected = state.p.tracks[state.t]?.clips[state.c]
  const count = selected?.notes.length ?? 0
  const clipEdits = ['duplicate', 'transpose', 'humanize', 'quantize', 'reverse']
  const copying = commands.filter((c) => clipEdits.includes(c.action))
  if (!selected) {
    // A mix command may return clip index zero. Do not interpret this as
    // permission to edit the first clip when nothing was selected.
    for (const { action } of commands) {
      if (['melody', 'chords', 'bass', 'drums', 'arpeggio', 'pad', 'progression'].includes(action)) break
      if (clipEdits.includes(action) || action === 'move') throw Error('Select a clip first.')
    }
  }
  if (count * copying.length > 500000) throw Error('Split this large clip or use a shorter command sequence.')
  const staged = stage(state, { commands }, beat, copyParts)
  if (!staged.edited || staged.control || staged.tail.length)
    throw Error('Extensions only support music edits.')
  return staged
}
