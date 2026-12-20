import { $, btn } from './views.js'
import { historyDefaults, historySize, saveHistoryLimits, syncHistory } from './history-budget.js'
import { languageControl, setLocale } from './locale.js'
import { resetAppearance } from './theme-panel.js'

export function writingTools(modal) {
  modal(
    'Writing tools',
    `<section class="writingTools">
    <div class="writingCards">
      ${btn('completion:genres', 'Music2', '', 'Genre starters')}
      ${btn('completion:settings', 'Sparkles', '', 'Music suggestions')}
      ${btn('lessons', 'BookOpen', '', 'Guided lessons')}
      ${btn('historySettings', 'History', '', 'History settings')}
    </div>
    ${languageControl()}
    <hr><div class="row">${btn('studioReset', 'RotateCcw', '', 'Reset studio settings')}<span class="push"></span>${btn('dismiss', null, '', 'Done', 'primary')}</div>
  </section>`,
  )
}
export function applyHistoryLimits(workspace, next) {
  const limits = saveHistoryLimits(next)
  for (const tab of workspace.tabs) syncHistory(tab.undo, tab.redo, limits)
  return limits
}
export function showHistorySettings({ modal, undo, redo, limits, save }) {
  const usage = syncHistory(undo, redo, limits)
  modal(
    'Undo and redo',
    `<form id="historySettings">
    <p>Undo takes you back one edit. Redo puts it back. A new edit clears the redo list for this project.</p>
    <div class="historyUsage"><b>${undo.length} undo · ${redo.length} redo</b><span>About ${historySize(usage.bytes)} of ${limits.mb} MB</span>
      <progress max="${limits.mb * 1048576}" value="${usage.bytes}"></progress>
    </div>
    <div class="writingCards">
      <label>Undo steps<input name="steps" type="number" min="10" max="2000" step="1" required value="${limits.steps}"></label>
      <label>Memory per project (MB)<input name="mb" type="number" min="16" max="2048" step="1" required value="${limits.mb}"></label>
    </div>
    <p>Pick 10 to 2,000 edits and 16 to 2,048 MB. More lets you go further back. Lower the memory limit if your computer slows down.</p>
    <p>This is an estimate for edit history. Shared audio stays outside it. Nothing is reserved in advance. Even a very large edit keeps one undo.</p>
    <p>These limits apply to each open project. Lowering either one can drop distant steps immediately. History ends when you close the tab.</p>
    <div class="row"><button type="button" id="historyDefaults">Restore defaults</button><span class="push"></span><button type="submit" class="primary">Apply limits</button></div>
  </form>`,
  )
  const form = $('#historySettings')
  $('#historyDefaults').onclick = () => {
    for (const key of ['steps', 'mb']) form.elements[key].value = historyDefaults[key]
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    save({ steps: form.elements.steps.valueAsNumber, mb: form.elements.mb.valueAsNumber })
  }
}

export function confirmReset(modal) {
  modal(
    'Reset studio settings',
    `<p>Restore writing suggestions, audio devices, render options, English, the Studio theme and the default history limits. This can remove distant undo steps. This also forgets your learned style.</p>
    <p>Pending proposals will be cleared. Connected agents will disconnect and edits will need approval. Full returns to its built-in model when available. Lite stays offline.</p>
    <p>Your music, saved themes and installed models stay on this device.</p>
    <div class="row">${btn('dismiss', null, '', 'Cancel')}<span class="push"></span>${btn('studioReset:confirm', 'RotateCcw', '', 'Reset settings', 'primary')}</div>`,
  )
}
export async function resetWriting(workspace, completion, resetAudio) {
  completion.reset()
  setLocale('en')
  await resetAppearance()
  await resetAudio()
  return applyHistoryLimits(workspace, historyDefaults)
}
