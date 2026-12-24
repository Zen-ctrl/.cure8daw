import {
  inputParts,
  methods,
  staffOf,
  patchOf,
  methodOf,
  midiVersions,
  sketchAudio,
  sketchMidi,
  takeGroup,
  takeNotes,
  suggestion,
} from './take-model.js'
import { track, clip, trackUnits, project, keys, pitchName, instruments } from './music.js'
import { performancePlan, playedNotes } from './take-performance.js'
import { auditionVoice } from './take-player.js'
import { audio, media, encodeMix, renderInstrument } from './sound.js'
import { transcribe } from './transcribe.js'
import { cleanNotes } from './take-clean.js'
import { analyzeTake, cleanTake } from './take-analysis.js'
import { pitchOptions } from './take-pitch.js'
import { correctMelody } from './take-correction.js'
import { interpretVoice, sketchTrack, sketchTypes, sketchLabels } from './voice-studio.js'
import { sketchSeconds } from './voice-limits.js'

const get = (id) => document.getElementById(id)
const seconds = (buf) => buf.duration.toFixed(2) + ' s'
const isMidi = (row) => row && !row.c.audioId
const short = (part) => inputParts[part]?.split(' ·')[0] || 'Instrument'
const display = {
  ...sketchLabels,
  raw: 'Original WAV',
  clean: 'Clean WAV',
  first: 'First MIDI',
  played: 'Voice instrument',
  corrected: 'AI correction',
  pass: 'New analysis',
  tidy: 'Clean MIDI',
}
const choices = Object.fromEntries(Object.entries(inputParts).filter(([k]) => k !== 'auto'))
function newMidi(row, notes, part, method, role, index, duration, patch = patchOf(part)) {
  const raw = row.c
  const name = (role === 'played' ? instruments[patch] : short(part)) + ' · ' + display[role]
  const c = {
    ...clip(name, raw.start, duration, takeNotes(notes, duration)),
    takeId: raw.takeId,
    takeRole: role,
    takePart: part,
    takeMethod: method,
  }
  if (!c.notes.length) throw Error('No stable notes found. Try another method or record one clear phrase.')
  const t = track(name, patch, index, [c])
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
  nextLayer,
  correctionModel = () => null,
  correctAsk,
}) {
  let job,
    correction,
    setupModel,
    session,
    preview,
    token = 0
  const selection = () => selectClip()
  function rawOf(c) {
    return takeGroup(state().p, c)?.raw
  }
  let ports = [],
    outputs = [],
    trial
  function stopAudition() {
    trial?.stop()
    trial = null
  }
  function audition(sourceStream) {
    if (trial) return stopAudition()
    const settings = options()
    if (!settings.performance) return
    const button = get('voiceTry'),
      message = get('voiceFeedback')
    button.textContent = 'Stop preview'
    button.classList.add('on')
    message.textContent = 'Opening microphone…'
    const observer = new MutationObserver(() => {
      if (!button.isConnected || !dialog.open) stopAudition()
    })
    observer.observe(dialog, { childList: true, attributes: true, attributeFilter: ['open'] })
    let lastText = ''
    trial = auditionVoice(
      audio.ensure(),
      get('micSource').value,
      state().p.bpm,
      settings,
      (event) => {
        if (event.stopped) {
          observer.disconnect()
          button.textContent = 'Try live'
          button.classList.remove('on')
          message.textContent = event.reason || 'Preview stopped. Nothing recorded.'
          trial = null
          return
        }
        const text =
          event.warning ||
          (event.note
            ? pitchName(event.pitch) + ' → ' + event.note.pitches.map(pitchName).join('  ·  ')
            : 'Listening… Sing a note.')
        if (text !== lastText) message.textContent = lastText = text
      },
      sourceStream,
    )
  }
  function instrumentFields() {
    const p = state().p
    const devices = Object.fromEntries([
      ['off', 'Off'],
      ...outputs.map((port, i) => ['out' + i, port.name || 'Output ' + (i + 1)]),
    ])
    const channels = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [i + 1, 'Channel ' + (i + 1)]))
    return `<div id="voiceInstrument">
      <div class="voiceHeader"><label><input type="checkbox" id="voiceEnabled"> Play an instrument with your voice</label>
      <span>${esc(keys[p.root] + ' ' + p.scale)}</span></div>
      <div id="voiceControls" hidden>
        <div class="takeFields">
          <label>Sound<select id="voicePatch">${opts({ lead: 'Lead', piano: 'Piano', pad: 'Pad', bass: 'Bass' }, 'lead')}</select></label>
          <label>Notes<select id="voiceMode">${opts({ single: 'As sung', scale: 'Snap to key', triad: 'Triads in key', bassTriad: 'Triad + bass', seventh: 'Sevenths in key' }, 'single')}</select></label>
          <label>Octave<select id="voiceOctave">${opts({ m2: '−2', m1: '−1', same: 'Same', p1: '+1', p2: '+2' }, 'same')}</select></label>
        </div>
        <div class="voicePlay"><button type="button" id="voiceTry">Try live</button>
          <span id="voiceFeedback">Use headphones. Preview plays without recording.</span>
        </div>
        <details><summary>Expression &amp; MIDI output</summary>
          <div class="takeFields voiceRouting">
            <label>Live tuning<select id="voiceBend">${opts({ off: 'Centered', smooth: 'Gentle bend', free: 'Follow pitch' }, 'off')}</select></label>
            <label>MIDI bend range<select id="voiceRange">${opts({ 1: '±1 semitone', 2: '±2 semitones', 12: '±12 semitones' }, 2)}</select></label>
            <label>MIDI out<select id="voiceOutput">${opts(devices, 'off')}</select></label>
            <label>Send on<select id="voiceChannel">${opts(channels, 1)}</select></label>
          </div>
          <div class="voiceChecks">
            <label><input type="checkbox" id="voiceFixed"> Fix register at C4</label>
            <label><input type="checkbox" id="voiceDynamics"> Level → CC11</label>
            <label><input type="checkbox" id="voiceMute"> Mute local sound</label>
          </div>
          <small>Use a dedicated channel and match the instrument’s bend range. Bends and expression are live only. MIDI clips keep notes, timing and velocity.</small>
        </details>
      </div>
    </div>`
  }
  function playSettings() {
    if (get('voiceInstrument').hidden || !get('voiceEnabled').checked) return {}
    const output = outputs[get('voiceOutput').selectedIndex - 1]
    if (output?.state === 'disconnected') throw Error('Reconnect the MIDI output or select Off.')
    const performance = performancePlan(state().p, {
      patch: get('voicePatch').value,
      mode: get('voiceMode').value,
      octave: get('voiceOctave').selectedIndex - 2,
      fixed: get('voiceFixed').checked,
      bend: get('voiceBend').value,
      range: Number(get('voiceRange').value),
      channel: Number(get('voiceChannel').value),
      dynamics: !!output && get('voiceDynamics').checked,
    })
    return { performance, output, monitor: !output || !get('voiceMute').checked }
  }
  function pitchFields(settings) {
    const { response, gateDb, voice } = pitchOptions(settings)
    return `<details class="takePitchSettings" id="micTracking">
      <summary>Pitch tracking</summary>
      <div class="takeFields">
        <label>Response<select id="micResponse">${opts({ balanced: 'Balanced', fast: 'Fast runs', steady: 'Steady · vibrato' }, response)}</select></label>
        <label>Note range<select id="micRange">${opts({ wide: 'Full range', voice: 'Voice · D2–C6' }, voice ? 'voice' : 'wide')}</select></label>
        <label>Noise gate<select id="micGate">${opts({ '-66': 'Quiet · −66 dB', '-55': 'Normal · −55 dB', '-42': 'Room · −42 dB', '-32': 'Loud · −32 dB' }, gateDb)}</select></label>
      </div><small>Use Voice to reject low hum. Raise the gate for background noise or lower it for soft notes. Only MIDI is affected.</small>
    </details>`
  }
  function readPitch() {
    return pitchOptions({
      response: get('micResponse').value,
      voice: get('micRange').value === 'voice',
      gateDb: Number(get('micGate').value),
    })
  }
  const provider = () => (correctAsk && correctionModel()) || null
  function correctionNotice(model) {
    return model
      ? `Checks First MIDI with ${esc(model)} using short pitch sequences, note lengths and the project key. Audio stays on your computer.`
      : 'Choose an assistant model in Settings to use AI correction.'
  }
  function sketchFields(prefix, kind, selected) {
    return `<div id="${prefix}SketchFields" class="sketchFields">
      <div class="takeFields">
        <label>Performance<select id="${prefix}SketchKind">${opts(sketchTypes, kind)}</select></label>
        <label>Beat sensitivity<select id="${prefix}Sensitivity">${opts({ 0.7: 'Fewer hits', 1: 'Balanced', 1.5: 'More hits' }, '1')}</select></label>
        <label class="takeSnap"><input type="checkbox" id="${prefix}BeatGrid"> Snap beats</label>
      </div>
      <small id="${prefix}SketchHint"></small>
      ${selected ? btn('take:split', 'AudioLines', 'Create new muted parts from the original WAV', 'Create parts', 'takeAccent') : ''}
    </div>`
  }
  function wireSketch(prefix) {
    const kind = get(prefix + 'SketchKind')
    const update = () => {
      const line = ['lead', 'harmony'].includes(kind.value)
      for (const id of ['Sensitivity', 'BeatGrid']) get(prefix + id).closest('label').hidden = line
      const text = {
        mix: 'Hum and make mouth beats. Get pitched and percussion WAVs plus separate MIDI tracks.',
        ensemble:
          'For layered recordings. The higher notes become melody and the lower notes become harmony. Some sounds may bleed through.',
        beats: 'Try boom, pf and ts for kick, snare and hi-hat. Each detected sound gets its own MIDI track.',
        lead: 'Sing one melody. Keep its WAV and add an editable lead part.',
        harmony: 'Sing one harmony line. Only the notes you sing are added to the harmony track.',
      }
      const seconds = sketchSeconds(audio.ensure().sampleRate)
      get(prefix + 'SketchHint').textContent =
        text[kind.value] + (seconds === 300 ? ' Up to 5 minutes.' : ' Up to ' + seconds + ' seconds.')
    }
    kind.onchange = update
    update()
  }
  function readSketch(prefix) {
    return {
      kind: get(prefix + 'SketchKind').value,
      sensitivity: Number(get(prefix + 'Sensitivity').value),
      grid: get(prefix + 'BeatGrid').checked ? state().grid : 0,
    }
  }
  let layerStart
  function setup(inputs, inputId, midiInputs = [], midiOutputs = [], layer) {
    stopAudition()
    cancelCorrection()
    layerStart = layer?.start
    setupModel = provider()
    outputs = midiOutputs.filter((port) => port.state !== 'disconnected')
    const available = rawOf(selection())
    ports = midiInputs.filter((port) => port.state !== 'disconnected')
    const sources = Object.fromEntries([
      ['internal', 'CURE8 · microphone'],
      ...ports.map((port, i) => ['port' + i, port.name || 'MIDI input ' + (i + 1)]),
    ])
    const deviceList = Object.fromEntries([
      ['', 'System default'],
      ...inputs.map((d, i) => [d.deviceId, d.label || 'Input ' + (i + 1)]),
    ])
    const option = (key, title, desc, checked = false) =>
      `<label class="takeChoice"><input type="radio" name="takeMode" value="${key}" ${checked ? 'checked' : ''}><span><b>${title}</b><small>${desc}</small></span></label>`
    modal(
      'Record microphone',
      `<section class="recordSetup takePanel">
     ${btn('trace', 'AudioLines', 'Edit a short recording before adding MIDI', 'Trace · Pitch to MIDI')}
     <p>${layer ? 'Layer a new take from bar ' + (1 + layer.start / 4).toFixed(2) + '. Record or import to align with the previous part.' : 'Sing, play or import a recording at the playhead. Your original stays on its own track.'}</p>
     <div class="takeFields"><label>Recording input<select id="micSource">${opts(deviceList, inputId)}</select></label>
     <label>Instrument &amp; score<select id="micPart">${opts(inputParts, 'auto')}</select></label></div>
     <fieldset><legend>What to capture</legend>
       ${option('live', 'Audio + live MIDI', 'Watch notes change as you sing or play a single line.', true)}
       ${option('post', 'Audio + MIDI after recording', 'Analyze a melody, chords or drums when you stop.')}
       ${option('audio', 'Audio only', 'Skip analysis. You can add MIDI from Review take later.')}
       ${option('sketch', 'Voice sketch', 'Split beatboxing and humming into audio and MIDI parts.')}
     </fieldset>
     ${sketchFields('mic', layer?.part || 'mix', false)}
     <label id="micMethodRow" hidden>Transcription<select id="micMethod">${opts(methods, 'melody')}</select></label>
     <div id="micNotesRow"><label>Note source<select id="micNotes">${opts(sources, 'internal')}</select></label>
     <small id="micNotesHint"></small></div>
     ${instrumentFields()}
     <div class="takeCorrection" id="micDenoiseRow">
       <label><input type="checkbox" id="micDenoise" aria-describedby="micDenoiseInfo"> Noise reduction</label>
       <small id="micDenoiseInfo">Reduce rumble and quiet background noise on a separate WAV.</small>
     </div>
     <div class="takeCorrection" id="micCorrectionRow">
       <label><input type="checkbox" id="micCorrection" aria-describedby="micCorrectionInfo" ${setupModel ? '' : 'disabled'}> AI correction after recording</label>
       <small id="micCorrectionInfo">${correctionNotice(setupModel)}</small>
     </div>
     ${pitchFields()}
     <div class="takeNotice">${icon('Mic')}<div><strong>${audio.ensure().sampleRate / 1000} kHz · 16-bit WAV · Mic passthrough off</strong><small>Use headphones to keep the backing track out. Detection runs locally.</small></div></div>
     <div class="row">${btn('settings', 'Settings2', '', 'Audio settings')}${available ? btn('takeReview', 'History', '', 'Review take') : ''}<div class="push"></div>${btn('takeImport', 'FolderOpen', 'Analyze an audio file using these settings', 'Import voice', 'takeAccent')}${btn('startMic', 'Circle', '', 'Start recording', 'startMic')}</div>
   </section>`,
    )
    const all = [...dialog.querySelectorAll('input[name=takeMode]')]
    wireSketch('mic')
    if (layer) all[3].checked = true
    get('voiceTry').onclick = () => {
      try {
        audition()
      } catch (error) {
        get('voiceFeedback').textContent = error.message
      }
    }
    dialog.querySelector('.recordSetup').addEventListener('change', stopAudition, true)
    get('voiceEnabled').onchange = () => {
      get('voiceControls').hidden = !get('voiceEnabled').checked
      if (get('voiceEnabled').checked && get('micPart').value === 'auto') {
        get('micPart').value = 'voice'
        sync(true)
      }
    }
    get('voiceBend').onchange = get('voiceOutput').onchange = () => {
      const off = get('voiceOutput').value === 'off'
      get('voiceRange').disabled = off || get('voiceBend').value === 'off'
      for (const key of ['voiceChannel', 'voiceDynamics', 'voiceMute']) get(key).disabled = off
      if (off) get('voiceDynamics').checked = get('voiceMute').checked = false
    }
    get('voiceOutput').onchange()
    function sync(changed) {
      const sketch = all[3].checked
      get('micSketchFields').hidden = !sketch
      get('micDenoiseRow').hidden = get('micPart').closest('label').hidden = sketch
      const intended = methodOf(get('micPart').value)
      const external = all[0].checked && get('micNotes').value !== 'internal'
      if (changed) {
        get('micMethod').value = intended
        get('micRange').value = get('micPart').value === 'voice' ? 'voice' : 'wide'
        if (
          intended !== 'melody' &&
          all[0].checked &&
          !external &&
          !(intended === 'harmony' && get('voiceEnabled').checked)
        )
          all[1].checked = true
      }
      get('micMethodRow').hidden = !all[1].checked
      get('micNotesRow').hidden = !all[0].checked
      get('voiceInstrument').hidden = !all[0].checked || external
      const importButton = dialog.querySelector('[data-do="takeImport"]')
      importButton.disabled = external
      importButton.title = external
        ? 'Choose CURE8 tracking to import a file.'
        : 'Import a recording with these settings'
      get('micCorrectionRow').hidden =
        sketch || external || all[2].checked || (all[1].checked && get('micMethod').value !== 'melody')
      if (get('micCorrectionRow').hidden) get('micCorrection').checked = false
      get('micNotesHint').textContent = external
        ? 'Record notes from this MIDI input alongside the original WAV. Both apps need shared mic access.'
        : ports.length
          ? 'Choose a virtual MIDI port to use another pitch tracker.'
          : 'To use a virtual MIDI port, open its app and reopen Mic.'
      get('micTracking').hidden =
        sketch || external || all[2].checked || (all[1].checked && get('micMethod').value !== 'melody')
      if (all[0].checked && intended === 'drums' && !external) get('micPart').value = 'auto'
      if (all[2].checked && intended === 'drums') get('micMethod').value = 'drums'
    }
    get('micPart').onchange = () => sync(true)
    get('micNotes').onchange = get('micMethod').onchange = () => sync(false)
    for (const el of all) el.onchange = () => sync(false)
    sync(false)
  }
  function options() {
    const mode = dialog.querySelector('input[name=takeMode]:checked').value
    if (mode === 'sketch') {
      const sketch = readSketch('mic')
      const part = sketch.kind === 'beats' ? 'kit' : 'voice'
      return { mode: 'post', sketch, layerStart, part, method: methodOf(part) }
    }
    const port = mode === 'live' ? ports[get('micNotes').selectedIndex - 1] : undefined
    if (port?.state === 'disconnected') throw Error('Reconnect the MIDI input or choose CURE8 tracking.')
    return {
      port,
      layerStart,
      denoise: get('micDenoise').checked,
      correction: !get('micCorrectionRow').hidden && get('micCorrection').checked ? setupModel : null,
      ...playSettings(),
      pitch: get('micTracking').hidden ? undefined : readPitch(),
      part: get('micPart').value,
      mode,
      method: port
        ? methodOf(get('micPart').value)
        : mode === 'live'
          ? 'melody'
          : mode === 'audio'
            ? methodOf(get('micPart').value)
            : get('micMethod').value,
    }
  }
  function playState(button, active) {
    button.classList.toggle('on', active)
    button.setAttribute('aria-pressed', String(active))
    const pair = button.dataset.do === 'take:play:pair'
    button.innerHTML =
      icon(active ? 'Square' : 'Play') + (pair ? (active ? 'Stop both' : 'Play together') : '')
  }
  function stopPreview() {
    token++
    for (const source of preview || []) {
      source.onended = null
      source.stop()
      source.disconnect()
    }
    preview = null
    for (const el of dialog.querySelectorAll('.takePlay.on')) playState(el, false)
  }
  function cancel() {
    stopAudition()
    stopPreview()
    cancelCorrection()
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
      // A chord performance is generated from one sung melody. Reanalyze
      // that original input as a melody even when viewing the chords.
      session.method = role === 'played' ? 'melody' : row.c.takeMethod
    }
  }
  function begin(c, details, preferred) {
    const raw = rawOf(c)
    if (!raw) throw Error('Select a microphone take. Record one with Mic · Audio + MIDI.')
    stopPreview()
    cancelCorrection()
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
      pitch: pitchOptions({ voice: part === 'voice' }),
      grid: false,
    }
    const fallback = midiVersions.find((role) => isMidi(set[role]))
    selectVersion(preferred || (isMidi(set[c.takeRole]) ? c.takeRole : fallback || 'raw'))
  }
  function review() {
    if (audio.playing || audio.preparing) audio.stop()
    begin(selection())
    paint()
  }
  function paint(message = '', keepPreview = false) {
    const playing = keepPreview && dialog.querySelector('.takePlay.on')?.dataset.do
    if (!playing) stopPreview()
    const set = group(),
      raw = set.raw.c,
      buf = media.get(raw.audioId)
    const { role, method, part, source, details } = session
    const versions = midiVersions.map((r) => set[r]).filter(Boolean)
    const current = isMidi(set[role]) ? set[role] : versions[0]
    const key = current?.c.takeRole
    const hint = set.first?.c.takeGuess || raw.takeGuess || details?.guess
    const version = (row) => {
      const r = row.c.takeRole,
        midi = isMidi(row),
        sound = r === 'played' ? instruments[row.t.instrument] : short(row.c.takePart),
        data = midi
          ? row.c.notes.length + ' notes · ' + sound
          : r === 'raw' && buf?.numberOfChannels === 1
            ? 'Mono · WAV'
            : 'Stereo · WAV'
      const active = midi && key === r
      return `<div class="takeVersion ${active ? 'active' : ''}">
       ${btn('take:play:' + r, 'Play', 'Preview ' + display[r] + (midi ? ' · first 30 seconds' : ''), '', 'takePlay')}
       ${midi ? `<button data-do="take:pick:${r}" aria-pressed="${active}" title="Select for score and editing">${active ? icon('Check') : ''}${display[r]}</button>` : `<b>${display[r]}</b>`}
       <small>${esc(data)}</small><span class="push"></span>
       ${midi ? btn('take:edit:' + r, 'Piano', 'Edit notes', 'Edit') : !sketchAudio.includes(r) && set.clean && set.raw.t.clips.length === 1 && set.clean.t.clips.length === 1 ? btn('take:use:' + r, 'Volume2', 'Use this version in the mix', row.t.mute ? 'Use' : 'On', row.t.mute ? '' : 'on') : ''}
       ${btn('take:save:' + r, 'Download', midi ? 'Save this MIDI performance' : 'Save this WAV without mix effects', midi ? 'MID' : 'WAV')}
      </div>`
    }
    session.model = provider()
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
    ${current && buf ? `<div class="takeCompare">${btn('take:play:pair', 'Play', 'Preview both from their clip starts for up to 30 seconds', 'Play together', 'takePlay')}<span>Original WAV + ${display[key]}</span></div>` : ''}
    <div class="takeSection"><div class="takeTitle">AUDIO <span>Original kept</span><span class="push"></span>${!set.clean ? btn('take:clean', 'WandSparkles', 'Reduce rumble and quiet gaps on a separate track', 'Clean audio', 'takeAccent') : ''}</div>
    ${version(set.raw)}${set.clean ? version(set.clean) : ''}${sketchAudio.map((r) => (set[r] ? version(set[r]) : '')).join('')}</div>
    <div class="sketchStrip">
      ${btn('take:sketch', 'AudioLines', 'Analyze the original recording', 'Voice sketch', 'takeAccent')}
      <span class="push"></span><span>Layer from start</span>
      ${btn('take:layer:beats', null, 'Add a beatbox take', 'Beats')}
      ${btn('take:layer:lead', null, 'Add a melody take', 'Melody')}
      ${btn('take:layer:harmony', null, 'Sing a second line from the same start', 'Harmony')}
    </div>
    <div id="reviewSketch" hidden>${sketchFields('review', session.sketch?.kind || 'mix', true)}</div>
    ${
      [...sketchAudio, ...sketchMidi].some((r) => set[r])
        ? `<div class="sketchStrip">
      ${btn('take:mix:raw', 'Volume2', 'Hear the original on the timeline', 'Original')}
      ${sketchAudio.every((r) => set[r]) ? btn('take:mix:audio', 'AudioLines', 'Use the separated audio tracks', 'Audio parts') : ''}
      ${sketchMidi.some((r) => set[r]) ? btn('take:mix:midi', 'Piano', 'Use the sketch MIDI tracks', 'MIDI parts') : ''}
      <small>Switch this take in the mix</small></div>`
        : ''
    }
    <div id="sketchStatus" role="status">${esc(session.sketchStatus || '')}</div>
    <div class="takeSection"><div class="takeTitle">MIDI <span>${versions.length ? 'Editable tracks' : 'No draft yet'}</span><span class="push"></span>${current ? `<label class="takeSnap"><input id="takeGrid" type="checkbox" ${session.grid ? 'checked' : ''}> Snap to grid</label>${btn('take:tidy', 'WandSparkles', 'Tidy short breaks and stray notes on a new track', 'Clean MIDI', 'takeAccent')}` : ''}</div>
    ${versions.map(version).join('') || '<p>Choose a method below to make an editable MIDI track.</p>'}
    ${canCorrect(set) || set.corrected ? '<div class="takeCorrection" id="takeCorrection"></div>' : ''}
    </div>
    <div class="takeFields">
     <label>Instrument &amp; score<select id="takePart">${opts(choices, part)}</select></label>
     <label>Transcription<select id="takeMethod">${opts(methods, method)}</select></label>
     ${set.clean ? `<label>Analyze<select id="takeSource">${opts({ raw: 'Original', clean: 'Clean WAV' }, source)}</select></label>` : ''}
    </div>
    ${pitchFields(session.pitch)}
    <div id="takeTip" class="takeTip">${esc(message || desc + '. ' + (details?.reason || 'Choose the instrument to change notation.'))}</div>
    <div class="row takeBottom">${btn('take:analyze', 'RefreshCw', 'Read the audio again into a new MIDI track', current ? 'Analyze again' : 'Create MIDI')}
    <span class="push"></span>${btn('dismiss', null, 'All versions stay on the timeline', 'Done')}
    ${current ? btn('take:score', 'BookOpen', 'Open the selected notes as notation', part === 'guitar' || part === 'bassTab' ? 'Open tabs' : 'Open score', 'primary') : ''}</div>
   </section>`,
    )
    wireSketch('review')
    const syncPitch = () => {
      get('micTracking').hidden = session.method !== 'melody'
      session.pitch = readPitch()
    }
    get('micTracking').onchange = syncPitch
    syncPitch()
    get('takePart').onchange = (e) => {
      session.part = e.target.value
      session.method = methodOf(session.part)
      get('micRange').value = session.part === 'voice' ? 'voice' : 'wide'
      syncPitch()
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
      syncPitch()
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
    paintCorrection()
    if (playing) {
      const button = dialog.querySelector(`[data-do="${playing}"]`)
      if (button) playState(button, true)
    }
  }

  function canCorrect({ first, corrected }) {
    return !corrected && first?.c.takeMethod === 'melody' && !first.c.takeExternal && first.c.notes.length
  }
  function paintCorrection() {
    const panel = get('takeCorrection')
    if (!panel || !session) return
    const done = !!takeGroup(state().p, session.selected)?.corrected
    const message =
      session.correctionStatus || (done ? 'Compare AI correction with First MIDI before using it.' : '')
    const action = done
      ? ''
      : correction
        ? btn('take:cancelCorrection', 'X', 'Stop AI correction', 'Cancel')
        : btn(
            'take:correct',
            'WandSparkles',
            'Check First MIDI for pitch errors',
            'AI correction',
            'takeAccent',
          )
    panel.innerHTML = `<div>${done || correction ? '' : '<small>' + correctionNotice(session.model) + '</small>'}
      <small role="status" id="takeCorrectionStatus">${esc(message)}</small></div>${action}`
    const start = panel.querySelector('[data-do="take:correct"]')
    if (start) start.disabled = !session.model
  }
  function cancelCorrection() {
    if (!correction) return
    correction.abort()
    correction = null
    if (session) session.correctionStatus = 'AI correction cancelled. All saved takes are unchanged.'
  }
  // This request runs only after local processing has ended. Keep the review
  // usable while awaiting the model and discard replies for a stale selection.
  async function correct(model) {
    if (correction || job || !session || !dialog.open || !get('takeCorrection')) return
    const set = group()
    if (!canCorrect(set)) return
    const expected = session,
      p = state().p,
      tab = tabId(),
      first = set.first
    const { bpm, root, scale } = p
    const { start, duration, takePart } = first.c
    const notes = first.c.notes.map((n) => ({ ...n }))
    const controller = (correction = new AbortController())
    const { signal } = controller
    const panel = get('takeCorrection')
    const current = () =>
      !signal.aborted &&
      session === expected &&
      dialog.open &&
      get('takeCorrection') === panel &&
      state() === expected.state &&
      tabId() === tab &&
      state().p === p &&
      selection() === expected.selected
    function check() {
      signal.throwIfAborted()
      const latest = takeGroup(p, expected.selected)
      if (
        !current() ||
        p.bpm !== bpm ||
        p.root !== root ||
        p.scale !== scale ||
        first.c.start !== start ||
        first.c.duration !== duration ||
        latest?.first?.c !== first.c ||
        latest?.raw?.c !== set.raw.c ||
        latest?.corrected
      )
        throw Error('The take changed. Reopen it to retry.')
      if (!model || provider() !== model)
        throw Error('The assistant model changed. Reopen the take to retry.')
    }
    try {
      check()
      session.correctionStatus = 'Checking First MIDI with ' + model + '…'
      paintCorrection()
      const result = await correctMelody(notes, {
        bpm,
        root,
        scale,
        signal,
        ask: (payload) => {
          check()
          return correctAsk(payload, signal)
        },
      })
      check()
      if (
        first.c.notes.length !== notes.length ||
        notes.some((n, i) => {
          const other = first.c.notes[i]
          return (
            n.pitch !== other.pitch ||
            n.start !== other.start ||
            n.duration !== other.duration ||
            n.velocity !== other.velocity
          )
        })
      )
        throw Error('First MIDI changed. Reopen the take to retry.')
      if (!result.changes) {
        session.correctionStatus = 'No changes suggested. First MIDI is unchanged.'
        return
      }
      const t = newMidi(
        first,
        result.notes,
        takePart,
        'melody',
        'corrected',
        p.tracks.length,
        duration,
        first.t.instrument,
      )
      append(t, 'AI correction · First MIDI', 'corrected', signal)
      session.correctionStatus =
        result.changes +
        (result.changes === 1 ? ' change' : ' changes') +
        ' on a new muted track. Compare with First MIDI.'
      paint('', true)
    } catch (error) {
      if (current())
        session.correctionStatus =
          'AI correction unavailable. ' + (error.message || 'Try again later.') + ' Your original is safe.'
    } finally {
      if (correction === controller) {
        correction = null
        if (current()) paintCorrection()
        else if (session === expected && dialog.open && get('takeCorrection') === panel)
          panel.textContent = 'The selection changed. Reopen the take to retry AI correction.'
      }
    }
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
    if (live?.external && !live.notes.length)
      throw Error(
        'No notes arrived from the MIDI input. Your WAV is saved. Choose Create MIDI to analyze it.',
      )
    const analysis =
      live ||
      (method === 'melody' || automatic
        ? await analyzeTake(buf, p.bpm, { ...options, pitch: session.pitch })
        : null)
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
      live?.external || mode === 'melody'
        ? analysis
        : await transcribe(buf, { ...options, mode, bpm: p.bpm, duration })
    options.signal.throwIfAborted()
    const role = set.first ? 'pass' : 'first'
    const t = newMidi(src, result.notes, part, mode, role, p.tracks.length, duration)
    if (live?.external) t.clips[0].takeExternal = true
    if (automatic && detected !== 'treble') t.clips[0].takeGuess = detected
    append(t, 'Add ' + display[role], role, options.signal)
    session.part = part
    if (live?.external)
      return live.warning
        ? 'MIDI capture was interrupted. Earlier notes and your WAV are saved.'
        : 'MIDI input recorded alongside your original WAV. Unmute First MIDI to hear it.'
    return (
      (initial && !live && raw.c.takeMode === 'live'
        ? 'Live notes were unavailable. Analyzed the saved WAV. '
        : '') +
      (automatic && detected !== 'treble'
        ? 'Possible ' + short(detected).toLowerCase() + '. ' + analysis.reason
        : 'Your original plays in the mix. Unmute a MIDI track to hear it alongside the audio.')
    )
  }
  function addInstrument(performance, options) {
    const { raw, first } = group()
    if (!performance || !first || first.c.takeExternal || first.c.takeMethod !== 'melody') return
    const mapped = playedNotes(first.c.notes, performance)
    const { harmony } = performance
    const part = harmony ? 'piano' : performance.patch === 'bass' ? 'bass' : first.c.takePart
    const rendered = newMidi(
      raw,
      mapped,
      part,
      harmony ? 'harmony' : 'melody',
      'played',
      state().p.tracks.length,
      first.c.duration,
      performance.patch,
    )
    append(rendered, 'Record voice instrument', 'played', options.signal)
    return 'Voice instrument is ready to edit. Your original WAV and first melody are unchanged.'
  }
  async function splitSketch(sketch, options) {
    const { raw } = group()
    const p = state().p,
      expected = session,
      id = tabId()
    const buf = media.get(raw.c.audioId)
    fullSource(raw, buf, p.bpm)
    session.sketch = sketch
    const valid = () => {
      options.signal.throwIfAborted()
      if (
        session !== expected ||
        !dialog.open ||
        tabId() !== id ||
        state().p !== p ||
        group().raw?.c !== raw.c
      )
        throw Error('Selection changed. Reopen the take to create parts.')
    }
    const create = (channels) => {
      const copy = audio.ensure().createBuffer(channels.length, buf.length, buf.sampleRate)
      channels.forEach((ch, i) => copy.copyToChannel(ch, i))
      return copy
    }
    const result = await interpretVoice(buf, p.bpm, raw.c.duration, sketch, create, options)
    valid()
    const parts = [...result.audio, ...result.midi]
    const size = p.tracks.reduce((n, t) => n + trackUnits(t), 0)
    if (
      p.tracks.length + parts.length > 1024 ||
      parts.reduce((n, item) => n + 1 + (item.notes?.length || 0), size) > 1500000
    )
      throw Error('Project limit reached. Your original is on the timeline.')
    const pendingIds = result.audio.map((part) => (part.id = crypto.randomUUID()))
    const tracks = parts.map((part, i) => sketchTrack(raw, part, p.tracks.length + i))
    await api.checkSketch({ ...p, tracks: [...p.tracks, ...tracks] }, pendingIds, buf.length)
    valid()
    for (const [i, part] of result.audio.entries()) {
      part.bytes = await encodeMix(part.buffer, async () => {
        await (globalThis.scheduler?.yield?.() ?? new Promise((resolve) => setTimeout(resolve, 0)))
        valid()
      })
      valid()
      options.onProgress(0.9 + i * 0.07)
    }
    // No track edits until all buffers are complete and storage has succeeded.
    for (const [i, part] of result.audio.entries()) {
      part.id = await api.stash(part.bytes, id)
      part.bytes = null
      tracks[i].clips[0].audioId = part.id
      valid()
    }
    for (const part of result.audio) media.set(part.id, part.buffer)
    edit('Create voice sketch', () => p.tracks.push(...tracks), true, true)
    if (result.midi.length) selectVersion(result.midi[0].role)
    options.onProgress(1)
    session.sketchStatus =
      'Added ' +
      tracks.length +
      (tracks.length === 1 ? ' muted part. ' : ' muted parts. ') +
      (result.midi.length
        ? 'Preview each row or switch the mix.'
        : 'No clear MIDI detected. Listen to the audio parts.')
    return 'Your original stays on the timeline. Audio separation and notes are estimates.'
  }

  function sketchMix(mode) {
    const set = group()
    const items = Object.values(set).filter(Boolean)
    const active = mode === 'audio' ? sketchAudio : mode === 'midi' ? sketchMidi : ['raw']
    if (!active.some((r) => set[r]) || (mode === 'audio' && !sketchAudio.every((r) => set[r]))) return
    if (items.some(({ t }) => t.clips.length !== 1 || t.solo))
      return paint('Use track mutes to mix soloed or multi-clip tracks.')
    // Older takes may contain edits. Never change an ambiguous group of copies.
    const matches = state().p.tracks.filter(
      (t) => !t.frozen && t.clips.some((c) => c.takeId === set.raw.c.takeId),
    )
    if (matches.length !== items.length)
      return paint('There are multiple versions of this take. Use track mutes to choose between them.')
    edit('Switch voice sketch mix', () => {
      for (const { t, c } of items) t.mute = !active.includes(c.takeRole)
    })
    session.sketchStatus =
      'Timeline set to ' + { raw: 'original WAV', audio: 'audio parts', midi: 'MIDI parts' }[mode] + '.'
    paint()
  }
  async function complete(c, liveResult, pitch, performance, model, denoise = false, sketch) {
    begin(c)
    if (sketch) return run('Building voice sketch', (options) => splitSketch(sketch, options))
    const expected = session
    if (pitch) session.pitch = pitch
    await run('Reading your take', async (options) => {
      const live = await liveResult
      options.signal.throwIfAborted()
      let message = '',
        cleanup = ''
      // Commit the live notes first so optional cleanup cannot erase a
      // performance, even if the user cancels processing halfway through.
      const keepLive = !!live?.notes?.length
      if (keepLive) {
        message = await analyze(options, live, true)
        options.signal.throwIfAborted()
        message = addInstrument(performance, options) || message
      }
      if (denoise) {
        try {
          cleanup = await clean(options)
          options.signal.throwIfAborted()
          session.source = 'clean'
        } catch (error) {
          options.signal.throwIfAborted()
          cleanup = 'Noise reduction unavailable. ' + error.message
        }
      }
      if (c.takeMode === 'audio') return cleanup
      if (!keepLive) {
        message = await analyze(options, live?.external || !denoise ? live : null, true)
        options.signal.throwIfAborted()
        message = addInstrument(performance, options) || message
        if (session.source === 'clean') return 'First MIDI uses the clean WAV. Your original is unchanged.'
      } else if (session.source === 'clean' && !live.external) {
        // Keep First MIDI, played notes and the clean pass distinct.
        selectVersion('first')
        await analyze(options)
        return 'New analysis uses the clean WAV. First MIDI keeps your live notes.'
      }
      return [message, cleanup].filter(Boolean).join(' ')
    })
    if (model && session === expected && dialog.open && selection() === c && get('takeCorrection'))
      void correct(model)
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
    const bytes = await encodeMix(copy, async () => {
      await (globalThis.scheduler?.yield?.() ?? new Promise((resolve) => setTimeout(resolve, 0)))
      options.signal.throwIfAborted()
    })
    options.signal.throwIfAborted()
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
    const t = newMidi(
      row,
      notes,
      row.c.takePart,
      row.c.takeMethod,
      'tidy',
      p.tracks.length,
      row.c.duration,
      row.t.instrument,
    )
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
  async function play(row, role, original) {
    if (!row || (original && !isMidi(row))) throw Error('Choose a MIDI take first.')
    const button = dialog.querySelector(`[data-do="take:play:${role}"]`)
    const stop = button?.classList.contains('on')
    stopPreview()
    if (stop) return
    const check = token,
      ctx = audio.ensure()
    await ctx.resume()
    if (token !== check || !dialog.open) return
    if (button) playState(button, true)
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
      const raw = original && media.get(original.c.audioId)
      if (original) fullSource(original, raw, p.bpm)
      const sources = (preview = [])
      const add = (sound, level) => {
        const source = ctx.createBufferSource()
        const gain = ctx.createGain()
        source.buffer = sound
        gain.gain.value = level
        source.connect(gain).connect(ctx.destination)
        sources.push(source)
      }
      add(buffer, midi ? 0.25 : 0.8)
      if (original) add(raw, 0.6)
      // Schedule the two sources on one audio clock without touching timeline mute or solo.
      const when = ctx.currentTime + 0.01
      const longest = sources.reduce((a, b) => (a.buffer.duration >= b.buffer.duration ? a : b))
      longest.onended = () => {
        if (preview === sources) stopPreview()
      }
      for (const source of sources)
        source.start(when, 0, Math.min(original ? 30 : Infinity, source.buffer.duration))
    } catch (e) {
      if (check === token) stopPreview()
      throw e
    }
  }
  async function action(op, key) {
    const set = group()
    const row = set[key]
    if (op === 'play' && key === 'pair') return play(set[session.role], key, set.raw)
    if (op === 'play') return play(row, key)
    if (op === 'correct') {
      void correct(session.model)
      return
    }
    if (op === 'cancelCorrection') {
      cancelCorrection()
      return paintCorrection()
    }
    if (op !== 'save') cancelCorrection()
    stopPreview()
    if (op === 'sketch') {
      const panel = get('reviewSketch')
      panel.hidden = !panel.hidden
      if (!panel.hidden) panel.scrollIntoView({ block: 'nearest' })
      return
    }
    if (op === 'split') {
      const sketch = readSketch('review')
      return locked(() => run('Building voice sketch', (options) => splitSketch(sketch, options)))
    }
    if (op === 'mix') return sketchMix(key)
    if (op === 'layer' && ['beats', 'lead', 'harmony'].includes(key)) {
      const at = set.raw.c.start
      cancel()
      dialog.close()
      return nextLayer(at, key)
    }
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
  return { setup, options, review, complete, action, cancel, audition, stopAudition }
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
