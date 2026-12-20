// Device IDs stay local. Preserve enumeration order for reviewed agent requests.
export function deviceGroups(devices, midi) {
  function group(rows, fallback) {
    const list = [],
      seen = new Set()
    for (const row of rows) {
      const id = row.deviceId ?? row.id
      if (!id || seen.has(id) || row.state === 'disconnected') continue
      seen.add(id)
      list.push({ id, name: row.label || row.name || fallback + ' ' + (list.length + 1) })
    }
    return list
  }
  return {
    input: group(
      devices.filter((row) => row.kind === 'audioinput'),
      'Audio input',
    ),
    output: group(
      devices.filter((row) => row.kind === 'audiooutput'),
      'Audio output',
    ),
    midi: group(midi?.inputs.values() || [], 'MIDI input'),
  }
}

export function deviceChoices(rows, value, first, name) {
  const choices = [[first, name], ...rows.filter((row) => row.id !== first).map((row) => [row.id, row.name])]
  if (value !== first && !rows.some((row) => row.id === value))
    choices.push([value, 'Disconnected · choose another device'])
  return Object.fromEntries(choices)
}

export function midiChannelMatch(status, channel) {
  return !channel || (status & 15) + 1 === channel
}

export function deviceTools({ btn, ctx }) {
  return `<section id="deviceTools">
    <div class="row">
      <span id="audioRates" class="muted">${ctx.sampleRate} Hz</span>
      <span class="push"></span>
      <button id="refreshDevices">Refresh</button>
      <button id="resetDevices">Reset devices</button>
    </div>
    <div class="mixGrid">
      <label>Output<select id="output" ${ctx.setSinkId ? '' : 'disabled'}></select></label>
      <label>Recording input<select id="input"></select></label>
      <label>MIDI keyboard<select id="midiInput"></select></label>
      <label>MIDI channel<select id="midiChannel"></select></label>
    </div>
    <div class="row audioActions">
      <button id="detectAudio" title="Request microphone access to list inputs and outputs, then release it">Detect devices</button>
      <button id="testInput" title="Watch your input level for five seconds. Nothing is saved or sent to the speakers.">Check mic level</button>
      ${btn('browserMidi', 'Piano', '', 'Connect MIDI keyboard')}
    </div>
    <div id="deviceMicLevel" hidden><meter min="0" max="1" low=".02" high=".95" optimum=".5"></meter><span></span></div>
    <div class="muted" id="deviceSummary"></div>
    <div id="deviceFeedback" role="status"></div>
    <details id="midiOutputList"><summary>MIDI outputs</summary><div></div></details>
  </section>`
}

// Permission is requested only on a user click. A pending permission prompt can
// resolve after the dialog closes, so stop its tracks before returning.
export async function inputCheck(devices, id, signal, exercise) {
  const stream = await devices.getUserMedia({ audio: id ? { deviceId: { exact: id } } : true })
  try {
    if (!signal.aborted && exercise) await exercise(stream)
  } finally {
    for (const track of stream.getTracks()) track.stop()
  }
}

function monitor(ctx, stream, meter, signal) {
  const source = ctx.createMediaStreamSource(stream)
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 1024
  const window = new Float32Array(analyser.fftSize)
  // An unconnected analyser prevents monitoring feedback.
  source.connect(analyser)
  meter.hidden = false
  return new Promise((resolve) => {
    const finish = () => {
      clearInterval(updates)
      clearTimeout(timeout)
      signal.removeEventListener('abort', finish)
      source.disconnect()
      analyser.disconnect()
      meter.hidden = true
      resolve()
    }
    const updates = setInterval(() => {
      analyser.getFloatTimeDomainData(window)
      let peak = 0
      for (const n of window) peak = Math.max(peak, Math.abs(n))
      const db = 20 * Math.log10(peak)
      meter.querySelector('meter').value = Math.max(0, (60 + db) / 60)
      meter.querySelector('span').textContent = db < -60 ? 'Below −60 dBFS' : db.toFixed(1) + ' dBFS'
    }, 60)
    const timeout = setTimeout(finish, 5000)
    signal.addEventListener('abort', finish, { once: true })
    if (signal.aborted) finish()
  })
}

export function attachDeviceTools({ dialog, ctx, opts, enumerate, current, select, reset, devices, access }) {
  const root = dialog.querySelector('#deviceTools')
  const get = (name) => root.querySelector('#' + name)
  const feedback = (message) => {
    get('deviceFeedback').textContent = message
  }
  const browserDevices = navigator.mediaDevices
  const lifetime = new AbortController()
  let refreshTimer,
    version = 0,
    testing,
    routing = false
  const observer = new MutationObserver(() => {
    if (!root.isConnected) dispose()
  })
  function dispose() {
    lifetime.abort()
    observer.disconnect()
    clearTimeout(refreshTimer)
    testing?.abort()
    version++
  }
  observer.observe(dialog, { childList: true })
  dialog.addEventListener('close', dispose, { once: true, signal: lifetime.signal })
  const schedule = () => {
    clearTimeout(refreshTimer)
    refreshTimer = setTimeout(refresh, 200)
  }
  browserDevices?.addEventListener('devicechange', schedule, { signal: lifetime.signal })
  access?.addEventListener('statechange', schedule, { signal: lifetime.signal })
  get('refreshDevices').onclick = refresh
  get('detectAudio').disabled = get('testInput').disabled = !browserDevices?.getUserMedia
  const midiButton = root.querySelector('[data-do="browserMidi"]')
  midiButton.hidden = !!access || !navigator.requestMIDIAccess
  get('midiChannel').innerHTML = opts(
    Object.fromEntries([
      ['0', 'All channels'],
      ...Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)]),
    ]),
    current().channel,
  )

  function display(rows) {
    const groups = deviceGroups(rows, access)
    const state = current()
    const latency = ctx.outputLatency || ctx.baseLatency
    get('audioRates').textContent =
      ctx.sampleRate + ' Hz' + (latency > 0 ? ' · ~' + (latency * 1000).toFixed(1) + ' ms output' : '')
    for (const [key, name] of [
      ['input', 'input'],
      ['output', 'output'],
      ['midi', 'midiInput'],
    ]) {
      const first = key === 'midi' ? 'all' : ''
      const select = get(name)
      if (key === 'output' && routing) continue
      select.innerHTML = opts(
        deviceChoices(groups[key], state[key], first, first ? 'All inputs' : 'System default'),
        state[key],
      )
    }
    get('midiInput').disabled = get('midiChannel').disabled = routing || !access
    get('midiChannel').value = state.channel
    const outs = Array.from(access?.outputs.values() || []).filter((p) => p.state !== 'disconnected')
    get('midiOutputList').hidden = !outs.length
    get('midiOutputList').querySelector('div').textContent = outs
      .map((p, i) => p.name || 'Output ' + (i + 1))
      .join(' · ')
    const summary = [
      groups.input.length + ' audio in',
      groups.output.length + ' out',
      ...(access
        ? [groups.midi.length + ' MIDI in', outs.length + ' out']
        : [navigator.requestMIDIAccess ? 'MIDI not connected' : 'MIDI unavailable']),
    ]
    if (!ctx.setSinkId) summary.push('Use system settings to change output.')
    if (!rows.some((d) => d.kind === 'audioinput' && d.label))
      summary.push('Detect devices requests microphone access to show device names.')
    get('deviceSummary').textContent = summary.join(' · ')
  }
  async function refresh() {
    const token = ++version
    try {
      const rows = await enumerate()
      if (version === token && !lifetime.signal.aborted) display(rows)
    } catch {
      if (version === token) feedback('Device list unavailable. Check permissions and refresh.')
    }
  }
  async function request(check) {
    if (testing) return testing.abort()
    const controller = (testing = new AbortController())
    get('detectAudio').disabled = true
    get('testInput').textContent = 'Stop'
    feedback('Waiting for microphone access…')
    try {
      if (check) await ctx.resume()
      if (controller.signal.aborted) return
      await inputCheck(browserDevices, check ? current().input : '', controller.signal, async (stream) => {
        feedback(check ? 'Checking input level for five seconds. No recording.' : '')
        if (check) await monitor(ctx, stream, get('deviceMicLevel'), controller.signal)
      })
      feedback(controller.signal.aborted ? '' : check ? 'Input check finished.' : 'Device list refreshed.')
    } catch (error) {
      feedback(
        error.name === 'NotAllowedError'
          ? 'Microphone access denied. Check app or browser permissions.'
          : 'Microphone unavailable. Check the selected input and try again.',
      )
    } finally {
      testing = undefined
      get('detectAudio').disabled = false
      get('testInput').textContent = 'Check mic level'
      if (!lifetime.signal.aborted) await refresh()
    }
  }
  get('detectAudio').onclick = () => request(false)
  get('testInput').onclick = () => request(true)

  async function change(name, value) {
    if (routing) return
    routing = true
    testing?.abort()
    for (const id of ['input', 'output', 'midiInput', 'midiChannel', 'resetDevices']) get(id).disabled = true
    try {
      if (name === 'reset') await reset()
      else await select(name, value)
      feedback('')
    } catch (err) {
      feedback(err.message || 'Device unavailable. Choose a different one.')
    } finally {
      routing = false
      get('input').disabled = get('resetDevices').disabled = false
      get('output').disabled = !ctx.setSinkId
      get('midiInput').disabled = get('midiChannel').disabled = !access
      if (!lifetime.signal.aborted) await refresh()
    }
  }
  root.onchange = (event) => {
    event.stopPropagation()
    return change(event.target.id, event.target.value)
  }
  get('resetDevices').onclick = () => change('reset')
  display(devices)
}
