import {
  inputParts,
  methods,
  staffOf,
  patchOf,
  methodOf,
  takeGroup,
  takeNotes,
  suggestion,
} from './take-model.js'
import { track, clip, trackUnits, project } from './music.js'
import { audio, media, wav, renderInstrument } from './sound.js'
import { transcribe } from './transcribe.js'
import { cleanNotes } from './take-clean.js'
import { analyzeTake, cleanTake } from './take-analysis.js'

const get = (id) => document.getElementById(id)
const seconds = (buf) => buf.duration.toFixed(2) + ' s'
const isMidi = (row) => row && !row.c.audioId
const short = (part) => inputParts[part]?.split(' ·')[0] || 'Instrument'
const display = {
  raw: 'Original WAV',
  clean: 'Clean WAV',
  first: 'First MIDI',
  pass: 'New analysis',
  tidy: 'Clean MIDI',
}
const choices = Object.fromEntries(Object.entries(inputParts).filter(([k]) => k !== 'auto'))
function newMidi(row, notes, part, method, role, index, duration) {
  const raw = row.c
  const name = short(part) + ' · ' + display[role]
  const c = {
    ...clip(name, raw.start, duration, takeNotes(notes, duration)),
    takeId: raw.takeId,
    takeRole: role,
    takePart: part,
    takeMethod: method,
  }
  if (!c.notes.length) throw Error('No stable notes found. Try another method or record one clear phrase.')
  const t = track(name, patchOf(part), index, [c])
  t.mute = true
  return t
}
function fullSource(row, buf, bpm) {
  const c = row.c
  if (!buf || c.offline) throw Error('This recording is offline. Relink the original take first.')
  if (c.reversed || c.offset > 0 || Math.abs((c.duration * 60) / bpm - buf.duration) > 0.002)
    throw Error(
      'This take was cut or reversed. Use Audio to MIDI for the edited clip, or restore it before cleaning up.',
    )
}
function outputProject(row, bpm) {
  const p = project(row.t.name)
  p.bpm = bpm
  p.tracks = [{ ...row.t, mute: false, solo: false, clips: [{ ...row.c, start: 0 }] }]
  return p
}
export function createTakeStudio({
  api,
  dialog,
  modal,
  opts,
  btn,
  icon,
  esc,
  edit,
  select,
  state,
  selectClip,
  tabId,
  locked,
  toast,
  activate,
  setPart,
}) {
  let job,
    session,
    preview,
    token = 0
  const selection = () => selectClip()
  function rawOf(c) {
    return takeGroup(state().p, c)?.raw
  }
  function setup(inputs, inputId) {
    const available = rawOf(selection())
    const deviceList = Object.fromEntries([
      ['', 'System default'],
      ...inputs.map((d, i) => [d.deviceId, d.label || 'Input ' + (i + 1)]),
    ])
    const option = (key, title, desc, checked = false) =>
      `<label class="takeChoice"><input type="radio" name="takeMode" value="${key}" ${checked ? 'checked' : ''}><span><b>${title}</b><small>${desc}</small></span></label>`
    modal(
      'Record microphone',
      `<section class="recordSetup takePanel">
     <p>Sing or play from the playhead. Your original WAV always stays on its own track.</p>
     <div class="takeFields"><label>Recording input<select id="micSource">${opts(deviceList, inputId)}</select></label>
     <label>Instrument &amp; score<select id="micPart">${opts(inputParts, 'auto')}</select></label></div>
     <fieldset><legend>What to capture</legend>
       ${option('live', 'Audio + live MIDI', 'Watch notes change as you sing or play a single line.', true)}
       ${option('post', 'Audio + MIDI after recording', 'Analyze a melody, chords or drums when you stop.')}
       ${option('audio', 'Audio only', 'Skip analysis. You can add MIDI from Review take later.')}
     </fieldset>
     <label id="micMethodRow" hidden>Transcription<select id="micMethod">${opts(methods, 'melody')}</select></label>
     <div class="takeNotice">${icon('Mic')}<div><strong>${audio.ensure().sampleRate / 1000} kHz · 16-bit WAV · Monitoring off</strong><small>Use headphones to keep the backing track out. Detection runs locally.</small></div></div>
     <div class="row">${btn('settings', 'Settings2', '', 'Audio settings')}${available ? btn('takeReview', 'History', '', 'Review take') : ''}<div class="push"></div>${btn('startMic', 'Circle', '', 'Start recording', 'startMic')}</div>
   </section>`,
    )
    const all = [...dialog.querySelectorAll('input[name=takeMode]')]
    function sync(changed) {
      const intended = methodOf(get('micPart').value)
      if (changed) {
        get('micMethod').value = intended
        if (intended !== 'melody' && all[0].checked) all[1].checked = true
      }
      get('micMethodRow').hidden = !all[1].checked
      if (all[0].checked && intended === 'drums') get('micPart').value = 'auto'
      if (all[2].checked && intended === 'drums') get('micMethod').value = 'drums'
    }
    get('micPart').onchange = () => sync(true)
    for (const el of all) el.onchange = () => sync(false)
  }
  function options() {
    const mode = dialog.querySelector('input[name=takeMode]:checked').value
    return {
      part: get('micPart').value,
      mode,
      method:
        mode === 'live'
          ? 'melody'
          : mode === 'audio'
            ? methodOf(get('micPart').value)
            : get('micMethod').value,
    }
  }
  function stopPreview() {
    token++
    if (preview) {
      preview.onended = null
      preview.stop()
      preview.disconnect()
      preview = null
    }
    for (const el of dialog.querySelectorAll('.takePlay.on')) {
      el.classList.remove('on')
      el.innerHTML = icon('Play')
    }
  }
  function cancel() {
    stopPreview()
    job?.abort()
    session = null
  }
  dialog.addEventListener('close', () => {
    if (!dialog.open) cancel()
  })
  dialog.addEventListener('cancel', () => {
    if (get('takeReview') || get('takeWork')) cancel()
  })
  function group() {
    if (!session || session.state !== state()) throw Error('Select the recording again.')
    const set = takeGroup(state().p, session.selected)
    if (!set?.raw) throw Error('Select an original microphone take first.')
    return set
  }
  function selectVersion(role) {
    const set = group()
    session.role = role
    const row = set[role]
    if (isMidi(row)) {
      session.part = row.c.takePart
      session.method = row.c.takeMethod
    }
  }
  function begin(c, details, preferred) {
    const raw = rawOf(c)
    if (!raw) throw Error('Select a microphone take. Record one with Mic · Audio + MIDI.')
    stopPreview()
    const set = takeGroup(state().p, c)
    const part = raw.c.takePart === 'auto' || !raw.c.takePart ? raw.c.takeGuess || 'treble' : raw.c.takePart
    session = {
      state: state(),
      selected: c,
      part,
      method: raw.c.takeMethod || methodOf(part),
      role: 'raw',
      source: 'raw',
      details,
      grid: false,
    }
    selectVersion(preferred || (isMidi(set[c.takeRole]) ? c.takeRole : set.first ? 'first' : 'raw'))
  }
  function review() {
    if (audio.playing || audio.preparing) audio.stop()
    begin(selection())
    paint()
  }
  function paint(message = '') {
    stopPreview()
    const set = group(),
      raw = set.raw.c,
      buf = media.get(raw.audioId)
    const { role, method, part, source, details } = session
    const current = isMidi(set[role]) ? set[role] : set.first || set.pass || set.tidy
    const key = current?.c.takeRole
    const hint = set.first?.c.takeGuess || raw.takeGuess || details?.guess
    const version = (row) => {
      const r = row.c.takeRole,
        midi = isMidi(row),
        data = midi ? row.c.notes.length + ' notes · ' + short(row.c.takePart) : 'Stereo · WAV'
      const active = midi && key === r
      return `<div class="takeVersion ${active ? 'active' : ''}">
       ${btn('take:play:' + r, 'Play', 'Preview ' + display[r] + (midi ? ' · first 30 seconds' : ''), '', 'takePlay')}
       ${midi ? `<button data-do="take:pick:${r}" aria-pressed="${active}" title="Select for score and editing">${active ? icon('Check') : ''}${display[r]}</button>` : `<b>${display[r]}</b>`}
       <small>${esc(data)}</small><span class="push"></span>
       ${midi ? btn('take:edit:' + r, 'Piano', 'Edit notes', 'Edit') : set.clean && set.raw.t.clips.length === 1 && set.clean.t.clips.length === 1 ? btn('take:use:' + r, 'Volume2', 'Use this version in the mix', row.t.mute ? 'Use' : 'On', row.t.mute ? '' : 'on') : ''}
       ${btn('take:save:' + r, 'Download', midi ? 'Save this MIDI performance' : 'Save this WAV without mix effects', midi ? 'MID' : 'WAV')}
      </div>`
    }
    const versions = ['first', 'pass', 'tidy'].map((r) => set[r]).filter(Boolean)
    const detected = hint && hint !== 'unknown' && inputParts[hint]
    const desc = detected
      ? 'Possible ' + short(hint).toLowerCase()
      : raw.takeMode === 'audio' && !current
        ? 'Audio only'
        : 'Instrument uncertain'
    modal(
      'Review take',
      `<section id="takeReview" class="takePanel">
    <div class="takeSummary"><div>${icon('AudioLines')}<b>${esc(raw.name)}</b></div><span>${buf ? seconds(buf) + ' · ' + buf.sampleRate / 1000 + ' kHz' : 'Offline'} · ${state().p.bpm} BPM</span></div>
    <canvas id="takeShape" aria-label="Original recording and selected MIDI notes"></canvas>
    <div class="takeSection"><div class="takeTitle">AUDIO <span>Original kept</span><span class="push"></span>${!set.clean ? btn('take:clean', 'WandSparkles', 'Reduce rumble and quiet gaps on a separate track', 'Clean audio', 'takeAccent') : ''}</div>
    ${version(set.raw)}${set.clean ? version(set.clean) : ''}</div>
    <div class="takeSection"><div class="takeTitle">MIDI <span>${versions.length ? 'Editable tracks' : 'No draft yet'}</span><span class="push"></span>${current ? `<label class="takeSnap"><input id="takeGrid" type="checkbox" ${session.grid ? 'checked' : ''}> Snap to grid</label>${btn('take:tidy', 'WandSparkles', 'Tidy short breaks and stray notes on a new track', 'Clean MIDI', 'takeAccent')}` : ''}</div>
    ${versions.map(version).join('') || '<p>Choose a method below to make an editable MIDI track.</p>'}
    </div>
    <div class="takeFields">
     <label>Instrument &amp; score<select id="takePart">${opts(choices, part)}</select></label>
     <label>Transcription<select id="takeMethod">${opts(methods, method)}</select></label>
     ${set.clean ? `<label>Analyze<select id="takeSource">${opts({ raw: 'Original', clean: 'Clean WAV' }, source)}</select></label>` : ''}
    </div>
    <div id="takeTip" class="takeTip">${esc(message || desc + '. ' + (details?.reason || 'Choose the instrument to change notation.'))}</div>
    <div class="row takeBottom">${btn('take:analyze', 'RefreshCw', 'Read the audio again into a new MIDI track', current ? 'Analyze again' : 'Create MIDI')}
    <span class="push"></span>${btn('dismiss', null, 'All versions stay on the timeline', 'Done')}
    ${current ? btn('take:score', 'BookOpen', 'Open the selected notes as notation', part === 'guitar' || part === 'bassTab' ? 'Open tabs' : 'Open score', 'primary') : ''}</div>
   </section>`,
    )
    get('takePart').onchange = (e) => {
      session.part = e.target.value
      session.method = methodOf(session.part)
      get('takeMethod').value = session.method
      const button = dialog.querySelector('[data-do="take:score"]')
      if (button)
        button.innerHTML =
          icon('BookOpen') + (['guitar', 'bassTab'].includes(session.part) ? 'Open tabs' : 'Open score')
      get('takeTip').textContent =
        'Open the score to use this instrument, or analyze again to create a new performance.'
    }
    get('takeMethod').onchange = (e) => {
      session.method = e.target.value
      if (session.method === 'drums') session.part = 'kit'
      else if (session.part === 'kit') session.part = 'treble'
      get('takePart').value = session.part
      const button = dialog.querySelector('[data-do="take:score"]')
      if (button)
        button.innerHTML =
          icon('BookOpen') + (['guitar', 'bassTab'].includes(session.part) ? 'Open tabs' : 'Open score')
      get('takeTip').textContent = 'The transcription method applies when you analyze again.'
    }
    if (get('takeSource'))
      get('takeSource').onchange = (e) => {
        session.source = e.target.value
      }
    if (get('takeGrid'))
      get('takeGrid').onchange = (e) => {
        session.grid = e.target.checked
      }
    drawShape(get('takeShape'), buf, current?.c)
  }

  async function run(title, process) {
    if (job) throw Error('Finish the current take operation first.')
    stopPreview()
    const controller = (job = new AbortController()),
      signal = controller.signal
    const expected = session
    modal(
      title,
      `<div id="takeWork" class="takePanel"><p>The original audio is already in your project. Processing locally…</p>
       <progress value="0" max="1"></progress><div class="row"><span class="push"></span>${btn('dismiss', 'X', 'Keep original', 'Cancel')}</div></div>`,
    )
    const progress = dialog.querySelector('progress')
    const options = {
      signal,
      onProgress: (v) => {
        progress.value = v
      },
    }
    try {
      const message = await process(options)
      signal.throwIfAborted()
      if (session === expected && dialog.open) paint(message)
    } catch (error) {
      if (!signal.aborted && session === expected && dialog.open)
        paint(error.message || 'Analysis failed. The original is still on the timeline.')
    } finally {
      if (job === controller) job = null
    }
  }
  function append(t, label, role, signal) {
    const p = state().p
    signal?.throwIfAborted()
    if (!dialog.open || !session || session.state !== state()) return
    if (p.tracks.length >= 1024 || p.tracks.reduce((n, t) => n + trackUnits(t), trackUnits(t)) > 1500000)
      throw Error('Project limit reached. The original is on the timeline.')
    edit(label, () => p.tracks.push(t), true, true)
    if (role !== 'clean') selectVersion(role)
  }
  async function analyze(options, live = null, initial = false) {
    const set = group(),
      raw = set.raw
    const p = state().p,
      src = set[session.source] || raw,
      buf = media.get(src.c.audioId)
    fullSource(src, buf, p.bpm)
    const duration = src.c.duration
    const method = session.method
    const automatic = initial && raw.c.takePart === 'auto'
    const analysis =
      live || (method === 'melody' || automatic ? await analyzeTake(buf, p.bpm, options) : null)
    options.signal.throwIfAborted()
    if (analysis) session.details = { guess: analysis.guess, reason: analysis.reason }
    const detected = suggestion(analysis)
    let part = automatic ? detected : session.part
    const mode =
      method === 'melody' && automatic && detected === 'kit' && !analysis?.notes?.length ? 'drums' : method
    if (mode === 'drums') part = 'kit'
    else if (part === 'kit') part = 'treble'
    if (automatic && mode === 'harmony' && part === 'treble') part = 'piano'
    const result =
      mode === 'melody' ? analysis : await transcribe(buf, { ...options, mode, bpm: p.bpm, duration })
    options.signal.throwIfAborted()
    const role = set.first ? 'pass' : 'first'
    const t = newMidi(src, result.notes, part, mode, role, p.tracks.length, duration)
    if (automatic && detected !== 'treble') t.clips[0].takeGuess = detected
    append(t, 'Add ' + display[role], role, options.signal)
    session.part = part
    return (
      (initial && !live && raw.c.takeMode === 'live'
        ? 'Live notes were unavailable. Analyzed the saved WAV. '
        : '') +
      (automatic && detected !== 'treble'
        ? 'Possible ' + short(detected).toLowerCase() + '. ' + analysis.reason
        : 'Your original plays in the mix. Unmute a MIDI track to hear it alongside the audio.')
    )
  }
  async function complete(c, liveResult) {
    begin(c)
    await run('Reading your take', async (options) => {
      const live = await liveResult
      options.signal.throwIfAborted()
      return analyze(options, live, true)
    })
  }
  async function clean(options) {
    const set = group(),
      raw = set.raw
    const buf = media.get(raw.c.audioId)
    fullSource(raw, buf, state().p.bpm)
    const { channels } = await cleanTake(buf, options)
    options.signal.throwIfAborted()
    const copy = audio.ensure().createBuffer(channels.length, buf.length, buf.sampleRate)
    channels.forEach((ch, i) => copy.copyToChannel(ch, i))
    const bytes = wav(copy)
    const id = await api.stash(bytes, tabId())
    options.signal.throwIfAborted()
    const name = 'Clean take.wav',
      c = {
        ...clip(name, raw.c.start, raw.c.duration),
        fileName: name,
        offset: 0,
        audioId: id,
        takeRole: 'clean',
        takeId: raw.c.takeId,
        takePart: raw.c.takePart,
      }
    const t = track(name, 'audio', state().p.tracks.length, [c])
    t.volume = raw.t.volume
    t.mute = true
    media.set(id, copy)
    try {
      append(t, 'Clean microphone recording', 'clean', options.signal)
    } catch (e) {
      media.delete(id)
      throw e
    }
    return 'Reduced low rumble and noise in quiet gaps. Preview both WAVs, then choose Use to switch.'
  }
  function tidy() {
    const set = group(),
      row = set[session.role] || set.first
    if (!isMidi(row)) throw Error('Select a MIDI version first.')
    const p = state().p
    const notes = cleanNotes(row.c.notes, {
      bpm: p.bpm,
      grid: session.grid ? state().grid : 0,
      duration: row.c.duration,
      mode: row.c.takeMethod,
    })
    const t = newMidi(row, notes, row.c.takePart, row.c.takeMethod, 'tidy', p.tracks.length, row.c.duration)
    append(t, 'Clean recorded MIDI', 'tidy')
    paint(
      'Created a new track. The first MIDI take is unchanged.' +
        (session.grid ? ' Nearby notes were nudged toward the grid.' : ''),
    )
  }
  function jump(row, score) {
    if (!isMidi(row)) throw Error('Select a MIDI version.')
    const part = session.part
    if (score && row.c.takePart !== part)
      edit('Change take notation', () => {
        row.c.takePart = part
      })
    select(row.i, row.j)
    dialog.close()
    if (score) {
      setPart(state(), staffOf(part))
      state().score.scope = 'clip'
      state().score.page = 0
      state().score.split = false
    }
    activate(score ? 'Score' : 'Clip')
    get('arrange').revealTrack?.(row.i, row.j)
    cancel()
  }
  async function play(row, role) {
    const button = dialog.querySelector(`[data-do="take:play:${role}"]`)
    const stop = button?.classList.contains('on')
    stopPreview()
    if (stop) return
    const check = token,
      ctx = audio.ensure()
    await ctx.resume()
    if (token !== check || !dialog.open) return
    button?.classList.add('on')
    if (button) button.innerHTML = icon('Square')
    try {
      const midi = isMidi(row),
        p = state().p
      const buffer = midi
        ? await renderInstrument(
            { ...row.t, clips: [row.c] },
            p.bpm,
            ctx.sampleRate,
            row.c.start,
            Math.max(10, Math.ceil(ctx.sampleRate * Math.min(30, (row.c.duration * 60) / p.bpm + 0.25))),
          )
        : media.get(row.c.audioId)
      if (token !== check || !dialog.open) return
      if (!buffer) throw Error('Recording is offline.')
      const source = (preview = ctx.createBufferSource()),
        gain = ctx.createGain()
      source.buffer = buffer
      gain.gain.value = midi ? 0.25 : 0.8
      source.connect(gain).connect(ctx.destination)
      source.onended = () => {
        if (preview === source) stopPreview()
      }
      source.start()
    } catch (e) {
      if (check === token) stopPreview()
      throw e
    }
  }
  async function action(op, key) {
    const set = group()
    const row = set[key]
    if (op === 'play') return play(row, key)
    stopPreview()
    if (op === 'pick') {
      selectVersion(key)
      return paint()
    }
    if (op === 'clean') return locked(() => run('Cleaning audio', clean))
    if (op === 'tidy') return tidy()
    if (op === 'analyze') return locked(() => run('Analyzing performance', (options) => analyze(options)))
    if (op === 'score') return jump(set[session.role], true)
    if (op === 'edit') return jump(row, false)
    if (op === 'save')
      return locked(async () => {
        const midi = isMidi(row)
        let saved
        if (midi) saved = await api.midi(outputProject(row, state().p.bpm))
        else {
          const bytes = await api.load(row.c.audioId)
          if (
            !bytes ||
            String.fromCharCode(...bytes.slice(0, 4)) !== 'RIFF' ||
            String.fromCharCode(...bytes.slice(8, 12)) !== 'WAVE'
          )
            throw Error('The original WAV is unavailable.')
          saved = await api.render(display[key], bytes)
        }
        if (saved && get('takeTip')) get('takeTip').textContent = 'Saved ' + display[key] + '.'
      })
    if (op === 'use' && set.clean && [set.raw, set.clean].includes(row)) {
      if (set.raw.t === set.clean.t || [set.raw, set.clean].some((r) => r.t.clips.length !== 1))
        throw Error('Use the track mute controls to compare these clips.')
      edit('Listen to ' + display[key], () => {
        set.raw.t.mute = key !== 'raw'
        set.clean.t.mute = key !== 'clean'
      })
      paint('The mix now uses the ' + display[key].toLowerCase() + '.')
    }
  }
  return { setup, options, review, complete, action, cancel }
}

// Read a fixed number of samples per pixel, even on a long recording.
function drawShape(canvas, buf, clip) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  if (!buf || w < 1 || h < 1) return
  const dpr = Math.min(2, devicePixelRatio || 1)
  canvas.width = w * dpr
  canvas.height = h * dpr
  const ctx = canvas.getContext('2d')
  ctx.scale(dpr, dpr)
  const mid = clip ? h * 0.3 : h / 2
  const data = buf.getChannelData(0)
  const style = getComputedStyle(canvas)
  const color = (key) => style.getPropertyValue(key).trim()
  ctx.fillStyle = color('--blue')
  for (let x = 0; x < w; x += 2) {
    let peak = 0
    for (let k = 0; k < 48; k++) {
      const idx = Math.floor(((x + k / 24) * data.length) / w)
      if (idx < data.length) peak = Math.max(peak, Math.abs(data[idx]))
    }
    const amp = Math.max(0.6, Math.sqrt(peak) * (mid - 4))
    ctx.fillRect(x, mid - amp, 1.45, amp * 2)
  }
  if (!clip) return
  let lo = 127,
    hi = 0
  for (const n of clip.notes) {
    lo = Math.min(lo, n.pitch)
    hi = Math.max(hi, n.pitch)
  }
  ctx.fillStyle = color('--green')
  for (const n of clip.notes) {
    const x = (n.start * w) / clip.duration,
      width = (n.duration * w) / clip.duration
    const y = h - 9 - ((n.pitch - lo) * (h * 0.32 - 6)) / Math.max(1, hi - lo)
    ctx.fillRect(x, y, Math.max(1, width - 1), 4)
  }
}
