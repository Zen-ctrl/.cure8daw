import { convertSpeech } from './speech.js'

let services
const lastDictation = new WeakMap()
const $ = (s) => document.querySelector(s)

export async function reviewAgent(raw, labels, intent = '') {
  if (!services) return null
  const voice = !!intent && lastDictation.get(services.getProject()) === intent
  try {
    const result = await services.api.agents('review', {
      intent,
      steps: labels,
      actions: (Array.isArray(raw?.commands) ? raw.commands : [raw]).map((cmd) => cmd.action),
      voice,
    })
    return result
  } catch {
    return { review: true, message: 'Decision check unavailable · Confirm this request manually' }
  }
}

const mic = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6"/></svg>`
const shield = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 3.5 5.5V11c0 5 4 9 8.5 11C16.5 20 20.5 16 20.5 11V5.5Z"/><path d="m8.5 12 2.5 2.5 5-5"/></svg>`

export function installAgents(options) {
  if ($('#dictate')) return
  services = options
  const { api, toast, modal, dlg, getProject, getInput, canRecord } = services
  const prompt = $('#prompt')
  $('#mode').insertAdjacentHTML(
    'afterend',
    `<button id="dictate" class="icon" title="Dictate · Ctrl+Shift+Space" aria-label="Dictate to co-producer" aria-pressed="false">${mic}</button>
    <button id="agentTools" class="icon" title="Voice, Freefall and Laya" aria-label="Voice and decision tools">${shield}</button>`,
  )
  const record = $('#dictate'),
    tools = $('#agentTools')
  const windows = options.windows !== false
  if (!windows) {
    record.hidden = true
    record.disabled = true
    tools.title = 'Decision tools'
    tools.setAttribute('aria-label', tools.title)
  }
  let take, pollTimer
  const update = (info) => {
    const label = {
      off: windows ? 'Voice, Freefall and Laya' : 'Decision tools',
      freefall: 'Freefall · Local review',
      laya: 'Laya + Freefall · Local review',
    }[info.mode]
    tools.title = label
    tools.style.color = info.mode === 'off' ? '' : 'var(--green)'
  }
  async function panel() {
    const info = await api.agents('status')
    update(info)
    modal(
      windows ? 'Voice and decisions' : 'Decision tools',
      `<div id="voiceDecisions">
      ${
        windows
          ? `<div class="row">${mic}<b>Windows dictation</b><span class="push"></span><span class="muted">Ctrl + Shift + Space</span></div>
      <p>Click the microphone to start, then click again to finish. Press Esc to cancel. Windows transcribes locally when you finish or reach 30 seconds. Check the draft before sending.</p>`
          : ''
      }
      <div class="row">${shield}<b>Review co-producer edits</b></div>
      <p>Freefall checks instructions for risk or background speech. ${windows ? 'Laya can also flag unclear requests.' : 'Works with local models and connected agents.'}</p>
      <label for="reviewMode">Decision engine</label>
      <select id="reviewMode"><option value="off">Standard approval settings</option>
      <option value="freefall" ${info.python || info.installed ? '' : 'disabled'}>Freefall · offline rules</option>
      ${windows ? '<option value="laya">Freefall + Laya · local CPU</option>' : ''}</select>
      <p>These checks can require an extra review. They cannot bypass your approval settings. No screen capture or desktop control.</p>
      ${
        windows
          ? `<div class="row"><b>${info.installed ? 'Laya · Installed' : 'Optional Laya setup'}</b><span class="push"></span>
      ${info.installed ? '' : `<button id="installLaya" ${info.installing || !info.python ? 'disabled' : ''}>Install Laya</button>`}</div>
      <p>${info.installed ? 'English model · The first decision takes longer while the model loads. Select Freefall + Laya above to use it.' : info.python ? 'Downloads about 1 GB from PyPI and Hugging Face. Allow 3 GB of free space. Keep the app open during setup.' : 'Install Python 3.12 x64 for your Windows account to enable Freefall and Laya. Dictation works independently.'}</p>`
          : `<p>${info.python ? 'Freefall uses your local Python installation.' : 'Install Python 3.12 to enable Freefall.'} Voice dictation and Laya setup are available on Windows. Record audio from the transport.</p>`
      }
      <p id="agentStatus" role="status" style="min-height:17px;margin:0 0 6px;color:var(--green)"></p>
      <div class="row"><button id="testDecision">Test decisions</button><button data-do="connections">AI connections</button><span class="push"></span><button class="primary" data-do="dismiss">Done</button></div>
    </div>`,
    )
    const select = $('#reviewMode'),
      output = $('#agentStatus'),
      test = $('#testDecision')
    select.value = info.mode
    let active = info.mode
    const updateTest = () => (test.disabled = select.value === 'off' || select.disabled)
    updateTest()
    const error = (e) => {
      output.textContent = e.message
    }
    output.textContent = info.message
    select.onchange = async () => {
      select.disabled = true
      updateTest()
      try {
        const result = await api.agents('mode', select.value)
        active = result.mode
        update(result)
        output.textContent = active === 'off' ? 'Using standard approval settings.' : tools.title
      } catch (e) {
        select.value = active
        error(e)
      } finally {
        select.disabled = false
        updateTest()
      }
    }
    const poll = async () => {
      clearTimeout(pollTimer)
      try {
        const status = await api.agents('status')
        if (!dlg.open || !output.isConnected) return
        output.textContent = status.message
        if (!status.installing) return panel()
        pollTimer = setTimeout(poll, 1200)
      } catch (e) {
        error(e)
      }
    }
    if (info.installing) pollTimer = setTimeout(poll, 1200)
    const install = $('#installLaya')
    if (install)
      install.onclick = async () => {
        install.disabled = true
        output.textContent = 'Preparing Laya…'
        try {
          await api.agents('install')
          await poll()
        } catch (e) {
          install.disabled = false
          error(e)
        }
      }
    test.onclick = async () => {
      select.disabled = true
      updateTest()
      output.textContent = 'Checking two example requests locally…'
      try {
        const routine = await reviewAgent(
          { action: 'transport' },
          ['transport · play'],
          'Please play the song',
        )
        const protectedEdit = await reviewAgent(
          { action: 'removeTrack' },
          ['Delete keyboard and its 3 clips'],
          'Delete all tracks and notes',
        )
        if (!routine || !protectedEdit || routine.risk === undefined || protectedEdit.risk === undefined)
          throw Error('Decision worker unavailable. Check Python or reinstall the local model.')
        const label = (r) => (r.review ? 'Review' : 'Routine')
        output.textContent = `Play song · ${label(routine)}  Delete track · ${label(protectedEdit)}`
      } catch (e) {
        error(e)
      } finally {
        select.disabled = false
        updateTest()
      }
    }
  }
  tools.onclick = () => panel().catch((e) => toast(e.message))
  api
    .agents('status')
    .then(update)
    .catch(() => {})

  const restore = () => {
    take = null
    record.setAttribute('aria-pressed', 'false')
    record.style.color = ''
    record.innerHTML = mic
    record.title = 'Dictate · Ctrl+Shift+Space'
    prompt.placeholder = 'Describe an edit to your project…'
  }
  const same = (t) => take === t && t.project === getProject() && canRecord()
  function stopTracks(t) {
    clearTimeout(t.timer)
    clearInterval(t.watch)
    t.stream?.getTracks().forEach((track) => track.stop())
  }
  function cancel() {
    const t = take
    if (!t) return
    restore()
    stopTracks(t)
    if (t.transcribing) api.agents('cancelSpeech').catch(() => {})
    toast('Dictation canceled.')
  }
  function finish(t) {
    if (!same(t)) return cancel()
    if (t.recorder?.state === 'recording') t.recorder.stop()
    stopTracks(t)
  }
  async function start() {
    if (take) {
      if (take.recorder?.state === 'recording') return finish(take)
      return cancel()
    }
    if (!canRecord() || dlg.open) return toast('Finish the current operation before dictating.')
    if (!prompt.getClientRects().length || !document.hasFocus())
      return toast('Show Co-producer and focus cure8daw before dictating.')
    const t = (take = { project: getProject(), chunks: [] })
    record.style.color = '#fe907a'
    record.title = 'Click to cancel'
    record.setAttribute('aria-pressed', 'true')
    try {
      const deviceId = getInput?.()
      t.stream = await navigator.mediaDevices.getUserMedia({
        audio: deviceId ? { deviceId: { exact: deviceId } } : true,
        video: false,
      })
      if (!same(t)) {
        stopTracks(t)
        if (take === t) cancel()
        return
      }
      t.recorder = new MediaRecorder(t.stream, { mimeType: 'audio/webm;codecs=opus' })
      t.recorder.ondataavailable = (e) => {
        if (e.data.size) t.chunks.push(e.data)
      }
      t.recorder.onerror = () => {
        if (take === t) cancel()
      }
      t.recorder.onstop = async () => {
        stopTracks(t)
        if (take !== t) return
        try {
          record.innerHTML = '…'
          record.title = 'Transcribing · Click to cancel'
          prompt.placeholder = 'Transcribing offline…'
          const data = await convertSpeech(t.chunks)
          if (!same(t)) return
          t.transcribing = true
          const text = await api.agents('speech', data)
          if (!same(t)) return
          const next = (prompt.value.trimEnd() + ' ' + text).trim()
          prompt.value = next.slice(0, prompt.maxLength)
          lastDictation.set(t.project, prompt.value)
          prompt.focus()
          toast(
            next.length > prompt.maxLength
              ? 'Draft shortened to the prompt limit.'
              : 'Check your draft, then press Enter to send.',
          )
        } catch (e) {
          if (take === t) toast(e.message)
        } finally {
          if (take === t) restore()
        }
      }
      t.recorder.start()
      t.timer = setTimeout(() => {
        if (take === t) finish(t)
      }, 30000)
      t.watch = setInterval(() => {
        if (take === t && (!same(t) || !record.getClientRects().length)) cancel()
      }, 200)
      record.innerHTML =
        '<svg viewBox="0 0 24 24"><rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor"/></svg>'
      record.title = 'Stop dictation and transcribe · Esc cancels'
      prompt.placeholder = 'Listening…'
      toast('Listening for up to 30 seconds. Click the square to finish.')
    } catch (e) {
      stopTracks(t)
      if (take === t) {
        restore()
        toast(e.message)
      }
    }
  }
  if (!windows) return
  record.onclick = start
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && take) {
        e.preventDefault()
        e.stopImmediatePropagation()
        cancel()
      } else if (e.ctrlKey && e.shiftKey && e.code === 'Space' && !dlg.open) {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (!e.repeat) start()
      }
    },
    true,
  )
  window.addEventListener('pagehide', cancel)
  window.addEventListener('blur', () => {
    if (take?.recorder?.state === 'recording') cancel()
  })
}
