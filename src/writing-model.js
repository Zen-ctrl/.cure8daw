import { scales } from './music.js'
import { tools } from './control.js'

export const lessonTopics = ['melody', 'harmony', 'drums', 'mix', 'score']
export function singleReply(reply, expected) {
  const batch = reply?.commands ?? [reply]
  if (!Array.isArray(batch) || batch.length !== 1 || batch[0]?.action !== expected)
    throw Error('Expected a single ' + expected + ' proposal.')
  return batch[0]
}

// Send only a bounded musical summary. Small local models choose pitches using
// constrained decoding. Timing and voicing stay within the measured gap.
export function pitchChoices(ctx) {
  if (ctx.mode === 'drums') return [36, 38, 42, 46, 41, 49]
  const center = ctx.notes.at(-1)?.pitch ?? (ctx.instrument === 'bass' ? 40 : 64)
  const result = []
  for (let n = Math.max(0, center - 9); n <= Math.min(ctx.mode === 'harmony' ? 119 : 127, center + 9); n++)
    if (scales[ctx.scale]?.includes((n - ctx.root + 12) % 12)) result.push(n)
  return result
}
export function timedNotes(ctx, pitches) {
  const allowed = pitchChoices(ctx)
  if (!Array.isArray(pitches) || pitches.length !== 4 || !pitches.every((n) => allowed.includes(n)))
    throw Error('The model returned an invalid pitch sequence.')
  const width = ctx.end - ctx.start
  const gap = Math.max(0.01, Math.min(width, ctx.gap))
  const notes = []
  for (let i = 0; i < pitches.length; i++) {
    const start = ctx.start + i * gap
    if (ctx.end - start < 0.006) break
    const duration = Math.min(ctx.end - start, gap * (ctx.mode === 'drums' ? 0.55 : 0.86))
    let pitch = pitches[i]
    const add = (p) => notes.push({ pitch: p, start, duration, velocity: i ? 0.72 : 0.84 })
    add(pitch)
    if (ctx.mode === 'harmony') {
      let count = 0
      while (++pitch <= 127 && count < 4) {
        if (scales[ctx.scale].includes((pitch - ctx.root + 12) % 12) && ++count % 2 === 0) add(pitch)
      }
    }
  }
  return notes
}
export async function askForNotes(api, config, ctx) {
  const prompt =
    'Continue the selected ' +
    ctx.mode +
    ' in its key and rhythm. Return one suggestNotes action using clip-relative beats in the supplied start/end range. Do not modify the project.'
  const context = { completion: ctx, writingRequest: true }
  if (api.browser) {
    const dialog = document.getElementById('dialog')
    dialog.innerHTML = `<h2>Ask your model</h2><p>Browser Studio runs offline. Copy this short MIDI request to your model. Paste its JSON answer here to preview the notes.</p>
      <label>Request<textarea readonly rows="6"></textarea></label>
      <label>Model reply<textarea id="writingReply" rows="4" maxlength="12000"></textarea></label>
      <p role="status"></p><div class="row"><button data-do="dismiss">Cancel</button><span class="push"></span><button id="writingPreview" class="primary">Preview notes</button></div>`
    const field = dialog.querySelector('textarea')
    field.value = prompt + ' ' + tools.suggestNotes + ' Return JSON only. ' + JSON.stringify(ctx)
    field.onclick = () => field.select()
    dialog.showModal()
    return new Promise((resolve) => {
      let answer
      function finish() {
        if (dialog.open) return
        dialog.removeEventListener('close', finish)
        resolve(answer)
      }
      dialog.addEventListener('close', finish)
      dialog.querySelector('#writingPreview').onclick = () => {
        try {
          const proposal = singleReply(
            JSON.parse(dialog.querySelector('#writingReply').value),
            'suggestNotes',
          )
          if (!Array.isArray(proposal.notes)) throw Error('Expected a notes list.')
          answer = proposal.notes
          dialog.close()
        } catch (err) {
          dialog.querySelector('[role=status]').textContent = err.message
        }
      }
    })
  }
  if (config.mode === 'off') throw Error('Open AI connections and select a model or harness first.')
  const reply = await api.ai({ prompt, context, edit: true, tools: { suggestNotes: tools.suggestNotes } })
  const cmd = singleReply(reply, 'suggestNotes')
  if (['bundled', 'file'].includes(config.mode)) return timedNotes(ctx, cmd.pitches)
  if (!Array.isArray(cmd.notes)) throw Error('Expected a list of MIDI notes from the model.')
  return cmd.notes
}
