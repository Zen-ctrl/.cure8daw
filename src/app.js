import { createMascot } from './mascot.js'
import { persona, localLine } from './mascot-voice.js'
import {
  setTempo,
  trackUnits,
  demo,
  project,
  track,
  clip,
  pattern,
  note,
  splitClip,
  bars,
  clamp,
  keys,
  colors,
  scales,
  step,
  chord,
  quant,
  normalize,
  instruments,
} from './music.js'
import { proteusPanel } from './proteus.js'
import { isVX, playableMidi, pluginNotes } from './plugins/vx.js'
import { pluginTargets, bindTargets, targetFields, targetHint, renderSource, alignDetector } from './plugins/targets.js'
import { createLibrary } from './library-panel.js'
import { instruments as atelierSounds } from '../atelier/palette.js'
import { circuitModel, auditionPhrase, circuitModels } from './plugins/circuit.js'
import { updateBroadcast } from './broadcast.js'
import { snapBeat } from './snapping.js'
import { selection, pick } from './selection.js'
import { selectStem, remapSidechains, sidechainSources } from './dynamics.js'
import { openDynamics } from './dynamics-panel.js'
import { selectionControls, showSelection } from './selection-ui.js'
import { lockedPitch, fitNotes } from './scale-lock.js'
import { zoomTimeline, wheelArea, wheelFactor, scrub, scrubSurface, moveHeads } from './timeline.js'
import { trimAudioTail, transcriptionSource } from './reverse-clip.js'
import { zoomWave } from './waveform.js'
import {
  applyMotion,
  motion,
  fadeArt,
  timeLabel,
  fadeTime,
  guide,
  hideGuide,
  adjacent,
} from './arrangement.js'
import { syncFades, unlinkFades, setFade } from './fades.js'
import { openFades } from './fade-editor.js'
import { audio, audible, db, events, media, wav, render, encodeMix } from './sound.js'
import { openRenderOptions, renderPlan, resetRender } from './render-options.js'
import { formatLabels } from './export-format.js'
import { deviceTools, attachDeviceTools, deviceGroups, midiChannelMatch } from './device-tools.js'
import { theoryAnswer, exact, harmonies } from './plans.js'
import { connections, modelName, toolList, defaultPath } from './connections.js'
import { catalog, tools, stage, stateOf } from './control.js'
import { shortcut, projectSampleSearch, browserItemRequest } from './shortcuts.js'
import { keyHint, macTabAction, setKeyPlatform } from './key-hints.js'
import { decodeCAF, isCAF } from './caf.js'
import { decodeAIFF, isAIFF } from './aiff.js'
import {
  $,
  $$,
  escape as esc,
  icon,
  btn,
  opts,
  bar,
  arrange,
  detail,
  pan,
  unitValue,
  drawPerformance,
} from './views.js'
import {
  getPart,
  connectScoreEditor,
  copyScoreParts,
  scoreSettings,
  syncScore,
  scoreChange,
  scoreAction,
  paintScore,
  setPart,
} from './score.js'
import { progressions } from './theory.js'
import { paintAidDock, runAid, tipsToggle } from './theory-aids.js'
import { updateGuidePitch } from './guide-roll.js'
import { voicedChords, replaceSequence, fitSequence } from './progression-aid.js'
import { invalidateNoteAid } from './note-aid.js'
import { aidIntent, aidAnswer, aidData } from './aid-data.js'
import { invalidateRange } from './viewport.js'
import { branchProject, writableNote, rewriteNotes } from './revisions.js'
import { readLook } from './visual-settings.js'
import { visualPanel } from './visuals.js'
const api = window.studio
import { stemPanel } from './stem-panel.js'
import { installAgents, reviewAgent } from './agents/panel.js'
import { createWorkspace } from './projects.js'
import { loadAppearance, openThemes } from './theme-panel.js'
import { openFind } from './find.js'
import { createExtensions } from './extensions/panel.js'
import { commitPrint } from './instrument-print.js'
import { previewExtension } from './extensions/runtime.js'
import { installTheoryDrag } from './theory-drag.js'
import { transcribe } from './transcribe.js'
import { freezeTrack, thawTrack } from './freeze.js'
import { createTakeStudio } from './take-studio.js'
import { monitorTake } from './take-monitor.js'
import { voiceEcho } from './take-performance.js'
import { captureMicrophone } from './microphone.js'
import { installWeb } from './web/panel.js'
import { setupCompletion } from './completion-panel.js'
import { applyHistoryLimits, showHistorySettings, writingTools, confirmReset, resetWriting } from './writing-tools.js'
import { installLocale, languageControl } from './locale.js'
import { launches } from './setup-guide.js'
import { readHistoryLimits, syncHistory } from './history-budget.js'
import { setupLessons } from './lessons.js'
import { askForNotes } from './writing-model.js'
let historyLimits = readHistoryLimits(), completion, lessons
let web
function initialState(p = demo()) {
  return {
    get revision() {
      return revision
    },
    p,
    t: 2,
    c: 0,
    n: -1,
    arm: -1,
    tab: 'Clip',
    grid: 0.25,
    snapMode: 'grid',
    overlapMode: 'power',
    pencil: true,
    zoom: 1,
    rollZoom: 1,
    progression: [],
    voiceLead: [],
    chordBeats: 4,
    songHarmony: false,
    showAids: false,
    aidHarmony: false,
    score: scoreSettings(),
    dirty: false,
    edit: true,
    snap: false,
    performance: false,
    visuals: {
      ...readLook(p.visuals),
      ...(matchMedia('(prefers-reduced-motion: reduce)').matches ? { motion: false } : {}),
    },
  }
}
let s = initialState(),
  workspace
const T = () => s.p.tracks[s.t],
  C = () => T()?.clips[s.c],
  N = () => C()?.notes[s.n]
let fileBusy = false,
  chat = [],
  proposal,
  config,
  busy = false,
  undo = [],
  redo = [],
  revision = 0,
  tip,
  historyMode = false,
  scrollTimer,
  dragging = false
const dlg = $('#dialog'),
  menu = $('#menu')
const modelLabel = () => api.browser ? 'Local commands' : modelName(config)
const mascot = createMascot({modal, dlg, esc, openWizard: () => showCritique().catch(fail)})
const critiqueButtons = () => `<div class="row">${btn('critique', 'AudioLines', 'Discuss the current mix', 'Critiquing Wizard') + btn('mascot','Headphones','Mascot settings','Mascot')}</div>`
function toast(msg) {
  const el = $('#toast')
  el.hidden = false
  el.textContent = String(msg).slice(0, 500)
  clearTimeout(tip)
  tip = setTimeout(() => (el.hidden = true), 4800)
}
function fail(e) {
  console.error(e)
  toast(e.message || e)
}
audio.onError = fail
addEventListener('unhandledrejection', (e) => {
  e.preventDefault()
  fail(e.reason)
})
addEventListener('error', (e) => fail(e.error || e.message))
function modal(title, body) {
  dlg.innerHTML = `<div class="row"><h2>${esc(title)}</h2><span class="push"></span>${btn('dismiss', 'X', 'Close')}</div>${body}`
  if (!dlg.open) dlg.showModal()
}
function pop(el, items) {
  menu.hidden = false
  menu.innerHTML = items.map((a) => (a ? btn(...a) : '<hr>')).join('')
  const r = el.getBoundingClientRect()
  menu.style.left = Math.min(r.left, innerWidth - menu.offsetWidth - 9) + 'px'
  menu.style.top = Math.max(6, Math.min(r.bottom + 4, innerHeight - menu.offsetHeight - 7)) + 'px'
}
function snapshot(label) {
  const p = branchProject(s.p)
  copyScoreParts(s.p, p)
  return { label, p, t: s.t, c: s.c }
}
function remember(label, prev = snapshot(label)) {
  undo.push(prev)
  redo.length = 0
  syncHistory(undo, redo, historyLimits)
}
function changed(label, refresh = true, restart = true) {
  revision++
  if (restart) {
    for (const tr of s.p.tracks)
      if (tr.clips.some((c) => c.linkIn || c.linkOut || c.fadeIn || c.fadeOut)) syncFades(tr)
    audio.invalidate(s.p)
  } else audio.invalidateBackward()
  s.resumeBackward = false
  s.dirty = true
  const tab = workspace.active
  api.changed(true, tab.id)
  workspace.names()
  if (restart && audio.playing && !s.record) audio.play(s.p, audio.now())
  clearTimeout(tab.saveTimer)
  tab.saveTimer = setTimeout(
    () =>
      !tab.closed &&
      api.autosave(tab.state.p, tab.id).catch((e) => toast('Recovery save failed. ' + e.message)),
    2300,
  )
  $('#status').textContent = label
  if (refresh) redraw(true)
  else if ($('#dirty')) $('#dirty').textContent = '●'
}
function edit(label, fn, keep = true, append = false) {
  if (s.record) throw Error('Stop recording first.')
  const before = snapshot(label)
  const originalPick = s.pick
  try {
    fn()
    if (s.pick === originalPick) s.pick = null
  } catch (e) {
    const failed = s.p
    s.pick = null
    s.p = before.p
    s.t = before.t
    s.c = before.c
    // A refused group edit restores the highlighted items on the rollback copy.
    if (originalPick) {
      const { kind, items } = originalPick
      const chosen = kind === 'notes' ? C()?.notes.filter(n => items.has(n)) ?? []
        : s.p.tracks.flatMap((t,i) => t.clips.filter((_,j) => items.has(failed.tracks[i]?.clips[j])))
      pick(s, kind, chosen, null, kind === 'notes' ? N() : C())
      redraw(true)
    }
    if (audio.playing) audio.play(s.p, audio.now())
    throw e
  }
  remember(label, before)
  changed(label, false, !(append && audio.appendTracks(s.p, before.p.tracks.length)))
  redraw(keep)
}
function restore(prev, next, action, count = 1) {
  if (s.record || !prev.length || count < 1) return
  const previousLook = s.p.visuals
  let snap
  // A jump through the history only needs to schedule audio and paint once.
  while (prev.length && count > 0) {
    count--
    snap = prev.pop()
    next.push(snapshot(snap.label))
    s.p = snap.p
    s.t = snap.t
    s.c = snap.c
  }
  syncHistory(undo, redo, historyLimits)
  fitSequence(s)
  s.pick = null
  s.pickFocus = 'clips'
  if (s.p.visuals !== previousLook) s.visuals = readLook(s.p.visuals)
  s.n = -1
  s.arm = -1
  changed(action + ' · ' + snap.label)
}
function select(i, j = 0) {
  s.pick = null
  s.pickFocus = 'clips'
  if (s.t !== i || s.c !== j) s.score.page = 0
  s.t = i
  s.c = j
  s.n = -1
}
function redraw(keep = false) {
  workspace.names()
  web?.label()
  bar(s)
  arrange(s)
  detail(s, keep)
  sidebar()
  $('#rate').textContent = audio.ensure().sampleRate / 1000 + ' kHz'
}
function sidebar() {
  showSelection(s)
  const p = s.p,
    c = C(),
    t = T()
  const n = p.tracks.reduce((n, t) => n + t.clips.length, 0)
  $('#context').innerHTML = t
    ? `<div class="row"><span style="color:${t.color}">${icon('AudioLines')}</span><span class="cut">${esc(t.name)}　/　${esc(c?.name || 'Track')}</span><span class="push"></span>${c?.notes.length ? c.notes.length + ' notes' : ''}</div>`
    : ''
  const bridgeFlag = $('#bridgeStatus')
  bridgeFlag.hidden = !config.bridge.enabled
  bridgeFlag.textContent = 'Bridge · ' + config.bridge.port + (automatic ? ' · Direct' : ' · Review')
  $('#model').title = api.browser ? 'Browser Studio guide' : 'AI connections · ' + (automatic ? 'Direct music edits' : 'Review requests')
  $('#model').classList.toggle('direct', automatic)
  $('#model').innerHTML = `<span class="cut">${esc(modelLabel())}</span>${icon('ChevronDown')}`
  $('#mode').innerHTML = (s.edit ? 'Edit' : 'Ask') + icon('ChevronDown')
  $('#send').innerHTML = icon(busy ? 'Square' : 'ArrowUp')
  const el = $('#thread'),
    top = el.scrollTop
  if (historyMode) {
    el.innerHTML = `<div class="row"><h2>Changes</h2><span class="push"></span>${btn('historySettings','Settings2','History settings') + btn('history', 'X', 'Back to assistant')}</div>
    <div class="row">${btn('undo','Undo2','','Undo') + btn('redo','Redo2','','Redo')}</div>
    <p>${undo.length} reversible edits · ${redo.length} to redo</p>
    ${redo.slice().reverse().map((v,i)=>`<div class="row card"><span class="cut">${esc(v.label)}</span><div class="push"></div>${btn('forward:'+i,'Redo2','Redo through this edit')}</div>`).join('')}
    ${redo.length ? '<hr>' : ''}${undo
      .slice()
      .reverse()
      .map(
        (v, i) =>
          `<div class="row card">${esc(v.label)} <div class="push"></div>${btn('back:' + i, 'RotateCcw', 'Restore before this edit')}</div>`,
      )
      .join('')}`
    return
  }
  const chords = harmonies(p)
  const suggested = [0, 5, 2, 6].map((i) => i % chords.length)
  const intro = `<div class="row"><div class="threadIcon">${icon('Sparkles')}</div><h2>Co-producer</h2></div>
 <p>${p.tracks.length ? `<b style="color:var(--ink)">${esc(p.name)}</b> has ${n} clips across ${p.tracks.length} tracks. The session is set to ${p.bpm} BPM in ${keys[p.root]} ${p.scale.toLowerCase()}.` : 'Start with a progression, import a project or record a part.'}</p>
 <div class="card"><div class="row">${icon('Piano')} <b>Chord ideas</b><div class="push"></div>${btn('theory', 'ChevronRight', 'Open theory tools')}</div>
 <div class="row" style="margin:11px 0 4px">${suggested.map((i) => btn('preview:' + i, null, 'Play ' + chords[i], chords[i], 'suggestchord')).join('')}</div>
 <div class="row" style="margin-bottom:0">${btn('suggestchords', 'Plus', '', 'Insert progression', 'suggestadd')}</div></div>
 <div class="row">${btn('writing', 'Sparkles', '', 'Writing tools') + btn('lessons', 'BookOpen', '', 'Guided lessons')}</div>
 ${critiqueButtons()}
 <div class="kicker">Try an edit</div>
 ${btn('suggest:melody', 'WandSparkles', '', 'Write a counter-melody', 'suggestion') + btn('suggest:drums', 'AudioLines', '', 'Build a four-bar groove', 'suggestion') + btn('suggest:humanize', 'SlidersHorizontal', '', 'Humanize the selected clip', 'suggestion')}
 ${api.browser ? api.browser.card : config.mode === 'off' ? `<div class="card"><b>Bring your own agent</b><p>Connect a model server, link an agent over MCP, or set up a local model.</p>${btn('connections', 'Plug2', '', 'AI connections', 'primary')}</div>` : ''}
 <div class="kicker">${automatic && !web?.context().sharing ? 'Direct edits on.' : 'Review edits before applying them.'} ${keyHint('Ctrl+Z')} undoes a change.</div>`
  el.innerHTML =
    (chat.length ? critiqueButtons() : intro) +
    chat
      .map(
        (m) =>
          `<div translate="no" class="${m.user ? 'bubble' : 'reply'}">${m.user ? '' : `<div class="row muted" style="font-size:11px;margin-bottom:6px">${icon('Sparkles')} ${esc(m.source || 'Co-producer')}</div>`}${esc(m.text)}${m.guide ? '<br>'+btn('manual:'+m.guide,'BookOpen','','Open guide') : ''}</div>`,
      )
      .join('') +
    (busy ? '<p>Working…</p>' : '') +
    (proposal
      ? `<div class="card pending"><b>${esc(proposal.source)} · Review</b>${proposal.labels.map((v) => '<p>' + esc(v) + '</p>').join('')}<div class="row">${btn('discard', 'X', '', 'Discard')}<span class="push"></span>${btn('apply', 'Check', '', 'Apply', 'primary')}</div></div>`
      : '')
  el.scrollTop = top
}
function bottom() {
  sidebar()
  $('#thread').scrollTop = $('#thread').scrollHeight
}
let automatic = false,
  acting = false
function showConnections() {
  modal('AI connections', connections(config, automatic, Object.keys(tools).length))
}
async function studioConnections() {
  if (api.browser) return api.browser.guide(modal)
  config = await api.config()
  showConnections()
  sidebar()
}
async function chooseConnection(arg) {
  if (busy || acting) throw Error('Wait for the current request to finish.')
  const data =
    arg === 'endpoint'
      ? {
          port: Number($('#port').value),
          model: $('#serverModel').value,
          path: $('#serverPath').value,
          token: $('#auth').value,
        }
      : {}
  config = await api.model(arg === 'endpoint' ? $('#provider').value : arg, data)
  automatic = false
  proposal = null
  showConnections()
  sidebar()
}
async function setBridge(op) {
  const port = Number($('#bridgePort')?.value || 0)
  try {
    config.bridge = await api.bridge(op, port)
  } catch (e) {
    await studioConnections()
    throw e
  }
  if (op === 'copy') {
    toast('Session key copied. Share it only with your trusted client.')
    return
  }
  automatic = false
  if (proposal?.remote) proposal = null
  showConnections()
  sidebar()
}
let samplerSession
const controlContext = (args = {}, compact = false) => {
  const info = stateOf(
    s,
    revision,
    {
      beat: audio.now(),
      playing: !!audio.playing,
      backward: !!audio.backward,
      preparing: !!audio.preparing,
      loop: !!audio.loop,
      metronome: !!audio.metro,
      recording: !!s.record,
    },
    args,
    compact,
  )
  info.score.part = getPart(s)
  const reading = visualPanel.reading
  if (reading && s.tab === 'Visuals')
    info.visualSignal = {
      chord: reading.chord,
      pitches: reading.pitchSource,
      level: +reading.rms.toFixed(2),
      bass: +reading.bass.toFixed(2),
      mid: +reading.mid.toFixed(2),
      high: +reading.high.toFixed(2),
    }
  info.workspace = {
    active: workspace.tabs.indexOf(workspace.active) + 1,
    paired: workspace.peer ? workspace.tabs.indexOf(workspace.peer) + 1 : null,
    projects: workspace.tabs.map(({ state }, i) => ({
      index: i + 1,
      name: state.p.name,
      tempo: state.p.bpm,
      dirty: state.dirty,
    })),
  }
  info.history = { undo: undo.length, redo: redo.length, ...historyLimits }
  if (!compact) info.completion = completion?.context() || null
  info.browser = web.context()
  info.pending =
    proposal?.staged?.control?.action === 'browser'
      ? ['Browser · review pending']
      : (proposal?.labels ?? null)
  info.review = automatic && !info.browser.sharing ? 'sensitive actions' : 'all actions'
  info.sidebar = !document.body.classList.contains('noside')
  info.fold = document.body.classList.contains('fold')
  info.pencil = s.pencil
  info.plugins = pluglist
    .slice(0, compact ? 12 : 256)
    .map(({ name, format }, i) => ({ index: i + 1, name, format }))
  if (loaded) {
    info.loadedPlugin = {
      name: loaded.info.name,
      presets: loaded.info.presets.slice(0, 128),
      parameters: loaded.info.parameters
        .slice(0, compact ? 16 : 256)
        .map(({ id, name, value }) => ({ id, name, value: params[id] ?? value })),
    }
  }
  return info
}
async function deviceList() {
  return deviceGroups(await availableDevices(), midi)
}
async function selectDevice(kind, id) {
  if (kind === 'input') inputId = id
  if (kind === 'output' && id !== outputId) {
    const ctx = audio.ensure()
    if (!ctx.setSinkId) throw Error('Use system settings to change output.')
    await ctx.setSinkId(id)
    outputId = id
  }
  if (kind === 'midiInput' || kind === 'midiChannel') {
    if (kind === 'midiInput') midiId = id || 'all'
    else midiChannel = +id
    for (const [k, entry] of held) if (entry.portId) keyUp(k)
  }
}
async function resetDevices() {
  await selectDevice('output', '')
  await selectDevice('input', '')
  await selectDevice('midiInput', 'all')
  await selectDevice('midiChannel', 0)
}
async function resetAudio() {
  resetRender()
  await resetDevices()
}
async function setDevice(control, deviceId) {
  const { kind, index } = control
  const option = (await deviceList())[kind][index - 1]
  if (index && (!option || option.id !== deviceId)) throw Error('Device list changed. Request fresh state.')
  await selectDevice(kind === 'midi' ? 'midiInput' : kind, option?.id || '')
  toast('Selected ' + (option?.name || 'default') + ' · ' + kind)
}
async function plugControl(c) {
  if (!config.windows && !config.mac) throw Error('Native VST hosting requires macOS or Windows.')
  if (c.op === 'proteus' && !config.windows) throw Error('Proteus VX requires Windows.')
  if (c.op === 'proteus') return act('proteus')
  if (c.op === 'scan') return act('scan')
  if (!pluglist[c.index - 1]) throw Error('Scan plug-ins first, then choose a listed index.')
  if (isVX(pluglist[c.index - 1])) {
    if (c.op === 'render') throw Error('Open Proteus VX and choose the bank in its editor before rendering.')
    return act('proteus')
  }
  loaded = undefined
  await showPlugin(c.index - 1, c.op !== 'render')
  if (!loaded) throw Error('Plug-in loading canceled.')
  if (c.op !== 'render') return
  if (c.preset != null && c.preset >= loaded.info.presets.length) throw Error('No such program.')
  const ids = new Set(loaded.info.parameters.map((a) => String(a.id)))
  if (Object.keys(c.parameters || {}).some((k) => !ids.has(k))) throw Error('Unknown parameter ID.')
  params = c.parameters || {}
  preset = c.preset
  await locked(freeze)
}
async function runControl(c, x) {
  const { action, op } = c
  if (action === 'suggestNotes') return completion.offer(c.notes, x.completion)
  if (action === 'lesson') return lessons.open(c.topic)
  if (action === 'renderOptions') return act('renderOptions')
  if (action === 'browser') return web.run(c, x.browserTarget)
  if (action === 'record') {
    if (op === 'setup') return act('mic')
    if (op === 'review') return act('takeReview')
    if ((op === 'start') === !!s.record) throw Error('Already in that recording state.')
    return act('record')
  }
  if (action === 'plugin') {
    if (c.index && pluglist[c.index - 1]?.id !== x.pluginId)
      throw Error('Plug-in scan changed. Request the action again.')
    return plugControl(c)
  }
  if (action === 'device') return setDevice(c, x.deviceId)
  if (action === 'transcribe') return act('transcribe:' + c.mode)
  if (action === 'freezeMidi') {
    if ((op === 'unfreeze') !== !!T()?.frozen) throw Error('Select a track in the requested state.')
    return act('freezeMidi')
  }
  if (action === 'separate') return act('separate')
  if (action === 'workspace') {
    const other = workspace.tabs[c.project - 1]
    if (op === 'single') return workspace.peer && workspace.pair()
    if (!other || other.id !== x.projectId) throw Error('Project order changed. Request fresh state.')
    if (op === 'focus') return workspace.focus(other.id)
    if (op === 'split') return workspace.pair(other.id)
    return workspace.paste(workspace.selection(op === 'copyTrackTo'), other, -1)
  }
  if (action === 'file') return act(op)
  if (action === 'settings') return settings()
  if (action === 'history') {
    const src = op === 'undo' ? undo : redo
    if (src.length < (c.count || 1)) throw Error('Not enough history.')
    stopSequence()
    return op === 'undo' ? restore(undo, redo, 'Undo', c.count) : restore(redo, undo, 'Redo', c.count)
  }
  if (action === 'arm') {
    s.arm = c.track - 1
    if (c.track) select(s.arm)
    return redraw()
  }
  if (action === 'transport') {
    stopSequence()
    if (op === 'backward') return playBackward(audio.now())
    if (op === 'play' && (!audio.playing || audio.backward)) {
      s.resumeBackward = false
      audio.play(s.p, audio.now())
    }
    if (op === 'stop' || op === 'pause') {
      s.resumeBackward = op === 'pause' && audio.backward
      audio.stop(op === 'stop')
    }
    if (op === 'seek' || op === 'home') {
      const beat = op === 'home' ? 0 : c.beat
      $('#arrange').scrollLeft = Math.max(0, beat * s.px - 90)
      if (audio.backward && beat > 0) return playBackward(beat)
      if (audio.backward) audio.stop(true)
      else if (audio.playing) audio.play(s.p, beat)
      else audio.beat = beat
      if (!beat) s.resumeBackward = false
    }
    if (op === 'loop') audio.loop = c.enabled
    if (op === 'metronome') audio.metro = c.enabled
    return bar(s)
  }
  if (action === 'preview') return preview(c.pitches)
  if (action === 'score') {
    const { action, part, page, ...options } = c
    if (part) setPart(s, part)
    Object.assign(s.score, options)
    if (page != null) {
      s.score.page = page - 1
      s.score.follow = c.follow ?? false
    } else if (c.scope || c.size) s.score.page = 0
    activate('Score')
    return
  }
  if (action === 'visuals') {
    visualPanel.apply(s, c.scene && !c.layout && s.visuals.layout === 'fifths' ? { ...c, layout: 'both' } : c)
    activate('Visuals')
    return
  }
  if (action === 'view') {
    for (const k of ['zoom', 'rollZoom', 'grid', 'snapMode', 'overlapMode', 'snap', 'pencil', 'performance'])
      if (c[k] !== undefined) s[k] = c[k]
    if (c.side !== undefined) document.body.classList.toggle('noside', !c.side)
    if (c.tab === 'Visuals' && c.performance === undefined) s.performance = false
    if (c.tab) s.tab = c.tab
    if (c.tab || c.fold !== undefined) document.body.classList.toggle('fold', !!c.fold)
    $('#performance').hidden = !s.performance
    return redraw()
  }
  if (action === 'theory') {
    stopSequence()
    if (c.degrees)
      replaceSequence(
        s,
        c.degrees.map((d) => d - 1),
      )
    if (c.beats) s.chordBeats = c.beats
    if (c.seventh != null) s.seventh = c.seventh
    if (c.song != null) s.songHarmony = c.song
    if (op === 'aids' || op === 'nextOutside' || op === 'chordIdeas')
      return act({ aids: 'aidOpen', nextOutside: 'aidNext', chordIdeas: 'aidIdeas' }[op])
    s.aidHarmony = false
    activate('Theory')
    if (op)
      return act(
        { preview: 'listenChords', scale: 'scaleplay', insert: 'progression', melody: 'newmelody' }[op],
      )
  }
}
function captureTarget() {
  return { revision, t: s.t, c: s.c, n: s.n, arm: s.arm, beat: audio.now() }
}
function currentTarget(req) {
  return req.revision === revision && req.t === s.t && req.c === s.c && req.n === s.n && req.arm === s.arm
}
async function execute(req) {
  if (!currentTarget(req)) throw Error('Selection or project changed. Request the edit again.')
  if (req.remote && (!config.bridge.enabled || req.sessionId !== config.bridge.sessionId))
    throw Error('Bridge session ended.')
  if (fileBusy || dragging || paramStart || acting) throw Error('Finish the current edit first.')
  const x = req.staged
  if (s.record && !(x.control?.action === 'record' && x.control.op === 'stop'))
    throw Error('Stop recording before editing.')
  acting = true
  try {
    const change = () => {
      if (x.edited) {
        s.p = x.p
        s.arm = x.arm
        fitSequence(s)
      }
      if (x.selected) {
        select(x.t, x.c)
        s.n = x.n
      }
    }
    if (x.edited)
      edit(
        req.labels.length > 1 ? 'Agent · ' + req.labels.length + ' steps · ' + req.labels[0] : req.labels[0],
        change,
        false,
      )
    else if (x.selected) {
      change()
      redraw()
    }
    if (x.selected) $('#arrange').revealTrack(s.t, s.c)
    let result
    for (const c of x.tail) result = await runControl(c, x)
    const imported = x.control?.action === 'browser' && x.control.op === 'import' && Number.isFinite(result)
    if (imported) req.labels[0] = 'Added ' + T().name + ' · Bar ' + (1 + Math.floor(result / 4))
    chat.push({
      source: req.source,
      web: x.control?.action === 'browser',
      text:
        (x.control?.action === 'browser' ? '' : (x.requiresReview ? 'Requested' : 'Applied') + ' · ') +
        req.labels.join('\n'),
    })
    if (chat.length > 120) chat.splice(0, chat.length - 120)
    bottom()
    return { status: 'applied', revision, labels: req.labels }
  } finally {
    acting = false
  }
}
async function propose(raw, source = 'Co-producer', remote = false, target = captureTarget(), intent = '') {
  if (proposal) throw Error('Apply or discard the pending request first.')
  if (!currentTarget(target)) throw Error('The arrangement or selection changed. Try again.')
  const sessionId = config.bridge.sessionId
  const staged = stage(s, raw, target.beat, copyScoreParts)
  if (staged.control?.action === 'suggestNotes') {
    staged.completion = completion.context()
    if (!staged.completion) throw Error('Select an editable MIDI clip with room for a suggestion.')
    staged.labels[0] = 'Preview ' + staged.control.notes.length + ' suggested notes'
  }
  if (staged.control?.action === 'transcribe') {
    if (!C()?.audioId || C().offline) throw Error('Select an audio clip first.')
    staged.labels[0] = 'Convert ' + C().name + ' to MIDI · ' + staged.control.mode + ' · New muted track'
  }
  if (staged.control?.action === 'freezeMidi') {
    if (!T() || (staged.control.op === 'unfreeze') !== !!T().frozen)
      throw Error('Choose a suitable track first.')
    staged.labels[0] = (T().frozen ? 'Unfreeze ' : 'Freeze ') + T().name
  }
  if (staged.control?.action === 'browser') {
    staged.browserTarget = web.prepare(staged.control)
    staged.labels[0] = staged.browserTarget.label
  }
  if (web.context().sharing || target.sharedBrowser) staged.requiresReview = true
  const decision = await reviewAgent(raw, staged.labels, intent)
  if (decision?.review) staged.requiresReview = true
  if (decision?.message) staged.labels[staged.labels.length - 1] += ' · ' + decision.message
  if (staged.control?.action === 'workspace' && staged.control.op !== 'single') {
    const other = workspace.tabs[staged.control.project - 1]
    if (!other || other === workspace.active) throw Error('Choose another open tab.')
    if (staged.control.op === 'copyClipTo' && !C()) throw Error('Choose a clip to copy.')
    staged.projectId = other.id
    staged.labels[0] += ' · ' + other.state.p.name
  }
  if (staged.control?.action === 'plugin' && staged.control.index != null) {
    const item = pluglist[staged.control.index - 1]
    if (!item) throw Error('Scan plug-ins and select a valid index first.')
    staged.labels[0] += ' · ' + item.name
    staged.pluginId = item.id
  }
  if (staged.control?.action === 'device' && staged.control.index > 0) {
    const { kind, index } = staged.control
    const selected = (await deviceList())[kind][index - 1]
    if (!selected) throw Error('Unknown device index.')
    staged.deviceId = selected.id
    staged.labels[0] += ' · ' + selected.name
  }
  if (proposal || !currentTarget(target)) throw Error('Project or proposal changed. Retry the request.')
  if (s.record && !(staged.control?.action === 'record' && staged.control.op === 'stop'))
    throw Error('Finish the recording first.')
  const req = { ...target, sessionId, source, remote, staged, labels: staged.labels }
  if (automatic && !staged.requiresReview) return execute(req)
  historyMode = false
  proposal = req
  if (staged.control?.action === 'browser') document.body.classList.remove('noside')
  if (remote) {
    if (!config.bridge.enabled || config.bridge.sessionId !== req.sessionId) {
      proposal = null
      throw Error('Bridge disconnected.')
    }
    document.body.classList.remove('noside')
    if (s.performance) {
      s.performance = false
      $('#performance').hidden = true
    }
    toast('Agent request awaiting review in Co-producer.')
  }
  bottom()
  return { status: 'review', revision, labels: req.labels }
}
api.on('agentRequest', async ({ id, sessionId, method, params: args }) => {
  try {
    if (!config?.bridge.enabled || config.bridge.sessionId !== sessionId)
      throw Error('Bridge session inactive.')
    let value
    if (method === 'tools') value = {
      ...catalog,
      tools: {
        ...catalog.tools,
        voiceSampler: 'Propose changes to a shared voice pattern. Read voiceSampler in this catalog for the draft format. Requires local review.',
      },
      voiceSampler: {
        action: 'voiceSampler',
        usage: 'When state.voiceSampler is shared, submit one command with the exact project revision, its token and 1..64 edits for local preview. Only the musician can accept or print.',
        edits: 'set/remove by lane (events, bass, drums) and zero-based index, add with pitch, start, duration, velocity. Events may include zero-based slice, reverse and unpitched. Times in beats. Or backing with style pulse/sparse/syncopated/none, repeat with transpose.',
        example: { action: 'voiceSampler', token: '<state.voiceSampler.token>', edits: [{ op: 'set', lane: 'events', index: 0, reverse: true }] },
      }
    }
    else if (method === 'state' && args?.manual) {
      const { lookup } = await import('./manual/panel.js')
      value = { revision, ...lookup(config, api, args.manual) }
    } else if (method === 'state') {
      value = controlContext(args)
      const lists = await deviceList()
      const shared = samplerSession?.read()
      if (shared && config.bridge.enabled && config.bridge.sessionId === sessionId) value.voiceSampler = shared
      value.devices = Object.fromEntries(
        Object.entries(lists).map(([kind, items]) => [
          kind,
          items.map(({ name, id }, i) => ({
            name,
            index: i + 1,
            selected: id === { input: inputId, output: outputId, midi: midiId }[kind],
          })),
        ]),
      )
    } else if (method === 'execute') {
      if (args.revision != null && args.revision !== revision)
        throw Error('Revision mismatch. Read state again.')
      if (fileBusy || dragging || busy || paramStart || acting)
        throw Error('Studio busy. Close dialogs and retry.')
      if (dlg.open && samplerSession && args.commands.length === 1 && args.commands[0].action === 'voiceSampler') {
        if (args.revision !== revision) throw Error('Read the current revision before suggesting cuts.')
        samplerSession.suggest(args.commands[0])
        value = { status: 'review', revision, labels: ['Voice sampler · preview in Sampler'] }
      } else {
        if (dlg.open) throw Error('Studio busy. Close dialogs and retry.')
        value = await propose(args, 'Connected agent', true)
      }
    } else throw Error('Unknown bridge command.')
    await api.agentReply(id, { value })
  } catch (e) {
    await api.agentReply(id, { error: e.message })
  }
})
async function ask() {
  if (busy) {
    await api.cancel()
    return
  }
  const field = $('#prompt'),
    prompt = field.value.trim()
  if (!prompt) return
  if (proposal) return toast('Apply or discard the pending request first.')
  if (acting || fileBusy) return toast('Wait for the current operation to finish.')
  if (/^(?:\/?critique\b|review (?:my|this|the) (?:track|mix|song)|(?:give me |ask for )?track suggestions?|suggest (?:a |some )?(?:new )?tracks?\b|listen to (?:my|this) (?:track|mix|song))/i.test(prompt)) {
    field.value = ''
    return showCritique(prompt)
  }
  let mode = s.edit
  const target = captureTarget(),
    src = modelLabel(),
    token = chat,
    provider = config.mode
  historyMode = false
  field.value = ''
  chat.push({ user: true, text: prompt })
  busy = true
  bottom()
  try {
    let manual
    if (/^(?:\/?help\b|manual\b|where |how |show me how|walk me through|explain how|teach me|what )/i.test(prompt)) {
      const guides = await import('./manual/panel.js')
      if (chat !== token) return
      if (guides.wantsHelp(prompt)) {
        const term = prompt.replace(/^(?:\/?help|manual)\b\s*/i, '') || 'guide'
        manual = guides.lookup(config, api, term)
        const g = manual.topics[0]
        mode = false
        if (api.browser || provider === 'off' || /^(?:\/help|manual)\b/i.test(prompt)) {
          if (g || /^(?:\/?help|manual)\b/i.test(prompt)) {
            chat.push({ source: 'CURE8 manual · ' + manual.edition, guide: g?.id ?? 'guide',
              text: g ? [g.title, ...g.steps.map((step,i) => (i+1)+'. '+step)].join('\n')
                : 'No matching guide. Open the manual and try a shorter search.' })
            return
          }
        }
      }
    }
    const external = ['server', 'harness'].includes(provider)
    const structured = mode && prompt.startsWith('{')
    const question = !mode && aidIntent(prompt)
    if (!api.browser && !external && provider === 'off' && !question && !structured && !(mode && shortcut(prompt, s.p))) {
      field.value = prompt
      chat.pop()
      return await studioConnections()
    }
    const useBrowserModel =
      provider === 'bundled' &&
      (projectSampleSearch(prompt) ||
        browserItemRequest(prompt) ||
        /from these freesound results/i.test(prompt))
    const searchingMedia =
      /\b(find|search|google|look for)\b/i.test(prompt) && /\b(loops?|samples?|one[- ]shots?)\b/i.test(prompt)
    const direct = structured
      ? JSON.parse(prompt)
      : external || useBrowserModel
        ? null
        : mode
          ? shortcut(prompt, s.p) ||
            (!searchingMedia &&
              !/\b(and|then|also|not|don['’]t|never)\b|[;\n]/i.test(prompt) &&
              exact(prompt, s.p))
          : question
            ? provider === 'off' || (['bundled', 'file'].includes(provider) && question !== 'next')
              ? aidAnswer(aidData(s), question)
              : null
            : theoryAnswer(prompt, s.p)
    const context = controlContext({}, true)
    if (manual?.topics.length) context.manual = manual
    if (external) context.completion = completion.context()
    target.sharedBrowser = context.browser.sharing
    if (external) {
      const devices = await deviceList()
      context.devices = Object.fromEntries(
        Object.entries(devices).map(([k, items]) => [
          k,
          items.slice(0, 32).map((d, i) => ({ index: i + 1, name: d.name })),
        ]),
      )
    }
    if (!external)
      context.previous = chat
        .slice(-4, -1)
        .filter((m) => !m.web)
        .map((m) => m.text.slice(0, 150))
    const style = mascot.prefs()
    const companion = !mode && style.enabled && !manual && !target.sharedBrowser
    if (companion && !direct) {
      context.mascot = persona(style)
      mascot.say('waiting', localLine(style,'waiting','Waiting for a reply.'))
    }
    const result = direct || (await api.ai({ prompt, edit: mode, context, tools }))
    if (chat !== token) return
    if (companion && !dlg.open) mascot.say('idea', localLine(style, 'idea', String(result)))
    if (
      mode &&
      (result?.commands ?? [result]).some(
        (c) => c?.action === 'browser' && ['follow', 'download', 'import'].includes(c.op),
      ) &&
      JSON.stringify(context.browser) !== JSON.stringify(web.context())
    )
      throw Error('Browser results changed. Request again.')
    if (mode && searchingMedia && !structured) {
      const request = result?.commands ?? [result]
      if (request.length !== 1 || request[0]?.action !== 'browser' || request[0]?.op !== 'search')
        throw Error('That search did not return a browser request. Try “Search Google for free samples”.')
    }
    if (!mode) chat.push({ source: direct ? 'Theory tools' : src, text: result, web: target.sharedBrowser, guide: manual?.topics[0]?.id })
    else await propose(result, direct ? 'Studio controls' : src, false, target, prompt)
  } catch (e) {
    if (!mode && !dlg.open) mascot.dismiss()
    if (chat === token) chat.push({ text: e.message })
  } finally {
    busy = false
    bottom()
  }
}
const extensions = createExtensions({
  api, modal, dialog: dlg, icon, esc, toast,
  openAtelier: () => showAtelier(),
  openCircuit: () => circuitShelf(),
  canOpenCircuit: () => true,
  model: () => config.mode === 'off' ? null : modelLabel(),
  ask: (payload) => {
    if (busy || proposal || acting) throw Error('Finish the current assistant request first.')
    return api.ai(payload)
  },
  preview(pkg, values) {
    if (proposal || busy || s.record || fileBusy || dragging || paramStart || acting)
      throw Error('Finish the current edit or recording first.')
    const target = captureTarget()
    const tab = workspace.active
    const staged = previewExtension(s, pkg, values, target.beat, copyScoreParts)
    return {
      labels: staged.labels,
      apply() {
        if (workspace.active !== tab || !currentTarget(target)) throw Error('The project changed. Preview again.')
        if (proposal || busy || s.record || fileBusy || dragging || paramStart || acting)
          throw Error('Finish the current edit or recording first.')
        edit('Extension · ' + pkg.name, () => {
          s.p = staged.p
          s.arm = staged.arm
          fitSequence(s)
          if (staged.selected) {
            select(staged.t, staged.c)
            s.n = staged.n
          }
        }, false)
        if (staged.selected) $('#arrange').revealTrack?.(s.t, s.c)
      },
    }
  },
})
const library = createLibrary({
  api, dialog: dlg, modal, toast, getConfig: () => config,
  openFile: (id) => locked(async () => {
    const result = await api.library('open', id, workspace.active.id)
    if (result) {
      dlg.close()
      await load(result)
    }
  }),
  review: (id) => locked(async () => {
    const found = await api.library('review', id)
    if (!found?.length) throw Error('No compatible plug-in found in that file.')
    pluglist = found
    await showPlugin(0)
  }),
})
function searchStudio() {
  if (dlg.open) {
    $('#findQuery')?.select()
    $('#libQuery')?.select()
    return
  }
  if (!workspaceReady()) return toast('Finish recording or the current edit before searching.')
  const sounds = atelierSounds.map(m => ({
    title: m.name, detail: 'Atelier · ' + m.family, kind: 'Instrument',
    keywords: 'CURE8 Atelier ' + m.description + ' ' + m.family, action: 'atelier:' + m.index,
  }))
  for (const m of circuitModels) sounds.push({
      title: m.source, detail: 'Circuit · ' + m.title, kind: 'Instrument',
      keywords: 'Roland Cloud Circuit ' + m.id + ' ' + m.title + ' ' + m.family, action: 'circuit:' + m.id,
  })
  openFind({ workspace, plugins: pluglist, chat, playing: audio.playing, choose: goToResult, fail, extensions: [...extensions.search(), ...sounds], files: library.search() })
}
function spotlight(el) {
  if (!el) return
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  el.focus({ preventScroll: true })
  el.animate([{ boxShadow: '0 0 0 2px var(--green)' }, { boxShadow: '0 0 0 2px transparent' }], {
    duration: 1450,
  })
}
async function goToResult(r) {
  if (!workspaceReady()) return
  if (r.tabId && r.tabId !== workspace.active.id) workspace.focus(r.tabId)
  if (r.tabId && r.tabId !== workspace.active.id) throw Error('That project was closed.')
  if (s.performance && r.action !== 'performance') await act('performance')
  if (document.body.classList.contains('webWide') && r.kind !== 'Download' && r.action !== 'web')
    $('[data-web="wide"]').click()
  if (r.kind === 'Project') return spotlight($('#projectStrip .selected'))
  if (r.kind === 'File') return library.open(r)
  if (r.kind === 'Download') {
    await web.show()
    return spotlight($$('#webFiles [data-download]').find((x) => x.dataset.download === r.fileId))
  }
  if (Number.isInteger(r.track)) {
    const c = s.p.tracks[r.track]?.clips[r.clip]
    if (!s.p.tracks[r.track] || (r.clip != null && !c)) throw Error('Selection changed. Search again.')
    select(r.track, r.clip ?? 0)
    if (r.note != null) s.n = r.note
    s.tab = 'Clip'
    document.body.classList.remove('fold')
    if (!audio.playing && Number.isFinite(r.beat)) audio.beat = r.beat
    redraw()
    $('#arrange').revealTrack?.(s.t, s.c)
    if (s.n >= 0) $('#rollGrid')?.revealNote?.(s.n)
    return spotlight(
      s.n >= 0 ? $('#notes .note.sel') : $('#arrange .chosen') || $('#arrange .lane.selected .name'),
    )
  }
  if (r.action === 'web') return web.show(true)
  if (r.action === 'tempo') return spotlight($('#bpm'))
  if (r.action === 'voice') return $('#agentTools').click()
  if (r.action === 'assistant' || r.action === 'changes' || r.kind === 'Message') {
    document.body.classList.remove('noside')
    historyMode = r.action === 'changes'
    redraw(true)
    return spotlight(
      r.kind === 'Message' ? $('#thread').children[r.message] : historyMode ? $('#thread h2') : $('#prompt'),
    )
  }
  if (r.part) setPart(s, r.part)
  if (r.action) await act(r.action)
  if (r.focus) spotlight($(r.focus))
}
function activate(tab) {
  if (tab === 'Visuals') {
    if (s.tab !== 'Visuals') s.visBefore = s.tab
    if (s.performance) {
      s.performance = false
      $('#performance').hidden = true
      bar(s)
    }
  }
  s.tab = tab
  document.body.classList.remove('fold')
  detail(s)
}
function addTrack(t) {
  s.p.tracks.push(t)
  select(s.p.tracks.length - 1)
  requestAnimationFrame(() => {
    $('#arrange').revealTrack(s.t)
  })
}
let sequenceTimers = []
function stopSequence() {
  for (const timer of sequenceTimers) clearTimeout(timer)
  sequenceTimers = []
  document.querySelectorAll('.sequence .on').forEach((el) => el.classList.remove('on'))
}
function playSequence() {
  if (sequenceTimers.length) {
    stopSequence()
    return
  }
  if (!s.progression.length) return toast('Choose chords or a preset first.')
  const duration = (s.chordBeats * 60) / s.p.bpm
  const chords = voicedChords(s)
  chords.forEach(({ pitches }, idx) => {
    sequenceTimers.push(
      setTimeout(
        () => {
          document
            .querySelectorAll('.sequence button')
            .forEach((el, i) => el.classList.toggle('on', i === idx))
          audio.listen(track('Preview', 'piano', 0), pitches, 0.72, Math.min(2, duration * 0.9))
        },
        idx * duration * 1000,
      ),
    )
  })
  sequenceTimers.push(setTimeout(stopSequence, chords.length * duration * 1000))
}
function progressionMelody(p, start) {
  if (!s.progression.length) return pattern(p, 'lead', start, 4, s.t % 3)
  const notes = [],
    len = s.chordBeats
  s.progression.forEach((degree, j) => {
    const offsets = j === s.progression.length - 1 ? [2, 1, 0] : j % 2 ? [4, 2, 1, 2] : [0, 2, 4, 5]
    const count = Math.min(2 * len, offsets.length)
    for (let k = 0; k < count; k++) {
      const pitch = step(p, degree + offsets[k], 4)
      const dur = k === count - 1 ? len - (k * len) / 4 : len / 4
      notes.push(
        note(pitch > 83 ? pitch - 12 : pitch, j * len + (k * len) / 4, dur * 0.85, k === 0 ? 0.82 : 0.65),
      )
    }
  })
  return clip('Answer', start, len * s.progression.length, notes)
}
function insertProgression() {
  stopSequence()
  if (!s.progression.length) return toast('Choose chords or a preset first.')
  const p = s.p,
    seq = voicedChords(s),
    notes = [],
    names = []
  seq.forEach((a, j) => {
    names.push(a.label)
    for (const pitch of a.pitches) notes.push(note(pitch, j * s.chordBeats, s.chordBeats, 0.65))
  })
  edit(
    'Insert progression',
    () =>
      addTrack(
        track('Chords', 'piano', p.tracks.length, [
          clip(names.join(' · '), Math.floor(audio.now() / 4) * 4, seq.length * s.chordBeats, notes),
        ]),
      ),
    false,
  )
  activate('Score')
}
function preview(pitches) {
  return audio.listen(track('Preview', 'piano', 0), pitches, 0.7, 0.85)
}
function newClip(at = Math.floor(audio.now() / 4) * 4) {
  edit(
    'New clip',
    () => {
      if (!T() || T().instrument === 'audio') addTrack(track('Keys', 'piano', s.p.tracks.length))
      T().clips.push(clip('New phrase', at, 16))
      select(s.t, T().clips.length - 1)
    },
    false,
  )
  activate(s.tab === 'Score' ? 'Score' : 'Clip')
}
async function decode(bytes) {
  if (!bytes?.length) throw Error('Audio data unavailable.')
  const ctx = audio.ensure()
  if (isCAF(bytes)) return decodeCAF(ctx, bytes)
  return isAIFF(bytes)
    ? decodeAIFF(ctx, bytes)
    : ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
}
// Web Add/import resolves the insertion point after decode. A dragged beat remains exact.
function webBeat(beat) {
  if (beat != null) return beat
  return audio.playing ? Math.ceil((audio.now() + (0.12 * s.p.bpm) / 60) / 4) * 4 : snapBeat(audio.now(), s)
}
async function putAudio(
  { id, name, bytes, sample, recorded },
  relink = false,
  start = audio.now(),
  target = -1,
  decoded,
) {
  const buf = decoded ?? await decode(bytes)
  start = webBeat(start)
  media.set(id, buf)
  edit(
    relink ? 'Relink sample' : 'Add audio',
    () => {
      if (relink && C()) {
        const c = C()
        for (const key of ['takeId', 'takeRole', 'takeMode', 'takePart', 'takeGuess', 'takeMethod'])
          delete c[key]
        c.audioId = id
        c.fileName = name
        c.offline = false
        return
      }
      const c = {
        ...clip(name, start, (buf.duration * s.p.bpm) / 60),
        audioId: id,
        offset: 0,
        fileName: name,
      }
      if (recorded)
        Object.assign(c, {
          takeId: crypto.randomUUID(),
          takeRole: 'raw',
          takeMode: recorded.mode,
          takeMethod: recorded.method,
          takePart: recorded.part,
        })
      if (target >= 0 && s.p.tracks[target]) {
        s.p.tracks[target].clips.push(c)
        select(target, s.p.tracks[target].clips.length - 1)
      } else {
        const t = track(name, 'audio', s.p.tracks.length, [c])
        t.volume = sample ? -9 : 0
        t.fx.reverb = 0
        t.fx.cutoff = 20000
        addTrack(t)
      }
    },
    true,
    !relink && target < 0,
  )
  return start
}
async function load(result) {
  if (!result) return
  if (result.audio) return putAudio(result.audio, false, snapBeat(audio.now(), s))
  if (result.existing) return workspace.focus(result.existing)
  const p = normalize(result.project),
    failures = new Set()
  for (const t of p.tracks)
    for (const c of t.clips)
      if (c.audioId && !media.has(c.audioId)) {
        try {
          if (!failures.has(c.audioId)) media.set(c.audioId, await decode(await api.load(c.audioId)))
        } catch {
          failures.add(c.audioId)
        }
        if (failures.has(c.audioId)) c.offline = true
      }
  if (result.imported)
    p.tracks.forEach((t, i) =>
      t.clips.forEach((c, j) => {
        if (result.project.tracks[i].clips[j]._wholeAsset && media.has(c.audioId))
          c.duration = (media.get(c.audioId).duration * p.bpm) / 60
      }),
    )
  const missing = p.tracks.reduce((n, t) => n + t.clips.filter((c) => c.offline).length, 0)
  const warnings = p.warnings.slice()
  p.warnings = []
  if (missing)
    warnings.unshift(
      missing + ' offline audio clips. Select an offline clip and use Relink to locate its file.',
    )
  const state = initialState(p)
  state.t = 0
  state.dirty = !!result.dirty
  audio.invalidate(p)
  workspace.add(result.id, state)
  $('#status').textContent = 'Opened ' + p.name
  if (result.imported || warnings.length) {
    let notes = 0,
      clips = 0
    for (const t of p.tracks)
      for (const c of t.clips) {
        clips++
        notes += c.notes.length
      }
    modal(
      'Import report',
      `${result.imported ? '<p class="cut">' + esc(result.imported) + '</p>' : ''}<p>${p.tracks.length} tracks · ${clips} clips · ${notes.toLocaleString()} notes · ${bars(p)} bars · ${p.bpm} BPM</p><div class="list">${warnings.map((w) => '<p>' + esc(w) + '</p>').join('')}</div>
      <div class="row">${result.imported ? btn('saveImport', 'Save', '', 'Save as .cure8…') : ''}<span class="push"></span>${btn('dismiss', 'Check', '', 'Continue', 'primary')}</div>`,
    )
  }
}
function checkMedia(p) {
  const keys = sidechainSources(p)
  const missing = p.tracks
    .filter((t,i) => audible(p, t) || keys.has(i))
    .flatMap((t) => t.clips.filter((c) => c.offline || (c.audioId && !media.has(c.audioId))))
  if (missing.length)
    throw Error('Relink ' + missing.length + ' offline clips before rendering. Check sidechain tracks too.')
}
async function locked(fn) {
  if (fileBusy) throw Error('A file operation is still in progress.')
  fileBusy = true
  await api.guard(true)
  $('#projects').inert = true
  document.querySelector('main').inert = true
  $('#bar').inert = true
  try {
    return await fn()
  } finally {
    fileBusy = false
    $('#projects').inert = false
    document.querySelector('main').inert = false
    $('#bar').inert = false
    await api.guard(!!s.record)
  }
}
async function insertDownload(fn, beat = 0, transcription = false) {
  if (s.record) throw Error('Finish recording before importing.')
  const result = await fn()
  const source = result.audio ? null : normalize(result.midi)
  if (source && !source.tracks.some((t) => t.clips.some((c) => c.notes?.length)))
    throw Error('No notes in that file.')
  const incoming = source?.tracks || []
  if (s.p.tracks.length + (source ? incoming.length : 1) > 1024)
    throw Error('Adding these parts exceeds the track limit.')
  let items = source ? 0 : 1
  for (const t of [...s.p.tracks, ...incoming]) items += trackUnits(t)
  if (items > 1500000) throw Error('This file would exceed the project size limit.')
  if (result.audio) return putAudio(result.audio, false, beat)
  // Transcriptions follow the original recording in seconds. Downloaded
  // MIDI patterns follow the project's beat grid at the insertion point.
  beat = webBeat(beat)
  const factor = transcription ? s.p.bpm / source.bpm : 1
  for (const t of incoming)
    for (const c of t.clips) {
      c.start = beat + c.start * factor
      c.duration *= factor
      for (const n of c.notes) {
        n.start *= factor
        n.duration *= factor
      }
    }
  edit(
    transcription ? 'Import MIDI transcription' : 'Import MIDI download',
    () => {
      const first = s.p.tracks.length
      s.p.tracks.push(...incoming)
      select(first)
      s.tab = 'Clip'
    },
    false,
    true,
  )
  $('#arrange').revealTrack(s.t, s.c)
  return beat
}
const openStems = stemPanel({
  modal,
  toast,
  getTab: () => workspace.active,
  add: (fn) => locked(() => insertDownload(fn, 0, true)),
})
function workspaceReady() {
  return !s.record && !fileBusy && !dragging && !paramStart && !dlg.open && !acting
}
function startWorkspace() {
  return createWorkspace(s, {
    toast,
    fail,
    drag,
    select,
    redraw,
    ready: workspaceReady,
    reordered() {
      revision++
    },
    blank: () => fileAction('new'),
    close: (id) => run('closeDoc:' + id),
    park(t) {
      stopSequence()
      for (const k of held.keys()) keyUp(k)
      if (proposal) {
        proposal = null
        toast('Switched projects. Pending edit discarded.')
      }
      if (busy) void api.cancel()
      t.undo = undo
      t.redo = redo
      t.chat = chat
      s.performance = false
      $('#performance').hidden = true
    },
    activate(t) {
      revision++
      s = t.state
      requestAnimationFrame(() => lessons?.refresh())
      web?.activate(t)
      undo = t.undo
      redo = t.redo
      chat = t.chat
      loaded = null
      historyMode = false
      $('#status').textContent = s.p.name
    },
    insert(placement, label) {
      edit(
        label,
        () => {
          select(...placement.apply())
          placement.choose?.()
          s.tab = 'Clip'
        },
        false,
      )
      toast(label + ' · ' + s.p.name)
    },
  })
}
async function workspaceAction(a, arg) {
  if (s.record || fileBusy || dragging || paramStart) return toast('Finish the current operation first.')
  if (a === 'focus') return workspace.focus(arg)
  if (a === 'focusPeer') return workspace.swap()
  if (a === 'closeDoc') return locked(() => workspace.close(arg))
  if (a === 'cycle') return workspace.cycle(+arg)
  if (a === 'copy' || a === 'copyLane') return workspace.copy(a === 'copyLane')
  if (a === 'paste') return workspace.paste()
  if (a === 'pair') {
    if (workspace.tabs.length === 1) await locked(() => fileAction('new'))
    workspace.pair(arg)
  }
}

async function createPractice() {
  const original = workspace.active
  const copy = structuredClone(s.p)
  copy.name = copy.name.slice(0, 136) + ' · Practice'
  copyScoreParts(s.p, copy)
  const idList = copy.tracks.flatMap(t => [...t.clips, ...(t.frozen?.clips || [])].map(c => c.audioId).filter(Boolean))
  const r = await api.project('new', original.id)
  if (!r) throw Error('Could not open the practice copy.')
  try {
    if (idList.length) await api.share(r.id, [...new Set(idList)])
    const state = initialState(copy)
    state.t = s.t
    state.c = s.c
    workspace.add(r.id, state)
    if (workspace.peer) workspace.pair()
    return { original, tab: workspace.active }
  } catch (err) {
    if (workspace.active === original) await api.closeDoc(r.id)
    throw err
  }
}
async function resetStudio(arg) {
  if (arg !== 'confirm') return confirmReset(modal)
  if (busy || acting || fileBusy || s.record) throw Error('Finish the current task first.')
  automatic = false
  proposal = null
  dlg.inert = true
  try {
    if (!api.browser) {
      if (config.bridge.enabled) config.bridge = await api.bridge('stop')
      config = await api.model(!config.lite && config.bundled ? 'bundled' : 'off')
    }
    historyLimits = await resetWriting(workspace, completion, resetAudio)
    dlg.close()
    toast('Studio settings restored')
  } finally {
    dlg.inert = false
    redraw(true)
  }
}
async function fileAction(a, format, progress) {
  if (s.record) return toast('Stop recording first.')
  if (['open', 'folder', 'new', 'demo', 'recover'].includes(a)) {
    if (a === 'recover') {
      const files = await api.recentRecovery()
      if (!files.length) return toast('No recovery copies yet.')
      return modal(
        'Recover a project',
        '<p>Open a recovery copy in its own tab. Your open projects stay in place.</p><div class="list">' +
          files
            .map((o) =>
              btn(
                'recoverDoc:' + o.key,
                'History',
                '',
                new Date(o.time).toLocaleString() + ' · ' + (o.bytes / 1048576).toFixed(2) + ' MB',
              ),
            )
            .join('') +
          '</div>',
      )
    }
    const r = await api.project(a, workspace.active.id)
    if (!r) return
    if (a === 'open' || a === 'folder') return load(r)
    const p = a === 'demo' ? demo() : project()
    if (a === 'new') p.tracks.push(track('Piano', 'piano', 0))
    if (a === 'new') {
      const taken = new Set(workspace.tabs.map((t) => t.state.p.name))
      let n = 1
      while (taken.has(p.name)) p.name = 'Untitled ' + ++n
    }
    await load({ project: p, id: r.id })
    if (a === 'demo') {
      select(2)
      redraw()
    }
  } else if (a === 'save' || a === 'as') {
    const v = revision,
      name = await api.save(s.p, a === 'as', workspace.active.id)
    if (name && v === revision) {
      s.dirty = false
      workspace.names()
      bar(s)
      toast((api.browser ? 'Download requested · ' : 'Saved ') + name)
    } else if (name) api.changed(true, workspace.active.id)
  } else if (a === 'audio' || a === 'relink') {
    const r = await api.audio(workspace.active.id)
    if (r) await putAudio(r.audio, a === 'relink')
  } else if (a === 'mid') {
    if (await api.midi(s.p)) toast('Saved MIDI. Audio clips are excluded.')
  } else {
    const p = branchProject(s.p)
    if (a === 'stem') {
      if (!T()) return
      selectStem(p, s.t)
      p.name += ' - ' + T().name
    }
    checkMedia(p)
    audio.stop()
    bar(s)
    toast('Rendering ' + p.name + '…')
    if (format) {
      const plan = renderPlan(p, format)
      const { encodeAudio } = await import('./audio-encode.js')
      const buffer = await render(p, format.rate, plan.seconds)
      progress.signal.throwIfAborted()
      const bytes = await encodeAudio(buffer, format, progress)
      progress.signal.throwIfAborted()
      progress.saving()
      const saved = await api.audioExport('single', { name: p.name, format: format.format, bytes })
      if (saved) toast(api.browser ? formatLabels[format.format] + ' download requested' : 'Exported ' + saved)
      return !!saved
    }
    const bytes = await encodeMix(await render(p))
    const saved = await api.render(p.name, bytes)
    if (saved) toast(api.browser ? 'WAV download requested' : 'Exported WAV')
    return !!saved
  }
}

let midi,
  inputId = '',
  outputId = '',
  midiId = 'all',
  midiChannel = 0,
  held = new Map(),
  rec,
  pluglist = [],
  loaded,
  params = {},
  preset
async function connectMidi() {
  if (!navigator.requestMIDIAccess) return
  try {
    midi ??= await navigator.requestMIDIAccess({ sysex: false })
    const refresh = () => {
      for (const [k, entry] of held) {
        if (entry.portId && midi.inputs.get(entry.portId)?.state !== 'connected') keyUp(k)
      }
      for (const port of midi.inputs.values())
        port.onmidimessage = (e) => {
          // A dedicated note source is captured alongside the WAV. Avoid
          // playing the same input through the armed track and into the mic.
          if (rec?.settings?.port?.id === port.id) return
          if (midiId !== 'all' && midiId !== port.id) return
          if (voiceEcho(port, e.data)) return
          const [st, k, v] = e.data
          if (!midiChannelMatch(st, midiChannel)) return
          if ((st & 240) === 144 && v) keyDown(k, v / 127, port.id)
          else if (((st & 240) === 128 || (st & 240) === 144) && held.get(k)?.portId === port.id) keyUp(k)
        }
      $('#deviceStatus').textContent = midi.inputs.size + ' MIDI in · ' + midi.outputs.size + ' out'
    }
    midi.onstatechange = refresh
    refresh()
  } catch (error) {
    console.warn('MIDI access', error.message)
    $('#deviceStatus').textContent = 'MIDI unavailable'
  }
}
let takeTimer
function queueLiveUpdate() {
  if (!s.liveTake || takeTimer) return
  takeTimer = setTimeout(() => {
    takeTimer = null
    if (s.liveTake) updateTake(performance.now(), audio.now(), true)
  }, 30)
}
function keyDown(k, v = 0.77, portId) {
  const t = s.p.tracks[s.arm] || T()
  if (!t || held.has(k)) return
  const start = audio.now()
  const pitch = lockedPitch(s, k, t)
  held.set(k, { start, v, pitch, portId })
  queueLiveUpdate()
  audio.listen(t, [pitch], v, 0.48)
}
function keyUp(k) {
  const entry = held.get(k)
  if (!entry) return
  held.delete(k)
  queueLiveUpdate()
  if (rec?.midi)
    rec.notes.push(
      note(
        entry.pitch,
        Math.max(0, entry.start - rec.start),
        Math.max(0.08, audio.now() - entry.start),
        entry.v,
      ),
    )
}
const correctionService = {
  model: () => config?.mode && config.mode !== 'off' ? modelLabel() : null,
  async ask(payload, signal) {
    signal.throwIfAborted()
    if (busy) throw Error('Wait for the current model request to finish.')
    busy = true
    const cancel = () => api.cancel().catch(() => {})
    signal.addEventListener('abort', cancel, { once: true })
    try {
      return await api.ai(payload)
    } finally {
      signal.removeEventListener('abort', cancel)
      busy = false
    }
  },
}
const takes = createTakeStudio({
  api,
  nextLayer: (start, part) => microphoneDialog({ start, part }),
  correctionModel: () => correctionService.model(),
  correctAsk: (payload, signal) => correctionService.ask(payload, signal),
  dialog: dlg,
  modal,
  opts,
  btn,
  icon,
  esc,
  edit,
  select,
  state: () => s,
  selectClip: C,
  tabId: () => workspace.active.id,
  locked,
  toast,
  activate,
  setPart,
})
window.addEventListener('pagehide', () => {
  takes.stopAudition()
  rec?.monitor?.detachPort()
})
async function availableDevices() {
  return (await navigator.mediaDevices?.enumerateDevices?.().catch(() => [])) ?? []
}
async function microphoneDialog(layer) {
  const devices = await availableDevices()
  const inputs = devices.filter((d) => d.kind === 'audioinput' && d.deviceId)
  if (inputId && !inputs.some(d => d.deviceId === inputId))
    inputs.push({deviceId: inputId, label: 'Disconnected · choose another device'})
  takes.setup(inputs, inputId, [...(midi?.inputs.values() || [])], [...(midi?.outputs.values() || [])], layer)
}
async function importVoice(file, settings) {
  if (!file || s.record || settings.port) throw Error('Choose an audio file with internal note tracking.')
  if (s.p.tracks.length >= 1024) throw Error('Track limit reached.')
  const start = settings.layerStart ?? snapBeat(audio.now(), s)
  if (audio.playing || audio.preparing) audio.stop()
  const original = await decode(file.bytes)
  if (original.numberOfChannels > 2 || original.length > 64000000)
    throw Error('Choose a shorter mono or stereo recording.')
  const wave = String.fromCharCode(...file.bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...file.bytes.slice(8, 12)) === 'WAVE'
  // Take export always writes WAV. Preserve existing PCM sources verbatim
  // and convert other formats once, without changing the selected file.
  const bytes = wave ? file.bytes : await encodeMix(original)
  const name = wave ? file.name : file.name.replace(/\.[^.]+$/, '') + '.wav'
  const id = await api.stash(bytes, workspace.active.id)
  const recorded = { ...settings, mode: settings.mode === 'audio' ? 'audio' : 'post' }
  await putAudio({id,name,bytes,recorded},false,start,-1,wave ? original : undefined)
  activate('Clip')
  $('#arrange').revealTrack?.(s.t, s.c)
  if (recorded.mode !== 'audio' || settings.denoise)
    await takes.complete(C(), null, settings.pitch, settings.performance, settings.correction, settings.denoise, settings.sketch)
  else toast('Original audio imported · Review take for MIDI and cleanup')
}
async function openTracePanel() {
  if (s.record || fileBusy || acting || dragging || paramStart) throw Error('Finish the current edit first.')
  const project = s.p, version = revision, tab = workspace.active, clip = C()
  const selection = clip?.audioId && !clip.offline && media.has(clip.audioId)
    ? { clip, buffer: media.get(clip.audioId) } : null
  const start = webBeat()
  const check = () => {
    if (s.p !== project || workspace.active !== tab || revision !== version || s.record)
      throw Error('Project changed. Save your MIDI file or reopen Trace.')
  }
  const { openTrace } = await import('./trace-panel.js')
  check()
  audio.stop()
  bar(s)
  openTrace({
    project, selection, modal, dialog: dlg, api, esc, deviceId: inputId,
    service: correctionService, ctx: audio.ensure(), level: () => db(project.master),
    commit: ({ tracks, raw, bytes, existing, alive }) => locked(async () => {
      check()
      if (!alive()) return
      const all = [...project.tracks, ...tracks]
      if (all.length > 256 || all.reduce((sum, t) => sum + trackUnits(t), 0) > 1500000)
        throw Error('Make room in this project before adding Trace tracks.')
      for (const t of tracks) t.clips[0].start = existing ? selection.clip.start : start
      tracks[0].mute = existing
      const apply = () => edit('Add Trace transcription', () => {
        const index = project.tracks.length
        project.tracks.push(...tracks)
        select(index, 0)
        fitSequence(s)
      }, true, true)
      if (existing) apply()
      else if (!(await commitPrint({
        api, tab: tab.id, project, additions: tracks, bytes, buffer: raw, media,
        active: alive, check, apply,
      }))) return
      dlg.close()
      toast(existing ? 'Added a muted MIDI draft beside the original clip.' : 'Added editable MIDI and a muted source recording.')
    }),
  })
}
async function audioToMidi(mode) {
  const c = C(),
    buf = media.get(c?.audioId)
  if (!buf || c.offline) throw Error('Select an audio clip on the timeline first.')
  if (!mode)
    return modal(
      'Convert audio to MIDI',
      `<p>${esc(c.name)} · ${((c.duration * 60) / s.p.bpm).toFixed(1)} seconds</p>
    ${btn('trace','AudioLines','Edit pitch and note boundaries before adding MIDI','Trace · Edit single notes')}
    <div class="transcribeModes">${[
      ['melody', 'Music2', 'Melody', 'Single instruments, bass or singing'],
      ['harmony', 'Piano', 'Harmony', 'Sustained notes and simple chords'],
      ['drums', 'Disc3', 'Drums', 'Kick, snare and hi-hat patterns'],
    ]
      .map(
        ([m, img, title, desc]) =>
          `<button data-do="transcribe:${m}">${icon(img)}<span><b>${title}</b><small>${desc}</small></span>${icon('ArrowRight')}</button>`,
      )
      .join('')}</div>
    <label><input type="checkbox" id="convertSnap"> Snap notes to the current grid</label>
    <p>Creates an editable MIDI draft on a muted track at the same position. Overlapping sounds can produce extra notes. For a full mix, try Stem Lab first.</p>`,
    )
  const grid = dlg.open && $('#convertSnap')?.checked ? s.grid : 0
  if (s.p.tracks.length >= 1024) throw Error('Track limit reached.')
  const controller = new AbortController()
  modal(
    'Reading ' + mode,
    '<p>Analyzing audio locally…</p><progress id="convertProgress" max="1" value="0"></progress><div class="row"><span class="push"></span><button id="cancelConvert">Cancel</button></div>',
  )
  const progress = $('#convertProgress')
  const cancel = () => controller.abort()
  dlg.addEventListener('cancel', cancel)
  $('#cancelConvert').onclick = cancel
  dlg.querySelector('[data-do="dismiss"]').onclick = cancel
  try {
    const source = transcriptionSource(buf, c, (c.duration * 60) / s.p.bpm)
    const result = await transcribe(source.buffer, {
      mode,
      grid,
      bpm: s.p.bpm,
      duration: c.duration,
      offset: source.offset,
      signal: controller.signal,
      onProgress: (x) => (progress.value = x),
    })
    controller.signal.throwIfAborted()
    if (!result.notes.length) throw Error('No notes detected. Try a different mode or a clearer recording.')
    const midi = track(
      c.name.slice(0, 130) + ' · ' + mode,
      mode === 'drums' ? 'drums' : 'piano',
      s.p.tracks.length,
      [clip(c.name.slice(0, 140) + ' · MIDI', c.start, result.duration, result.notes)],
    )
    midi.mute = true
    if (s.p.tracks.reduce((n, t) => n + trackUnits(t), trackUnits(midi)) > 1500000)
      throw Error('Project size limit reached.')
    edit(
      'Audio to MIDI',
      () => {
        addTrack(midi)
        s.tab = 'Clip'
      },
      false,
      true,
    )
    activate('Clip')
    toast(
      result.notes.length +
        (result.notes.length === 1 ? ' note' : ' notes') +
        ' · Unmute the new track to hear the MIDI.',
    )
  } catch (e) {
    if (e.name !== 'AbortError') throw e
  } finally {
    dlg.removeEventListener('cancel', cancel)
    dlg.close()
  }
}
async function toggleFreeze() {
  const i = s.t,
    t = T()
  if (!t) throw Error('Select a MIDI track first.')
  let replacement
  if (t.frozen) replacement = thawTrack(t)
  else {
    const rev = revision,
      tab = workspace.active
    $('#status').textContent = 'Freezing ' + t.name + '…'
    try {
      const frozen = await freezeTrack(s.p, i, (bytes) => api.stash(bytes, tab.id), audio.ensure().sampleRate)
      if (rev !== revision || tab !== workspace.active || s.p.tracks[i] !== t)
        throw Error('Track changed during freeze. Try again.')
      media.set(frozen.track.clips[0].audioId, frozen.buffer)
      replacement = frozen.track
    } finally {
      $('#status').textContent = 'Ready'
    }
  }
  edit(
    t.frozen ? 'Unfreeze MIDI track' : 'Freeze MIDI track',
    () => {
      if (s.arm === i) s.arm = -1
      s.p.tracks[i] = replacement
      select(i)
      s.tab = 'Clip'
    },
    false,
  )
  activate('Clip')
  $('#arrange').revealTrack?.(i, 0)
}
async function record(
  sourceStream,
  newMic = false,
  settings = { mode: 'audio', part: 'auto', method: 'melody' },
) {
  if (s.record) return finishRecording()
  if (audio.backward) audio.stop()
  s.resumeBackward = false
  if (!newMic && (s.arm < 0 || !s.p.tracks[s.arm]))
    return modal(
      'Record a take',
      `<p>Arm a track using R in the track header or choose a new track.</p><div class="row">${btn('recmidi', 'Piano', '', 'New MIDI track') + btn('mic', 'Mic', '', 'Record microphone')}</div>`,
    )
  if (newMic && s.p.tracks.length >= 1024) throw Error('Track limit reached.')
  const t = newMic ? null : s.p.tracks[s.arm],
    midiTrack = !newMic && t.instrument !== 'audio'
  if (settings.port?.state === 'disconnected') throw Error('Reconnect the MIDI input or choose CURE8 tracking.')
  if (t?.frozen) throw Error('Unfreeze this track before recording.')
  const tap = midiTrack
    ? null
    : await captureMicrophone(
        audio.ensure(),
        inputId,
        () => {
          if (rec?.tap === tap && !fileBusy) run('record')
        },
        sourceStream,
      )
  let monitor
  const wasPlaying = audio.playing
  try {
    if (tap) {
      if (s.performance) {
        s.performance = false
        $('#performance').hidden = true
      }
      activate('Clip')
      monitor = monitorTake($('#takeMonitor'), tap, audio.ensure().sampleRate, s.p.bpm, settings, icon)
    }
    if (settings.layerStart != null) {
      audio.stop()
      audio.beat = settings.layerStart
    }
    if (!audio.playing) {
      await audio.prepare(s.p)
      audio.play(s.p)
    }
    rec = { midi: midiTrack, start: audio.now(), i: newMic ? -1 : s.arm, notes: [], tap, settings, monitor }
    if (tap) {
      const when = audio.anchor + rec.start * audio.sec
      monitor.start(audio.ensure(), when)
      tap.start(when, settings.mode === 'live')
    }
    s.recordingMic = !!tap
    s.record = audio.recording = true
  } catch (e) {
    if (tap && rec?.tap === tap) rec = null
    if (!wasPlaying) audio.stop()
    monitor?.cancel()
    tap?.release()
    throw e
  }
  if (s.tab === 'Score' && midiTrack) {
    select(s.arm)
    s.score.page = 0
    s.liveTake = { name: 'Recording', notes: [], start: rec.start, duration: 4 }
    detail(s)
  }
  bar(s)
  $('#status').textContent = 'Recording ' + (t?.name || 'microphone') + ' · Press Space to finish'
}
let lastDraw = 0,
  liveStamp = ''
function updateTake(ms, at, force = false) {
  if (!rec?.midi || !s.liveTake || (!force && ms - lastDraw < 130)) return
  lastDraw = ms
  const beat = at - rec.start
  const stamp = [
    rec.notes.length,
    ...held.keys(),
    held.size ? Math.floor(beat * 4) : Math.floor(beat / 4),
  ].join(':')
  if (!force && liveStamp === stamp) return
  liveStamp = stamp
  const current = [...held.values()].map((e) =>
    note(e.pitch, Math.max(0, e.start - rec.start), Math.max(0.125, at - e.start), e.v),
  )
  s.liveTake.notes = [...rec.notes, ...current]
  s.liveTake.duration = Math.max(4, Math.ceil((beat + 0.125) / 4) * 4)
  s.score.page = Math.floor(beat / (s.score.size * 4))
  paintScore(s)
}
async function finishRecording() {
  if (!s.record) return
  for (const k of held.keys()) keyUp(k)
  const take = rec
  take.monitor?.detachPort()
  rec = null
  if (s.liveTake) {
    s.liveTake = null
    liveStamp = ''
    detail(s)
  }
  const end = audio.now()
  s.recordingMic = false
  s.record = audio.recording = false
  audio.stop()
  bar(s)
  $('#status').textContent = 'Recording stopped'
  if (take.midi) {
    if (!take.notes.length) return toast('No MIDI notes received. Use A S D F G H J or a MIDI input.')
    edit(
      'Record MIDI',
      () => {
        const t = s.p.tracks[take.i]
        t.clips.push(clip('MIDI take', take.start, Math.max(0.25, end - take.start), take.notes))
        select(take.i, t.clips.length - 1)
      },
      false,
    )
  } else {
    let bytes
    try {
      bytes = await take.tap.finish()
    } catch (e) {
      take.monitor?.cancel()
      throw e
    }
    const firstPass = take.monitor?.stop()
    await putAudio(
      {
        bytes,
        id: await api.stash(bytes, workspace.active.id),
        name: 'Mic take.wav',
        recorded: take.settings,
      },
      false,
      take.start,
      take.i,
    )
    activate('Clip')
    $('#arrange').revealTrack?.(s.t, s.c)
    if (take.settings.mode !== 'audio' || take.settings.denoise)
      await takes.complete(C(), firstPass, take.settings.pitch, take.settings.performance, take.settings.correction, take.settings.denoise, take.settings.sketch)
    else toast('Original WAV saved to your project · Review take for MIDI and cleanup')
    if (take.tap.interrupted) toast('Recording stopped early. Saved the audio received so far.')
    else if (take.tap.maximum < 0.0001) toast('Take saved, but no signal detected. Check your recording input.')
  }
}
async function settings() {
  if (!api.browser) await connectMidi()
  const devices = await availableDevices()
  const ctx = audio.ensure()
  config = await api.config()
  modal(
    'Studio settings',
    `${deviceTools({btn,ctx})}
 <div class="row">${btn('renderOptions','AudioLines','','Render options')}<span class="muted">Audio format, quality and levels</span></div>
 ${api.browser ? `<hr><div class="row">${btn('help','CircleHelp','','Browser guide')}${btn('clearRecovery','Trash2','','Clear recovery copies')}</div>` : `<hr style="margin-top:18px"><label>AI connections　·　${esc(modelLabel())}</label>
 <div class="row">${btn('connections', 'Plug2', 'Connect agents and models', 'Manage connections', 'primary')}<span class="push"></span><span class="muted">${config.lite ? 'Lite' : 'Full'} · ${config.bridge.enabled ? 'Bridge on' : 'Bridge off'}</span></div>`}
 <hr>${languageControl()}
 <div class="row">${btn('writing','Sparkles','','Writing tools') + btn('historySettings','History','','History settings') + btn('studioReset','RotateCcw','','Restore defaults')}</div>
 <hr><div class="row">${tipsToggle()}<span class="muted">Show inline tips in Theory aids across projects</span></div>
 <div class="row">${btn('themes', 'Palette', 'Customize colors and backgrounds', 'Theme studio')}<span class="muted">Colors, wallpapers and theme files</span></div>
 <hr><div class="row"><span class="muted">cure8daw ${esc(config.version)} · ${esc(config.system)}</span>${btn('updates', 'RefreshCw', 'Check releases', 'Install, update or remove')}<span class="push"></span>${btn('dismiss', null, '', 'Done', 'primary')}</div>`,
  )
  attachDeviceTools({
    dialog: dlg, ctx, opts, devices, access: midi, enumerate: availableDevices,
    current: () => ({ input: inputId, output: outputId, midi: midiId, channel: midiChannel }),
    select: selectDevice, reset: resetDevices,
  })
}
async function scanVX(mode) {
  loaded = undefined
  pluglist = await api.scan(mode)
  return pluglist.find(isVX)
}
async function showVX(choice) {
  if (!config.windows) return pluginDialog()
  const item = choice || pluglist.find(isVX) || (await scanVX())
  const bank = await api.proteus('current')
  return proteusPanel({
    modal,
    dlg,
    api,
    item,
    bank,
    tracks: s.p.tracks,
    selected: s.t,
    scan: scanVX,
    render: (vx) => locked(() => freeze(vx)),
  })
}
function showAtelier(arg) {
  return openBank({ index: Number(arg) || 0 })
}
async function openBank({ model, index, sampler = false }) {
  if (s.record || fileBusy || acting || dragging || paramStart)
    throw Error('Finish the current edit or recording first.')
  const project = s.p,
    version = revision,
    tab = workspace.active
  const { openSoundBank } = await import('./bank.js')
  const check = () => {
    if (revision !== version || s.p !== project || workspace.active !== tab || s.record)
      throw Error('The project changed. Open the instrument again.')
  }
  check()
  openSoundBank({
    model,
    sampler,
    audioClip: sampler && C()?.audioId && media.has(C().audioId)
      ? { clip: C(), buffer: media.get(C().audioId) } : null,
    index,
    api,
    modal,
    dialog: dlg,
    project,
    selected: s.t,
    getAudio: () => audio.ensure(),
    level: () => db(s.p.master),
    decode,
    back: () => run(sampler ? 'tabDevice' : model ? 'circuit:' + model.id : 'extensions'),
    voice: sampler && {
      service: correctionService,
      recordingBeat: () => audio.playing && !audio.backward ? audio.now() : null,
      getBuffer: c => media.get(c.audioId),
      deviceId: inputId,
      windows: !api.browser && config.windows,
      bridge: () => !api.browser && config?.bridge?.enabled && config.bridge.sessionId,
      connect(session) {
        samplerSession = session
        return () => { if (samplerSession === session) samplerSession = null }
      },
      commit: (build, active) => locked(async () => {
        check()
        if (!active()) return
        const { additions, bytes, buffer } = build(webBeat())
        const tracks = [...project.tracks, ...additions]
        if (tracks.length > 256 || tracks.reduce((sum, t) => sum + trackUnits(t), 0) > 1500000)
          throw Error('Make room for the sampler tracks before adding this part.')
        const accepted = await commitPrint({
          api, tab: tab.id, project, additions, bytes, buffer, media, active, check,
          apply: () => edit('Add voice sampler part', () => {
            project.tracks.push(...additions.slice(0, -1))
            addTrack(additions.at(-1))
            fitSequence(s)
          }, true, true),
        })
        if (accepted) {
          dlg.close()
          toast('Added voice sampler audio and editable MIDI. Undo removes the group.')
        }
      }),
    },
    print: ({ buffer, bytes, lane, name, offset, notes, active, drums }) =>
      locked(async () => {
        check()
        const needed = lane ? 1 : 2
        if (
          project.tracks.length + needed > 256 ||
          project.tracks.reduce((total, t) => total + trackUnits(t), 0) + (lane ? 2 : 4 + notes.length) >
            1500000
        )
          throw Error('This project is full. Make room for the instrument tracks.')
        if (!active()) return
        const start = lane ? offset : webBeat()
        const audioClip = {
          ...clip(name, start, (buffer.duration * project.bpm) / 60),
          offset: 0,
          fileName: name + '.wav',
        }
        const out = track(name, 'audio', project.tracks.length + needed - 1, [audioClip])
        out.volume = lane?.volume ?? -6
        out.pan = lane?.pan ?? 0
        out.fx.reverb = 0
        out.fx.cutoff = 20000
        out.solo = lane?.solo ?? false
        const additions = [out]
        if (!lane) {
          const midi = track(name + ' · MIDI', drums ? 'drums' : 'piano', project.tracks.length, [
            clip(name, start, 4, notes),
          ])
          midi.mute = true
          additions.unshift(midi)
        }
        const accepted = await commitPrint({
          api, tab: tab.id, project, additions, lane, bytes, buffer, media, active, check,
          apply: () => edit('Render ' + name, () => {
            if (lane) {
              lane.solo = false
              lane.mute = true
            } else project.tracks.push(additions[0])
            addTrack(out)
            fitSequence(s)
          }),
        })
        if (!accepted) return
        dlg.close()
        toast('Rendered ' + name)
      }),
  })
}
async function circuitShelf(selected, refresh = true) {
  const { openCircuitShelf } = await import('./plugins/circuit-panel.js')
  const native = !!(config.windows || config.mac)
  // Never load native code while locating panels. A user still reviews each
  // file before it can be inspected or produce sound.
  const folders = native ? await api.circuitFolders() : []
  if (refresh && folders.length && !pluglist.length) pluglist = await api.scan('circuitRefresh')
  openCircuitShelf({
    modal,
    items: pluglist,
    selected,
    load: showPlugin,
    folders,
    windows: config.windows,
    native,
    sampler: (model) => openBank({ model }).catch(fail),
    scan: async (mode, id) => {
      loaded = undefined
      pluglist = await api.scan(mode)
      await circuitShelf(id, false)
    },
  })
}
async function pluginDialog() {
  if (!config.windows && !config.mac)
    return modal('Plug-ins', `<p>VST3 hosting is available on macOS and Windows. On ${esc(config.system)}, use built-in instruments, imported audio or frozen tracks.</p><div class="row">${btn('dismiss', null, '', 'Done', 'primary')}</div>`)
  const platform = config.mac
    ? `<p>Choose a ${config.arch === 'arm64' ? 'native Apple silicon' : 'native Intel'} or universal .vst3 bundle. Scan defaults checks the system and user Library/Audio/Plug-Ins/VST3 folders. For a custom sound, open the plug-in editor when available.</p>`
    : `<div class="row">${btn('proteus', 'Piano', 'Browse Composer presets and open the 32-bit instrument', 'E-MU Proteus VX', 'primary')}<span class="muted">EXB & ZIP library · Stereo render</span></div>`
  modal(
    'Plug-ins',
    `<div class="row">${btn('circuit','LayoutGrid','Browse instrument panels','CURE8 Circuit')}<span class="muted">20 panels · Installed plug-ins or your recordings</span></div>
    <p>Open a trusted ${config.mac ? 'VST3' : 'VST2 or VST3'} instrument or effect, then choose a track or one clip to render as new audio.</p>
 ${platform}<div class="row">${btn('scan', 'RefreshCw', '', 'Scan defaults') + (config.windows ? btn('scan:machine', null, 'Check standard plug-in folders on local drives', 'Scan drives') : '') + btn('scan:dir', 'FolderOpen', '', 'Folder') + btn('scan:file', 'Plug2', '', config.mac ? 'Select VST3' : 'Select file')}</div><div class="list">${pluglist.map((p, i) => btn('inspect:' + i, 'Plug2', p.path, p.name + ' · ' + p.format + ' ' + (p.architecture || ''))).join('')}</div>`,
  )
}
async function showPlugin(i, display = true) {
  const item = pluglist[i]
  if (!item) throw Error('The plug-in list changed. Scan again.')
  if (isVX(item)) return showVX(item)
  const info = await api.inspect(item.id)
  if (!info) return
  loaded = { item, info, revision }
  params = {}
  preset = undefined
  if (!display) return
  const targets = pluginTargets(s.p.tracks, info.instrument)
  const version = revision
  function onTarget(index, clipIndex) {
    if (version !== revision) return
    select(index, clipIndex ?? -1)
    arrange(s)
    detail(s)
    sidebar()
    $('#arrange').revealTrack?.(index, s.c)
  }
  const model = circuitModel(item, info)
  const { openCircuit } = await import('./plugins/circuit-panel.js')
  if (model) return openCircuit({
    modal, item, info, model, targetIndex: s.t, targets, onTarget,
    editor: info.editor && (config.mac || (config.windows && item.format === 'VST2')),
    async audition(index, clipIndex) {
      if (fileBusy) throw Error('Finish rendering first.')
      if (version !== revision) throw Error('Project changed. Open the instrument again.')
      const notes = index == null ? [] : pluginNotes(renderSource(s.p.tracks[index], clipIndex, true))
      const phrase = auditionPhrase(notes, s.p.bpm, model.family === 'Rhythm')
      const ctx = audio.ensure()
      const options = { ...phrase, parameters: { ...params }, preset }
      await ctx.resume()
      const bytes = await api.plugin(item.id, options)
      return { ctx, buffer: await decode(bytes), level: 0.28 * Math.min(1, db(s.p.master)) }
    },
    publish(changes, program) {
      params = changes
      preset = program
    },
  })
  const editor = config.mac && info.editor
    ? btn('freeze:editor', 'Piano', 'Choose a sound in the native editor, then render', 'Open editor & render')
    : ''
  modal(
    info.name,
    `<div class="pluginSources">${targetFields(info.instrument)}</div>${targetHint}
 <label>Program</label><select id="program">${opts({ '-1': 'Default', ...info.presets }, -1)}</select>
 <label>Parameters</label><div class="list">${info.parameters.map((a) => `<div class="row"><span class="cut" style="width:45%">${esc(a.name)}</span><input type="range" min="0" max="1" step=".001" value="${Number(a.value)}" data-param="${Number(a.id)}"><span>${(+a.value).toFixed(3)}</span></div>`).join('')}</div><div class="row">${btn('plugins', 'Plug2', '', 'Back') + editor + btn('freeze', 'AudioLines', '', 'Render to track', 'primary')}</div>`,
  )
  bindTargets(dlg, targets, s.t, info.instrument, onTarget)
}
async function freeze(vx, process = api.plugin, editor = false, sourceIndex = s.t, clipIndex = null) {
  if (!vx && loaded?.revision !== revision) throw Error('Project changed. Open the plug-in again.')
  const { item, info } = vx ? { item: vx.item, info: { instrument: true } } : loaded,
    i = vx ? vx.index : sourceIndex,
    t = s.p.tracks[i],
    p = branchProject(s.p),
    version = revision
  const source = renderSource(p.tracks[i], clipIndex, info.instrument)
  const placement = clipIndex == null ? 0 : t.clips[clipIndex].start
  const length =
    (Math.max(
      4,
      source.clips.reduce((end, c) => Math.max(end, c.start + c.duration), 0),
    ) *
      60) /
      p.bpm +
    2.5
  const settings = vx
    ? { editor: true, channel: vx.channel, address: vx.address }
    : { parameters: params, preset, editor }
  const opts = { ...settings, bpm: p.bpm, sampleRate: 44100, duration: length }
  if (info.instrument) {
    opts.notes = pluginNotes(source)
    if (!opts.notes.length) throw Error('Choose a MIDI track for this instrument.')
  } else {
    p.master = 0
    p.tracks[i] = source
    alignDetector(p, i, placement)
    selectStem(p, i)
    checkMedia(p)
    opts.wav = await encodeMix(await render(p, 44100, length))
  }
  const bytes = await process(item.id, opts)
  if (!bytes) return
  const assertSource = () => {
    if (version !== revision || s.p.tracks[i] !== t)
      throw Error('Session changed during render. Render again.')
  }
  assertSource()
  const buffer = await decode(bytes)
  assertSource()
  const id = await api.stash(bytes, workspace.active.id)
  assertSource()
  const name = vx
    ? ('VX · ' + (vx.patch?.name || t.name)).slice(0, 155)
    : (t.name + ' · ' + item.name).slice(0, 155)
  const printed = { ...clip(name, placement, (buffer.duration * p.bpm) / 60), audioId: id, offset: 0, fileName: name }
  const output = track(name, 'audio', s.p.tracks.length, [printed])
  output.volume = 0
  output.fx.reverb = 0
  output.fx.cutoff = 20000
  output.solo = t.solo
  media.set(id, buffer)
  edit('Render ' + item.name, () => {
    if (clipIndex == null) {
      t.solo = false
      t.mute = true
    }
    addTrack(output)
  })
  dlg.close()
  toast('Rendered ' + name)
}
async function showCritique(prompt='') {
  const project=s.p, tab=workspace.active, {openCritique}=await import('./critique-panel.js')
  const active=()=>project===s.p && tab===workspace.active && !s.record && !fileBusy && !acting
  if(!active())throw Error('Finish editing before opening Critiquing Wizard.')
  return openCritique({project, selected:s.t, prompt, modal, dlg, esc, edit, render,
    service:api.browser?null:correctionService, active, version:()=>revision, beat:()=>audio.now(),checkMedia,
    mascot, getAudio: () => audio.ensure(), occupied: () => audio.playing || audio.preparing || !!s.record})
}
const picks = selectionControls({get:()=>s, drag, edit, redraw, toast, pop, workspace:()=>workspace, detail, sidebar})
async function act(action, el) {
  menu.hidden = true
  const [a, arg, extra] = action.split(':'),
    i = +(el?.closest('[data-i]')?.dataset.i ?? s.t)
  const p = s.p,
    t = p.tracks[i],
    c = C()
  if (
    s.record &&
    ![
      'play',
      'space',
      'stop',
      'record',
      'min',
      'max',
      'close',
      'dismiss',
      'metro',
      'performance',
      'visualToggle',
      'liveFifths',
      'worldView',
      'tabVisuals',
      'side',
      'discard',
      'apply',
      'connections',
      'bridge',
    ].includes(a)
  )
    return toast('Finish recording first.')
  if (
    [
      'record',
      'key',
      'seventh',
      'chord',
      'clearChords',
      'omitChord',
      'backChord',
      'newmelody',
      'scaleplay',
      'undo',
      'redo',
      'theory',
    ].includes(a) ||
    a.startsWith('tab')
  )
    stopSequence()
  if (a === 'manual' || a === 'updates') {
    const panel = await import('./manual/panel.js')
    return panel[a === 'manual' ? 'open' : 'updates']({config, api, modal, esc, btn, act, reviewAgent, fail}, arg)
  }
  if (a === 'pickMenu') return picks.menu(el)
  if (a === 'sampler') return openBank({ sampler: true })
  if (a === 'critique') return showCritique()
  if (a === 'mascot') return mascot.settings()
  if (a === 'dynamics') return openDynamics({state:s, index:arg == null ? s.t : +arg, modal, dlg, edit, audio, toast})
  if (a === 'drumMachine') {
    if (s.record || fileBusy || dragging || acting || paramStart) throw Error('Finish the current edit or recording first.')
    const project = s.p, version = revision, tab = workspace.active
    const check = () => {
      if (revision !== version || s.p !== project || workspace.active !== tab || s.record)
        throw Error('Project changed. Open Drum machine again.')
    }
    const {openDrumMachine} = await import('./drum-machine.js')
    check()
    return openDrumMachine({modal, dialog:dlg, state:s, api, tab:tab.id, at:webBeat(), edit, addTrack, select, locked, check})
  }
  if (a === 'select') return picks.all(arg)
  if (['del','duplicate'].includes(a) && picks.command(a)) return
  if (a === 'browserMidi') {
    await connectMidi()
    if (!midi) return toast('MIDI access unavailable. Check permissions.')
    if (dlg.open && $('#deviceTools')) return settings()
    return
  }
  if (api.browser) {
    if (a === 'help') return api.browser.guide(modal)
    if (a === 'clearRecovery') {
      if (!confirm('Clear all recovery copies in this profile? Downloaded files are unaffected.')) return
      for (const tab of workspace.tabs) clearTimeout(tab.saveTimer)
      await api.clearRecovery()
      return toast('Recovery copies cleared.')
    }
    if (dlg.open && ['new', 'open', 'save', 'recover', 'mic'].includes(a)) dlg.close()
  }
  if (['min', 'max', 'close'].includes(a)) return api.window(a)
  if (['focus', 'focusPeer', 'closeDoc', 'cycle', 'copy', 'copyLane', 'paste', 'pair'].includes(a))
    return workspaceAction(a, arg)
  if (a === 'mic') return microphoneDialog()
  if (a === 'trace') {
    takes.stopAudition()
    return openTracePanel()
  }
  if (a === 'takeReview') return takes.review()
  if (a === 'take') return takes.action(arg, extra)
  if (a === 'dismiss' && ($('#takeReview') || $('#takeWork'))) takes.cancel()
  if (a === 'takeImport') {
    takes.stopAudition()
    const settings = takes.options()
    if (settings.port) throw Error('Choose CURE8 microphone tracking to import audio.')
    return locked(async () => {
      const file = await api.voiceFile()
      if (!file) return
      dlg.close()
      await importVoice(file, settings)
    })
  }
  if (a === 'startMic') {
    takes.stopAudition()
    inputId = $('#micSource').value
    const settings = takes.options()
    dlg.close()
    return locked(() => record(undefined, true, settings))
  }
  if (a === 'transcribe') return arg ? locked(() => audioToMidi(arg)) : audioToMidi()
  if (a === 'freezeMidi') return locked(toggleFreeze)
  if (
    (a === 'arm' ? t : T())?.frozen &&
    ['arm', 'relink', 'duplicate', 'splitclip', 'del', 'quantize', 'clipname'].includes(a)
  )
    return toast('Unfreeze the MIDI track before editing it.')
  if (a === 'separate') return openStems()
  if (a === 'recoverDoc') {
    dlg.close()
    return locked(async () => load(await api.recover(arg)))
  }
  if (a === 'saveImport') {
    dlg.close()
    return locked(() => fileAction('as'))
  }
  if (
    [
      'save',
      'as',
      'open',
      'folder',
      'new',
      'demo',
      'recover',
      'mid',
      'wav',
      'stem',
      'audio',
      'relink',
    ].includes(a)
  )
    return locked(() => fileAction(a))
  if (a === 'find') return searchStudio()
  if (a === 'library') return library.open()
  if (a === 'extensions') return extensions.open(arg, extra)
  if (a === 'snapToggle') {
    if (s.snapMode === 'off') s.snapMode = s.lastSnap || 'grid'
    else {
      s.lastSnap = s.snapMode
      s.snapMode = 'off'
    }
    return redraw(true)
  }
  if (a === 'fades') return openFades(s, modal, edit)
  if (a === 'snapHelp')
    return modal(
      'Snap & overlap',
      keyHint(`<section id="snapHelp">
    <b>Snap · Ctrl+G</b><p>Choose Grid to line up clips and MIDI notes with the nearest division. Smart pulls either edge to nearby beats and clip edges. Free follows the pointer. Hold Alt for a single free move. T means triplets.</p>
    <b>When clips meet on one track</b><p>Crossfade blends the outgoing and incoming clips across the overlap. Linear fade works well for similar sounds. Layer plays both as they are. Avoid returns the clip to its old position if it would overlap.</p>
    <b>Fine-tune the transition</b><p>Drag either small square under a clip title to fade it. Double-click the square to reset it. Select Fades for exact lengths and a preview. Hold Shift while dragging to layer, or press Esc to cancel.</p>
    <p>Fully stacked clips and complex overlaps stay layered. Right-click to select a covered clip. Use Ctrl+Z to undo.</p>
    <div class="row">${btn('dismiss', null, '', 'Got it', 'primary')}</div></section>`),
    )
  if (a === 'covered') {
    if (T()?.clips[+arg]) {
      select(s.t, +arg)
      redraw(true)
    }
    return
  }
  if (a === 'themes') {
    if (dlg.open && $('#output')) dlg.close()
    if (!dlg.open && !fileBusy && !dragging) openThemes(toast)
    return
  }
  if (a === 'file')
    return pop(el, [
      ['find', 'Search', '', keyHint(api.browser ? 'Find anything   Ctrl+F' : 'Find anything   Ctrl+K')],
      ['new', 'FilePlus2', '', api.browser ? 'New project tab' : keyHint('New project tab   Ctrl+N')],
      ['completion:genres','Music2','','Genre starters'],
      ['writing','Sparkles','','Writing tools'],
      ['open', 'FolderOpen', '', keyHint('Open or import   Ctrl+O')],
      ['library', 'Folder', '', 'File library'],
      ...(api.browser ? [] : [['folder', 'Folder', '', keyHint('Open Logic or project folder   Ctrl+Shift+O')]]),
      ['audio', 'AudioLines', '', 'Import audio'],
      ['trace', 'AudioLines', 'Record or import a melody and edit the notes', 'Trace · Pitch to MIDI'],
      ['convertAudio', 'AudioLines', '', 'Audio converter'],
      ['save', 'Save', '', keyHint('Save   Ctrl+S')],
      ...(api.browser ? [] : [['as', 'Copy', '', 'Save as…']]),
      ['closeDoc', 'X', '', api.browser ? 'Close project tab' : keyHint('Close tab   Ctrl+W')],
      ['rename', 'PencilLine', '', 'Rename project'],
      null,
      ['recover', 'History', '', 'Open recovery'],
      ['demo', 'Music2', '', 'Open demo'],
      ['themes', 'Palette', '', api.browser ? 'Theme studio' : keyHint('Theme studio   Ctrl+Shift+T')],
      ['extensions', 'LayoutGrid', '', 'Extensions'],
      ['settings', 'Settings2', '', 'Settings'],
      ['manual', 'BookOpen', '', 'CURE8 manual   F1'],
      ['updates', 'RefreshCw', '', 'Install, update or remove'],
      ['critique','AudioLines','','Critiquing Wizard'],
      ['mascot','Headphones','','Mascot settings'],
      ['help', 'CircleHelp', '', api.browser ? 'Browser Studio guide' : 'Keyboard shortcuts'],
    ])
  if (a === 'help')
    return modal(
      'Quick controls',
      keyHint(`<p>Ctrl+G　Toggle grid　 Ctrl+Shift+F　Clip fades<br>Alt　Move freely　 Shift　Layer clips　 Esc　Cancel drag<br>Ctrl+Shift+T　Theme studio<br>Ctrl+K　Find anything　 Ctrl+L　Project browser<br>Ctrl+O　Open file　 Ctrl+Shift+O　Open project folder<br>Ctrl+N　New tab　 Ctrl+W　Close tab<br>Ctrl+Tab　Next project　 Ctrl+Shift+Tab　Previous project<br> Ctrl+\\　Split projects<br>Ctrl+C　Copy clip　 Ctrl+Shift+C　Copy track<br>Ctrl+V　Paste at playhead<br>Drag a clip to a project tab or across the split to copy it.</p><p>Drag the playhead or ruler to seek · Alt for free positioning<br>Ctrl+wheel　Zoom at pointer over arrangement, MIDI or audio<br>Ctrl+R　Reverse selected audio clip<br>Shift+Space　Play backwards or pause<br>Space　Play or pause<br>Home　Rewind<br>R　Record an armed track<br>L　Loop arrangement<br>Ctrl+Shift+M　Live score<br>F10　Live visuals and fifths<br>Shift+F10　Cinema view<br>F11　Piano performance<br>Tab　Show or hide editor<br>Ctrl+J　Show or hide assistant<br>Ctrl+D　Duplicate clip<br>Ctrl+E　Split clip at playhead<br>Ctrl+Z / Ctrl+Y　Undo or redo<br>Ctrl+T　Add a track</p><p>Drag a clip or note to move it. Drag its right edge to change length. Draw notes with the pencil, right-click to remove. Double-click an empty lane to add a clip. A S D F G H J K plays the keyboard. W E T Y U plays the black keys.</p>`),
    )
  if (a === 'convertAudio') {
    if (s.record || fileBusy || dragging) return toast('Finish the current operation first.')
    const { openAudioConverter } = await import('./audio-converter.js')
    if (!dlg.open && !s.record && !fileBusy) openAudioConverter({ modal, api })
    return
  }
  if (a === 'renderOptions') {
    const source = s.p, track = T()
    return openRenderOptions({
      modal, btn, opts, project: source, track,
      save: (op, format, progress) => locked(() => {
        if (s.p !== source || (op === 'stem' && T() !== track)) throw Error('Selection changed. Open Render options again.')
        return fileAction(op, format, progress)
      }),
    })
  }
  if (a === 'export')
    return pop(el, [
      ['renderOptions', 'Settings2', 'Export the mix or one track in seven formats', 'Render options · All formats'],
      ['convertAudio', 'AudioLines', 'Convert files without importing tracks', 'Audio converter'],
      null,
      ['wav', 'AudioLines', '', 'Stereo mix · WAV'],
      ['stem', 'Download', '', 'Selected track · WAV'],
      ['mid', 'Piano', '', 'MIDI · All note tracks'],
    ])
  if (a === 'undo' || a === 'redo')
    return a === 'undo' ? restore(undo, redo, 'Undo') : restore(redo, undo, 'Redo')
  if (a === 'back') {
    stopSequence()
    return restore(undo, redo, 'Undo', +arg + 1)
  }
  if (a === 'forward') {
    stopSequence()
    return restore(redo, undo, 'Redo', +arg + 1)
  }
  if (a === 'dismiss') return dlg.close()
  if (a === 'side') {
    document.body.classList.toggle('noside')
    return redraw(true)
  }
  if (a === 'fold') {
    document.body.classList.toggle('fold')
    return detail(s, true)
  }
  if (a === 'history') {
    historyMode = !historyMode
    return sidebar()
  }
  if (a === 'clearChat') {
    chat = []
    proposal = null
    historyMode = false
    return sidebar()
  }
  if (a === 'aiMode') {
    s.edit = !s.edit
    $('#prompt').placeholder = s.edit
      ? api.browser ? 'Try “Set tempo to 110 BPM”' : 'Describe an edit to your project…'
      : api.browser ? 'Try “What chords are in F minor?”' : 'Ask a music or production question…'
    return sidebar()
  }
  if (a === 'send') return ask()
  if (a === 'suggest') {
    chat.push({ user: true, text: el.textContent })
    return propose({ action: arg, bars: 4 }, 'Studio controls')
  }
  if (a === 'discard') {
    proposal = null
    return sidebar()
  }
  if (a === 'apply') {
    const req = proposal
    if (!req) return
    proposal = null
    try {
      return await execute(req)
    } finally {
      bottom()
    }
  }
  if (a === 'settings') return settings()
  if (a === 'writing') return writingTools(modal)
  if (a === 'lessons') return lessons.open(arg)
  if (a === 'completion') {
    if (dlg.open) dlg.close()
    return completion.action(arg)
  }
  if (a === 'historySettings') return showHistorySettings({ modal, undo, redo, limits: historyLimits,
    save: next => {
      historyLimits = applyHistoryLimits(workspace, next)
      sidebar()
      dlg.close()
      toast('History limits saved')
    },
  })
  if (a === 'studioReset') return resetStudio(arg)
  if (a === 'connections') return studioConnections()
  if (a === 'catalog') return modal('Studio commands', toolList(tools))
  if (a === 'connect') return chooseConnection('endpoint')
  if (a === 'model') return chooseConnection(arg)
  if (a === 'bridge') return setBridge(arg)
  if (a === 'download') {
    try {
      config = await api.download(arg === 'engine' ? 'engine' : !!+arg)
      automatic = false
      if (dlg.open) showConnections()
      return sidebar()
    } finally {
      if ($('#progress')) $('#progress').hidden = true
    }
  }
  if (a === 'cancel') return api.cancel()
  if (a === 'releaseDownloads') return api.updates()
  if (a === 'proteus') return showVX()
  if (a === 'plugins') return pluginDialog()
  if (a === 'circuit') return circuitShelf(arg)
  if (a === 'atelier') return showAtelier(arg)
  if (a === 'scan') {
    if (!config.windows && !config.mac) return pluginDialog()
    loaded = undefined
    const button = el && dlg.contains(el) && el
    if (button) {
      const title = button.innerHTML
      const prevent = (e) => e.preventDefault()
      dlg.addEventListener('cancel', prevent)
      dlg.inert = true
      button.textContent = 'Scanning…'
      try {
        pluglist = await api.scan(arg)
      } finally {
        button.innerHTML = title
        dlg.inert = false
        dlg.removeEventListener('cancel', prevent)
      }
      if (!button.isConnected || !dlg.open) return
    } else pluglist = await api.scan(arg)
    await pluginDialog()
    if (!pluglist.length) dlg.querySelector('.list').textContent = 'No compatible plug-ins found.'
    return
  }
  if (a === 'inspect') return showPlugin(+arg)
  if (a === 'freeze') {
    const source = dlg.querySelector('#ctTrack')
    if (!source?.value) throw Error('Choose a source track first.')
    const index = Number(source.value)
    const take = dlg.querySelector('#ctClip')?.value
    const clipIndex = take ? Number(take) : null
    const prevent = (e) => e.preventDefault()
    const title = el.innerHTML
    dlg.addEventListener('cancel', prevent)
    dlg.inert = true
    el.disabled = true
    el.textContent = arg === 'editor' ? 'Waiting for editor…' : 'Rendering…'
    try {
      await locked(() => freeze(undefined, api.plugin, arg === 'editor', index, clipIndex))
    } finally {
      el.disabled = false
      el.innerHTML = title
      dlg.inert = false
      dlg.removeEventListener('cancel', prevent)
    }
    return
  }
  if (a === 'visualToggle')
    return activate(
      s.tab === 'Visuals' && !s.performance && !document.body.classList.contains('fold')
        ? s.visBefore || 'Clip'
        : 'Visuals',
    )
  if (a === 'worldView') {
    visualPanel.apply(s, { layout: 'scene', scene: 'world' })
    return activate('Visuals')
  }
  if (a === 'liveFifths') {
    visualPanel.apply(s, { layout: 'fifths' })
    return activate('Visuals')
  }
  if (a === 'performance') {
    s.performance = !s.performance
    $('#performance').hidden = !s.performance
    return bar(s)
  }
  if (a === 'record') return s.record ? locked(finishRecording) : locked(record)
  if (a === 'backplay' || a === 'space' || a === 'play' || a === 'stop' || a === 'home') {
    stopSequence()
    if (s.record) return locked(finishRecording)
    if (a === 'home') {
      s.resumeBackward = false
      if (audio.backward) audio.stop(true)
      else if (audio.playing) audio.play(p, 0)
      else audio.beat = 0
      $('#arrange').scrollLeft = 0
    } else if (a === 'stop') {
      s.resumeBackward = false
      audio.stop(true)
    } else if (a === 'backplay' || (a === 'space' && !audio.playing && !audio.backward && s.resumeBackward)) {
      if (!audio.backward) return playBackward(audio.now())
      s.resumeBackward = true
      audio.stop()
    } else if (a === 'space' && audio.backward) {
      s.resumeBackward = true
      audio.stop()
    } else {
      s.resumeBackward = false
      if (audio.playing && !audio.backward) audio.stop()
      else await audio.play(p, audio.now())
    }
    return bar(s)
  }
  if (a === 'loop' || a === 'metro') {
    audio[a] = !audio[a]
    return bar(s)
  }
  if (a === 'zin' || a === 'zout') return zoomAt('song', a === 'zin' ? 1.25 : 0.8)
  if (a === 'rin' || a === 'rout') return zoomAt('roll', a === 'rin' ? 1.25 : 0.8)
  if (a === 'waveIn' || a === 'waveOut' || a === 'waveFit')
    return zoomAt('wave', a === 'waveFit' ? null : a === 'waveIn' ? 1.25 : 0.8)
  if (a.startsWith('score')) {
    scoreAction(s, a)
    return detail(s, true)
  }
  if (a.startsWith('tab')) return activate(a.slice(3))
  if (a === 'theory') return activate('Theory')
  if (a === 'pointer' || a === 'pencil') {
    s.pickFocus = 'notes'
    s.pencil = a === 'pencil'
    return detail(s, true)
  }
  if (a === 'toggleAids' || a.startsWith('aid'))
    return runAid(s, a, arg, {
      activate,
      preview,
      edit,
      toast,
      refresh: () => detail(s, true),
      askAbout(text) {
        document.body.classList.remove('noside')
        historyMode = false
        s.edit = false
        sidebar()
        const field = $('#prompt')
        field.placeholder = 'Ask a music or production question…'
        if (!field.value.trim()) field.value = text
        field.focus()
      },
    })
  if (a === 'reverseClip') {
    if (!c?.audioId || c.offline || !media.has(c.audioId))
      return toast('Choose an available audio clip first.')
    if (T().frozen) return toast('Unfreeze MIDI before editing the source.')
    return edit(c.reversed ? 'Restore forward clip' : 'Reverse audio clip', () => {
      if (c.reversed) delete c.reversed
      else c.reversed = true
    })
  }
  if (a === 'fitScale') {
    const { notes, changed, skipped } = fitNotes(p, T(), c)
    if (!changed) return toast(skipped ? 'Nearby pitches are already occupied.' : 'No notes need moving.')
    edit('Fit ' + changed + ' note' + (changed === 1 ? '' : 's') + ' to scale', () => {
      c.notes = notes
    })
    $('#rollGrid')?.revealNote(s.n)
    if (skipped) toast('Moved ' + changed + ' · Left ' + skipped + ' where nearby pitches were occupied')
    return
  }
  if (a === 'snapscale') {
    s.snap = !s.snap
    return detail(s, true)
  }
  if (a === 'arm') {
    s.arm = s.arm === i ? -1 : i
    select(i)
    return redraw()
  }
  if (a === 'mute' || a === 'solo') {
    remember(a + ' ' + t.name)
    t[a] = !t[a]
    audio.graph?.update()
    changed(t.name + ' · ' + a, false, false)
    return redraw(true)
  }
  if (a === 'trackmenu') {
    select(i)
    s.pickFocus = 'track'
    detail(s)
    sidebar()
    return pop(el, [
      ['trackname', 'PencilLine', '', 'Rename or recolor'],
      ['select:track', 'Layers2', '', keyHint('Select all clips   Ctrl+Shift+A')],
      ['copyLane', 'Copy', '', keyHint('Copy track   Ctrl+Shift+C')],
      ['up', 'ArrowUp', '', 'Move up'],
      ['down', 'ArrowDown', '', 'Move down'],
      ['copytrack', 'Copy', '', 'Duplicate track'],
      ['newclip', 'Plus', '', 'New MIDI clip'],
      t.instrument !== 'audio' || t.frozen
        ? ['freezeMidi', 'Disc3', '', t.frozen ? 'Unfreeze MIDI track' : 'Freeze MIDI track']
        : null,
      config.windows && playableMidi(t)
        ? ['proteus', 'Piano', 'Render through the 32-bit instrument', 'E-MU Proteus VX']
        : null,
      config.windows || config.mac ? ['plugins', 'Plug2', '', 'Render plug-in'] : null,
      ['drumMachine','LayoutGrid','','Drum machine'],
      ['sampler','AudioLines','','Sampler'],
      ['dynamics','SlidersHorizontal','','Dynamics'],
      playableMidi(t) ? ['atelier','Piano','','CURE8 Atelier'] : null,
      playableMidi(t) ? ['circuit','LayoutGrid','','CURE8 Circuit'] : null,
      ['deltrack', 'Trash2', '', 'Delete track'],
    ])
  }
  if (a === 'rename' || a === 'trackname' || a === 'clipname') {
    const item = a === 'rename' ? p : a === 'trackname' ? t : c
    return modal(
      'Rename',
      `<input id="rename" maxlength="120" value="${esc(item.name)}">${a === 'trackname' ? `<label>Track color</label><input id="color" type="color" value="${t.color}" style="height:40px">` : ''}<div class="row">${btn('name:' + a, null, '', 'Save', 'primary')}</div>`,
    )
  }
  if (a === 'name') {
    const item = arg === 'rename' ? p : arg === 'trackname' ? t : c
    edit('Rename', () => {
      item.name = $('#rename').value.trim() || item.name
      if ($('#color')) item.color = $('#color').value
    })
    return dlg.close()
  }
  if (a === 'up' || a === 'down' || a === 'copytrack' || a === 'deltrack')
    return edit('Edit tracks', () => {
      const before = p.tracks.slice()
      s.arm = -1
      if (a === 'copytrack') {
        if (p.tracks.length >= 1024 || p.tracks.reduce((n, l) => n + trackUnits(l), trackUnits(t)) > 1500000)
          throw Error('This copy would exceed the project size limit.')
        const cp = structuredClone(t)
        cp.name += ' copy'
        p.tracks.splice(i + 1, 0, cp)
        select(i + 1)
      } else if (a === 'deltrack') {
        p.tracks.splice(i, 1)
        select(Math.max(0, Math.min(i, p.tracks.length - 1)))
      } else {
        const j = clamp(i + (a === 'up' ? -1 : 1), 0, p.tracks.length - 1)
        p.tracks.splice(i, 1)
        p.tracks.splice(j, 0, t)
        select(j)
      }
      remapSidechains(p,before)
    })
  if (a === 'add')
    return pop(
      el,
      [['drumMachine','LayoutGrid','','Drum machine'], ['sampler','AudioLines','','Sampler'], null, ...Object.entries(instruments).map(([k, v]) => [
        'instrument:' + k,
        k === 'audio' ? 'Mic' : 'Piano',
        '',
        v,
      ])],
    )
  if (a === 'instrument' || a === 'recmidi' || a === 'recaudio') {
    const k = arg || (a === 'recmidi' ? 'piano' : 'audio')
    edit('New track', () => addTrack(track(instruments[k], k, p.tracks.length)), false)
    if (a !== 'instrument') {
      dlg.close()
      s.arm = s.t
      redraw()
      return locked(record)
    }
    return
  }
  if (a === 'newclip') return newClip()
  if (a === 'duplicate' && c)
    return edit('Duplicate clip', () => {
      const cp = unlinkFades(structuredClone(c))
      cp.start += cp.duration
      t.clips.push(cp)
      select(i, t.clips.length - 1)
    })
  if (a === 'splitclip' && c)
    return edit('Split clip', () => select(i, t.clips.indexOf(splitClip(t, c, audio.now(), p.bpm))))
  if (a === 'del' && c)
    return edit('Delete selection', () => {
      if (N()) {
        c.notes = c.notes.toSpliced(s.n, 1)
        s.n = -1
      } else {
        t.clips.splice(s.c, 1)
        select(i)
      }
    })
  if (a === 'quantize' && c)
    return edit('Quantize notes', () =>
      rewriteNotes(c, (n) => (n.start = clamp(quant(n.start, s.grid), 0, c.duration - 0.01))),
    )
  if (a === 'listenChords') return playSequence()
  if (a === 'readChords') {
    s.songHarmony = arg === 'song'
    return detail(s)
  }
  if (a === 'hearMidi') return preview(arg.split(',').map(Number))
  if (a === 'clearChords') {
    replaceSequence(s, [])
    return detail(s)
  }
  if (a === 'omitChord') {
    s.progression.splice(+arg, 1)
    s.voiceLead.splice(+arg, 1)
    return detail(s)
  }
  if (a === 'key') {
    return edit('Change key', () => {
      p.root = +arg
      p.scale = +extra ? 'Minor' : 'Major'
      preview(chord(p, 0).pitches)
    })
  }
  if (a === 'seventh') {
    s.seventh = !s.seventh
    return detail(s)
  }
  if (a === 'preview' || a === 'chord') {
    if (a === 'chord' && s.progression.length >= 16)
      return toast('The sequence holds 16 chords. Insert it or remove a chord to continue.')
    if (a === 'chord') {
      s.voiceLead[s.progression.length] = !!el?.closest('.aidIdea')
      s.progression.push(+arg)
      preview(voicedChords(s).at(-1).pitches)
      detail(s)
    } else preview(chord(p, +arg, s.seventh).pitches)
    return
  }
  if (a === 'backChord') {
    s.progression.pop()
    s.voiceLead.pop()
    return detail(s)
  }
  if (a === 'scaleplay') {
    for (let j = 0; j <= scales[p.scale].length; j++) setTimeout(() => preview([step(p, j)]), j * 240)
    return
  }
  if (a === 'progression' || a === 'suggestchords') {
    if (a === 'suggestchords') {
      replaceSequence(
        s,
        [0, 5, 2, 6].map((i) => i % scales[p.scale].length),
      )
      s.chordBeats = 4
    }
    return insertProgression()
  }
  if (a === 'newmelody') {
    edit('Compose melody', () =>
      addTrack(
        track('Melody', 'lead', p.tracks.length, [progressionMelody(p, Math.floor(audio.now() / 4) * 4)]),
      ),
    )
    return activate('Clip')
  }
}

function run(action, el) {
  act(action, el).catch((e) => {
    if (dlg.open) {
      const err = dlg.querySelector('.error') || document.createElement('p')
      err.className = 'error'
      err.style.color = 'var(--red)'
      err.textContent = e.message
      dlg.append(err)
    } else fail(e)
  })
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-do]')
  if (!menu.contains(e.target)) menu.hidden = true
  if (el) return run(el.dataset.do, el)
  const key = e.target.closest('[data-key]')
  if (key) return audio.listen(T(), [lockedPitch(s, +key.dataset.key)])
  const lane = e.target.closest('.lane')
  if (lane && !lane.closest('#peerPane') && !e.target.closest('input,select,.fader,.block,.grid') && !s.record) {
    select(+lane.dataset.track, -1)
    s.pickFocus = 'track'
    $$('.lane.selected,.block.chosen').forEach((n) => n.classList.remove('selected', 'chosen'))
    lane.classList.add('selected')
    detail(s)
    sidebar()
  }
})
document.addEventListener('dblclick', (e) => {
  const grip = e.target.closest('#arrange [data-fade]')
  if (grip && !s.record && !T()?.frozen && C()) {
    const side = grip.dataset.fade
    if (C()[side === 'in' ? 'fadeIn' : 'fadeOut'])
      edit('Reset fade ' + side, () => setFade(T(), C(), side, 0))
    return
  }
  const lane = e.target.closest('.lane')
  if (
    lane &&
    !lane.closest('#peerPane') &&
    e.target.closest('.grid') &&
    !e.target.closest('.block') &&
    !s.record
  ) {
    select(+lane.dataset.track)
    newClip(
      snapBeat((e.clientX - lane.querySelector('.grid').getBoundingClientRect().left) / s.px, s, {
        alt: e.altKey,
        edges: T().clips,
      }),
    )
  }
  if (e.target.closest('.fader')) {
    const el = e.target.closest('.fader'),
      t = s.p.tracks[+el.closest('.controls').dataset.i]
    edit('Reset level', () => (t[el.dataset.drag] = 0))
  }
  if (e.target.closest('#bar') && !e.target.closest('input,button')) api.window('max')
})
function highlightClip(b) {
  $$('.lane.selected,.block.chosen').forEach((n) => n.classList.remove('selected', 'chosen'))
  b.closest('.lane').classList.add('selected')
  b.classList.add('chosen')
  detail(s)
  sidebar()
}
document.addEventListener('contextmenu', (e) => {
  const target = editTarget(e)
  const b = target.closest('.block'),
    n = target.closest('.note')
  if (s.record) return
  if (e.target.closest('#peerPane')) return
  const group = selection(s)
  const hit = b ? s.p.tracks[+b.closest('.lane').dataset.track]?.clips[+b.dataset.c] : n ? C()?.notes[+n.dataset.n] : null
  if (hit && group?.items.size > 1 && group.items.has(hit)) {
    e.preventDefault()
    return picks.menu({getBoundingClientRect:()=>({left:e.clientX,bottom:e.clientY})})
  }
  if (target.closest('#waveGrid') && C()?.audioId && !T()?.frozen && !C().offline) {
    e.preventDefault()
    return pop({ getBoundingClientRect: () => ({ left: e.clientX, bottom: e.clientY }) }, [
      ['reverseClip', 'ArrowLeftRight', '', C().reversed ? 'Restore forward audio' : 'Reverse audio clip'],
      ['splitclip', 'Scissors', '', 'Split at playhead'],
      ['waveFit', 'Maximize', '', 'Fit waveform'],
    ])
  }
  if (b) {
    select(+b.closest('.lane').dataset.track, +b.dataset.c)
    pop({ getBoundingClientRect: () => ({ left: e.clientX, bottom: e.clientY }) }, [
      ...(T().frozen
        ? [['freezeMidi', 'Disc3', '', 'Unfreeze MIDI track']]
        : C().audioId
          ? [
              ...(C().offline
                ? []
                : [
                    [
                      'reverseClip',
                      'ArrowLeftRight',
                      'Reverse the selected audio only',
                      C().reversed ? 'Restore forward audio' : 'Reverse audio clip',
                    ],
                  ]),
              ['transcribe', 'Piano', '', 'Convert audio to MIDI'],
            ]
          : [['freezeMidi', 'Disc3', '', 'Freeze MIDI track']]),
      ...(!T().frozen ? [['fades', 'ChartSpline', '', keyHint('Clip fades…   Ctrl+Shift+F')]] : []),
      ...T()
        .clips.map((v, id) => [v, id])
        .filter(([v]) => v !== C() && C().start < v.start + v.duration && v.start < C().start + C().duration)
        .slice(0, 12)
        .map(([v, id]) => [
          'covered:' + id,
          'Layers2',
          'Select overlapping clip',
          'Select ' + (id + 1) + ' · ' + v.name.slice(0, 27),
        ]),
      ['clipname', 'PencilLine', '', 'Rename'],
      ['copy', 'Copy', '', keyHint('Copy clip   Ctrl+C')],
      ['duplicate', 'Copy', '', 'Duplicate'],
      ['splitclip', 'Scissors', '', 'Split at playhead'],
      ['del', 'Trash2', '', 'Delete clip'],
    ])
    highlightClip(b)
  } else if (n && !n.classList.contains('ghost'))
    edit('Remove note', () => {
      C().notes = C().notes.toSpliced(+n.dataset.n, 1)
      s.n = -1
    })
})
function drag(e, move, finish = () => {}, cancellable = false) {
  const x = e.clientX,
    y = e.clientY
  dragging = true
  let last
  const mm = (f) => {
    last = f
    move(f.clientX - x, f.clientY - y, f)
  }
  const modifiers = (f) => {
    if (!last || !['Shift', 'Alt'].includes(f.key)) return
    f.preventDefault()
    mm(
      new PointerEvent('pointermove', {
        clientX: last.clientX,
        clientY: last.clientY,
        shiftKey: f.shiftKey,
        altKey: f.altKey,
      }),
    )
  }
  const cancel = () => up(new PointerEvent('pointercancel', { clientX: x, clientY: y }))
  const escape = (f) => {
    if (f.key === 'Escape') {
      f.preventDefault()
      f.stopImmediatePropagation()
      cancel()
    }
  }
  const up = (f) => {
    removeEventListener('keydown', escape, true)
    removeEventListener('keydown', modifiers, true)
    removeEventListener('keyup', modifiers, true)
    removeEventListener('blur', cancel)
    dragging = false
    removeEventListener('pointermove', mm)
    removeEventListener('pointerup', up)
    removeEventListener('pointercancel', up)
    if (
      cancellable &&
      f.type === 'pointerup' &&
      last &&
      (last.altKey !== f.altKey ||
        last.shiftKey !== f.shiftKey ||
        last.clientX !== f.clientX ||
        last.clientY !== f.clientY)
    )
      mm(f)
    finish(f)
  }
  if (cancellable) {
    addEventListener('keydown', escape, true)
    addEventListener('keydown', modifiers, true)
    addEventListener('keyup', modifiers, true)
    addEventListener('blur', cancel)
  }
  addEventListener('pointermove', mm)
  addEventListener('pointerup', up)
  addEventListener('pointercancel', up)
}
let holdFollowUntil = 0
async function playBackward(beat) {
  if (s.record) throw Error('Stop recording before playing backwards.')
  const current = s
  s.resumeBackward = false
  holdFollowUntil = 0
  const started = audio.playBackward(s.p, beat)
  bar(s)
  try {
    await started
  } finally {
    if (current === s) bar(s)
  }
}
function resume(direction, beat) {
  holdFollowUntil = 0
  if (direction === 'reverse') {
    if (beat <= 0) audio.stop(true)
    else {
      playBackward(beat).catch(fail)
      return
    }
  } else if (beat >= bars(s.p) * 4) audio.stop()
  else audio.play(s.p, beat)
  bar(s)
}
function zoomAt(area, factor, x) {
  const state = area === 'peer' ? workspace.peer?.state : s
  if (!state) return
  zoomTimeline(state, area, factor, x, { arrange, detail, zoomWave })
  if (area !== 'peer') {
    moveHeads(s, audio.now(), C())
    holdFollowUntil = performance.now() + 1800
  }
}
let zoomFrame = 0,
  zoomPending
document.addEventListener(
  'wheel',
  (e) => {
    if (!(e.ctrlKey || e.metaKey)) return
    const area = wheelArea(e.target)
    if (!area) return
    e.preventDefault()
    if (dragging || dlg.open || s.record || !e.deltaY) return
    const factor = wheelFactor(e.deltaY, e.deltaMode)
    if (zoomPending?.area === area && zoomPending.state === s) zoomPending.factor *= factor
    else zoomPending = { state: s, area, factor }
    zoomPending.x = e.clientX
    if (!zoomFrame)
      zoomFrame = requestAnimationFrame(() => {
        const target = zoomPending
        zoomFrame = 0
        zoomPending = null
        if (s === target.state && !dragging && !s.record && !dlg.open)
          zoomAt(target.area, target.factor, target.x)
      })
  },
  { passive: false },
)
// Alt goes through the narrow line to the clip or note underneath.
function editTarget(e) {
  if (!e.target.closest('#cliphead,#playhead')) return e.target
  return (
    document.elementsFromPoint(e.clientX, e.clientY).find((el) => !el.closest('#cliphead,#playhead')) ??
    e.target
  )
}
document.addEventListener('pointerdown', (e) => {
  const el = e.altKey ? editTarget(e) : e.target
  if (el.closest('#menu,#fadeEditor') || e.button !== 0 || dragging) return
  if (el.closest('#peerPane')) {
    if (!s.record && !fileBusy) return workspace.peerDown(e)
    return
  }
  if (el.id === 'pairSplit') return workspace.resize(e)
  if (el.closest('.split')) {
    document.body.classList.remove('fold')
    const vertical = el.id === 'split'
    return drag(
      e,
      (_, __, f) => {
        const value = vertical
          ? clamp(
              document.documentElement.dataset.layout === 'foundry'
                ? f.clientY - $('#workspace').getBoundingClientRect().top
                : innerHeight - f.clientY - 27,
              182,
              innerHeight - 228,
            )
          : clamp(
              (['broadcast', 'sleeve'].includes(document.documentElement.dataset.layout) &&
              !document.body.matches('.webOpen,.webWide')
                ? innerWidth - f.clientX
                : f.clientX) - 7,
              240,
              Math.min(580, innerWidth - 655),
            )
        document.documentElement.style.setProperty(
          vertical
            ? s.tab === 'Score'
              ? '--scoreHeight'
              : s.tab === 'Theory'
                ? '--theoryHeight'
                : s.tab === 'Visuals'
                  ? '--visualHeight'
                  : $('#aidDock')
                    ? '--aidHeight'
                    : '--bottom'
            : '--side',
          value + 'px',
        )
      },
      () => redraw(),
    )
  }
  if (s.record) return
  const surface = scrubSurface(el)
  if (surface) {
    if (fileBusy || acting || paramStart) return
    stopSequence()
    return scrub(e, surface, s, {
      audio,
      drag,
      resume,
      finish() {
        holdFollowUntil = 0
        bar(s)
      },
    })
  }
  const fader = el.closest('[data-drag]')
  if (fader) {
    const t = s.p.tracks[+el.closest('[data-i]').dataset.i],
      k = fader.dataset.drag,
      start = t[k],
      prev = snapshot('Change ' + k)
    return drag(
      e,
      (dx, dy) => {
        t[k] =
          k === 'pan' ? clamp(start + (dx - dy) * 0.015, -1, 1) : clamp(start + (dx - dy) * 0.25, -60, 12)
        fader.textContent = k === 'pan' ? pan(t[k]) : t[k].toFixed(1) + ' dB'
        audio.graph?.update()
      },
      () => {
        if (start !== t[k]) {
          remember(prev.label, prev)
          changed(prev.label, true, false)
        }
      },
    )
  }
  const b = el.closest('.block')
  const emptyLane = el.closest('#arrange .lane .grid')
  if (!b && emptyLane && !fileBusy) return picks.box(e,'clips',emptyLane)
  if (b && !fileBusy) {
    e.preventDefault()
    const i = +b.closest('.lane').dataset.track,
      j = +b.dataset.c
    if (picks.item(e,'clips',s.p.tracks[i].clips[j])) return
    select(i, j)
    if (T().frozen) return highlightClip(b)
    if ($('#toast').textContent.endsWith('Clip stayed in place')) $('#toast').hidden = true
    const c = C(),
      source = T(),
      rect = b.parentElement.getBoundingClientRect(),
      index = new WeakMap()
    const edge = el.closest('[data-fade]')?.dataset.fade
    const art = b.querySelector('.fade-art')
    if (edge) {
      const side = edge === 'in' ? 'In' : 'Out',
        base = c['fade' + side] || 0
      let value = base,
        moved = false
      return drag(
        e,
        (dx, dy, f) => {
          if (!moved && Math.abs(dx) < 2) return
          moved = true
          value = clamp(base + (edge === 'in' ? dx : -dx) / s.px, 0, c.duration)
          const preview = { ...c, ['fade' + side]: value }
          delete preview['link' + side]
          art.innerHTML = fadeArt(preview)
          const at = preview.start + (edge === 'in' ? value : preview.duration - value)
          guide(
            f,
            'Fade ' + edge + ' · ' + fadeTime(value, s.p.bpm),
            rect.left + at * s.px,
            rect.top,
            rect.height,
          )
        },
        (up) => {
          hideGuide()
          if (up.type === 'pointercancel' || base === value) {
            if (moved) art.innerHTML = fadeArt(c)
            return highlightClip(b)
          }
          edit('Fade ' + edge, () => setFade(source, c, edge, value))
        },
        true,
      )
    }
    const resize = el.classList.contains('resize')
    const sample = media.get(c.audioId)
    const limit = sample
      ? Math.max(
          0.01,
          Math.min(
            1e6,
            c.reversed
              ? c.duration + ((c.offset || 0) * s.p.bpm) / 60
              : ((sample.duration - (c.offset || 0)) * s.p.bpm) / 60,
          ),
        )
      : 1e6
    const row = b.closest('.lane'),
      rowHeight = row.getBoundingClientRect().height
    let to = i,
      preview
    return drag(
      e,
      (dx, dy, f) => {
        if (!preview && Math.abs(dx) + Math.abs(dy) < 4) return
        b.classList.add('moving')
        row.classList.add('movingRow')
        const crossProject = !resize && workspace.hint(f)
        to = resize ? i : clamp(i + Math.round(dy / rowHeight), 0, s.p.tracks.length - 1)
        const target = s.p.tracks[to]
        preview = motion(s, target, c, dx, { resize, alt: f.altKey, layer: f.shiftKey, limit, index })
        const { next, blocked, overlap, pairs, mode, preserve } = preview
        const top = rect.top + (to - i) * rowHeight
        b.style.left = next.start * s.px + 'px'
        b.style.width = Math.max(3, next.duration * s.px - 0.5) + 'px'
        b.style.transform = 'translateY(' + (top - rect.top) + 'px)'
        b.classList.toggle('rejected', !!blocked)
        if (crossProject) {
          hideGuide()
          return
        }
        const ghost = { ...next }
        for (const suffix of ['In', 'Out'])
          if (ghost['link' + suffix]) {
            delete ghost['link' + suffix]
            delete ghost['fade' + suffix]
          }
        for (const pair of pairs) {
          const suffix = pair.left === next ? 'Out' : 'In'
          ghost['fade' + suffix] = pair.duration
          ghost['curve' + suffix] =
            pair.left.linkOut && pair.left.linkOut === pair.right.linkIn ? pair.left.curveOut : mode
          ghost['link' + suffix] = true
        }
        art.innerHTML = fadeArt(ghost, false)
        const beat = next.start + (resize ? next.duration : 0)
        let label = resize ? 'End · ' + timeLabel(beat) : timeLabel(beat)
        if (pairs.length)
          label += '  /  Crossfade ' + pairs.map((pair) => +pair.duration.toFixed(3)).join(' + ') + ' beats'
        else if (overlap.length) label += preserve ? '  /  Custom fades kept' : '  /  Layer'
        else if (f.altKey || s.snapMode === 'off') label += '  /  Free'
        guide(f, blocked || label, rect.left + beat * s.px, top, rect.height, blocked)
      },
      (up) => {
        hideGuide()
        if (!preview) return b.isConnected && highlightClip(b)
        if (!resize && workspace.drop(up, () => workspace.selection())) return
        if (up.type === 'pointercancel') return redraw(true)
        if (preview.blocked) {
          toast(preview.blocked + ' · Clip stayed in place')
          return redraw(true)
        }
        if (
          to === i &&
          Math.abs(preview.next.start - c.start) < 1e-8 &&
          Math.abs(preview.next.duration - c.duration) < 1e-8
        )
          return redraw(true)
        const target = s.p.tracks[to]
        const label = preview.pairs.length ? 'Crossfade clips' : resize ? 'Trim clip' : 'Move clip'
        edit(
          label,
          () => {
            if (resize) trimAudioTail(c, c.duration, preview.next.duration, s.p.bpm)
            applyMotion(source, target, c, preview)
            select(to, target.clips.indexOf(c))
          },
          true,
        )
        if (preview.overlap.length && !preview.pairs.length && ['power', 'linear'].includes(preview.mode))
          toast(
            preview.preserve
              ? 'Kept your manual fades. Use Fades to link the overlap.'
              : 'Layered clips. Crossfades need two overlapping ends.',
          )
      },
      true,
    )
  }
  const stem = el.closest('.stem')
  if (stem) {
    const c = C(),
      index = +stem.dataset.v,
      old = c.notes[index].velocity
    let prev, n
    return drag(
      e,
      (_, dy) => {
        const velocity = clamp(old - dy / 42, 0.01, 1)
        if (!prev && velocity === old) return
        prev ??= snapshot('Set velocity')
        n ??= writableNote(c, index)
        n.velocity = velocity
        stem.style.height = n.velocity * 90 + '%'
      },
      () => {
        if (prev && n.velocity !== old) {
          remember(prev.label, prev)
          changed(prev.label)
        }
      },
    )
  }
  const area = el.closest('#rollGrid')
  if (!area || el.closest('#keys') || !C() || fileBusy || T()?.frozen) return
  const c = C(),
    existing = el.closest('.note:not(.ghost)'),
    r = area.getBoundingClientRect(),
    resize = el.classList.contains('resize')
  let prev
  s.pickFocus='notes'
  if(existing && picks.item(e,'notes',c.notes[+existing.dataset.n]))return
  if(!existing && (!s.pencil || e.ctrlKey || e.metaKey || e.shiftKey))return picks.box(e,'notes',area)
  if (s.pick) {
    s.pick=null
    picks.paint(s)
  }
  if (!existing) {
    const pos = (e.clientX - r.left - 47) / s.rpx
    if (pos < 0 || pos >= c.duration) return
    const maxStart =
      s.snapMode === 'grid' && !e.altKey
        ? Math.floor((c.duration - 0.01) / s.grid) * s.grid
        : c.duration - 0.01
    const at = snapBeat(pos, s, { px: s.rpx, alt: e.altKey, edges: c.notes, max: Math.max(0, maxStart) })
    prev = snapshot('Draw note')
    c.notes = c.notes.concat(
      note(
        lockedPitch(s, 127 - Math.floor((e.clientY - r.top) / s.nh)),
        at,
        Math.min(c.duration - at, s.grid * 2),
        0.76,
      ),
    )
    s.n = c.notes.length - 1
  } else s.n = +existing.dataset.n
  let n = N()
  const orig = { ...n },
    noteIndex = s.n
  if (s.tab === 'Score')
    s.score.page = Math.floor((n.start + (s.score.scope === 'track' ? c.start : 0)) / (4 * s.score.size))
  audio.listen(T(), [n.pitch], n.velocity, 0.28)
  if (!existing || s.tab === 'Score') detail(s, true)
  else {
    $('.note.sel')?.classList.remove('sel')
    existing.classList.add('sel')
    if (s.showAids) paintAidDock(s)
  }
  const target = $('.note.sel')
  const noteEdges =
    s.snapMode === 'smart'
      ? adjacent(
          c.notes,
          n,
          Math.max(0, orig.start - innerWidth / s.rpx),
          orig.start + orig.duration + innerWidth / s.rpx,
          s.rpx,
          new WeakMap(),
        )
      : []
  drag(
    e,
    (dx, dy, f) => {
      if (!prev) {
        if (Math.abs(dx) + Math.abs(dy) < 2) return
        prev = snapshot('Edit note')
        n = writableNote(c, noteIndex)
      }
      const opts = { px: s.rpx, alt: f.altKey, edges: noteEdges }
      if (resize || !existing) {
        const end = snapBeat(orig.start + orig.duration + dx / s.rpx, s, {
          ...opts,
          min: n.start + Math.min(0.03, orig.duration),
          max: c.duration,
        })
        n.duration = clamp(end - n.start, Math.min(0.03, c.duration - n.start), c.duration - n.start)
      } else {
        if (Math.abs(dx) >= 1)
          n.start = snapBeat(orig.start + dx / s.rpx, s, {
            ...opts,
            duration: n.duration,
            max: Math.max(0, c.duration - Math.min(n.duration, c.duration)),
          })
        else n.start = orig.start
        const pitchDelta = Math.round(dy / s.nh)
        n.pitch = pitchDelta ? lockedPitch(s, orig.pitch - pitchDelta) : orig.pitch
      }
      const at = n.start + (resize || !existing ? n.duration : 0)
      const rollBox = $('#notes').getBoundingClientRect()
      guide(
        f,
        (resize || !existing ? 'End · ' : '') +
          timeLabel(at) +
          (f.altKey || s.snapMode === 'off' ? ' / Free' : ''),
        r.left + 47 + at * s.rpx,
        rollBox.top,
        rollBox.height,
      )
      if (target) {
        target.style.left = 47 + n.start * s.rpx + 'px'
        target.style.top = (127 - n.pitch) * s.nh + 1 + 'px'
        target.style.width = Math.max(3, Math.min(n.duration, c.duration - n.start) * s.rpx - 1) + 'px'
        if (s.showAids) updateGuidePitch(target, n.pitch, n.velocity)
      }
    },
    (up) => {
      hideGuide()
      if (!prev) return
      if (up.type === 'pointercancel') {
        c.notes = prev.p.tracks[s.t].clips[s.c].notes
        s.n = existing ? noteIndex : -1
        detail(s, true)
        return
      }
      if (!existing || JSON.stringify(n) !== JSON.stringify(orig)) {
        invalidateRange(c.notes)
        invalidateNoteAid(c.notes)
        remember(prev.label, prev)
        changed(prev.label)
      }
    },
    true,
  )
})
let paramStart
document.addEventListener('input', (e) => {
  const v = e.target,
    k = v.dataset.fx,
    mix = v.dataset.mix,
    a = v.dataset.param
  if (v.id === 'filterCommand') {
    $$('.commands > div').forEach(
      (row) => (row.hidden = !row.textContent.toLowerCase().includes(v.value.toLowerCase())),
    )
    return
  }
  if (a != null) {
    params[a] = +v.value
    v.nextElementSibling.textContent = (+v.value).toFixed(3)
    return
  }
  if (!k && !mix && v.id !== 'master') return
  paramStart ??= snapshot('Mix settings')
  if (k) {
    T().fx[k] = +v.value
    v.nextElementSibling.textContent = unitValue(k, +v.value)
  }
  if (mix) {
    s.p.tracks[+v.closest('.strip').dataset.i][mix] = +v.value
    if (mix === 'volume') v.nextElementSibling.textContent = (+v.value).toFixed(1) + ' dB'
  }
  if (v.id === 'master') {
    s.p.master = +v.value
    $('#masterVal').textContent = s.p.master.toFixed(1) + ' dB'
  }
  audio.graph?.update()
})
document.addEventListener('change', async (e) => {
  const v = e.target,
    val = v.value
  if (paramStart) {
    remember(paramStart.label, paramStart)
    paramStart = null
    changed('Mix settings', false, false)
    arrange(s)
    return
  }
  if (v.id === 'provider') {
    $('#serverModel').hidden = val === 'harness'
    $('#serverPath').value = defaultPath(val)
    $('#auth').value = ''
    return
  }
  if (v.id === 'approval') {
    automatic = val === 'auto'
    showConnections()
    sidebar()
    return
  }
  if (v.dataset.instrument != null && s.p.tracks[+v.dataset.instrument].frozen) return
  if (v.dataset.instrument != null)
    return edit('Instrument', () => (s.p.tracks[+v.dataset.instrument].instrument = val))
  if (v.id.startsWith('score')) {
    scoreChange(s, v)
    detail(s, true)
    return
  }
  switch (v.id) {
    case 'progressionPreset':
      if (val) {
        stopSequence()
        replaceSequence(s, [...progressions[Number(val.slice(3))]])
        detail(s)
      }
      break
    case 'chordBeats':
      stopSequence()
      s.chordBeats = Number(val)
      break
    case 'bpm':
      edit('Tempo', () => setTempo(s.p, val))
      break
    case 'rollScale':
    case 'rollRoot':
    case 'scale':
    case 'root':
      edit('Key and scale', () => {
        s.p.scale = ($('#rollScale') || $('#scale')).value
        s.p.root = +($('#rollRoot') || $('#root')).value
        stopSequence()
        fitSequence(s)
      })
      break
    case 'grid':
    case 'snapSize':
      s.grid = +val
      if (s.snapMode === 'off') s.snapMode = s.lastSnap || 'grid'
      redraw(true)
      break
    case 'snapMode':
      if (val === 'off') s.lastSnap = s.snapMode
      s.snapMode = val
      redraw(true)
      break
    case 'overlapMode':
      s.overlapMode = val
      break
    case 'program':
      preset = +val
      params = {}
      break
  }
})
const kb = 'awsedftgyhujk'
document.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase(),
    cmd = e.ctrlKey || e.metaKey
  if (api.browser && (k === 'tab' || (cmd && (['w', 'n', 't'].includes(k) || (k === 'o' && e.shiftKey))) ||
      (k === ' ' && e.target.matches?.('button:focus-visible')))) return
  if (cmd && (k === 'k' || k === 'f') && !e.altKey && !e.shiftKey) {
    e.preventDefault()
    if (!e.repeat) searchStudio()
    return
  }
  if (e.target.id === 'prompt' && k === 'enter' && !e.shiftKey) {
    e.preventDefault()
    return run('send')
  }
  if (e.target.id === 'rename' && k === 'enter') return dlg.querySelector('.primary').click()
  const visualKey =
    e.target.closest?.('#visPanel') &&
    (['escape', 'f10', 'f11'].includes(k) || (k === ' ' && e.target.type === 'range'))
  if (fileBusy || dragging || dlg.open || e.target.isContentEditable || (!visualKey && e.target.matches?.('input,select,textarea'))) return
  if (k === 'f1' && !cmd && !e.altKey) {
    e.preventDefault()
    if (!e.repeat) return run('manual')
    return
  }
  if (cmd && !e.altKey && k==='a' && !s.record) {
    e.preventDefault()
    if (e.repeat) return
    const roll = s.pickFocus==='notes' && $('#rollGrid') && !document.body.classList.contains('fold')
    return run('select:'+(e.shiftKey?'track':roll?'notes':s.pickFocus==='track' && !selection(s,'clips')?'track':'clips'))
  }
  if (!cmd && (k==='delete'||k==='backspace') && s.pickFocus==='notes' && !N() && !s.pick) {
    e.preventDefault()
    return
  }
  if (!cmd && k === 'f10' && e.shiftKey) {
    e.preventDefault()
    if (!e.repeat) {
      if (s.tab !== 'Visuals' || s.performance || document.body.classList.contains('fold'))
        activate('Visuals')
      visualPanel.cinema(true)
    }
    return
  }
  const action = cmd
    ? macTabAction(e) ?? {
        s: e.shiftKey ? 'as' : 'save',
        o: e.shiftKey ? 'folder' : 'open',
        n: 'new',
        c: e.shiftKey ? 'copyLane' : 'copy',
        v: 'paste',
        w: 'closeDoc',
        tab: e.shiftKey ? 'cycle:-1' : 'cycle:1',
        '\\': 'pair',
        z: e.shiftKey ? 'redo' : 'undo',
        y: 'redo',
        t: e.shiftKey ? 'themes' : 'add',
        g: 'snapToggle',
        r: 'reverseClip',
        f: e.shiftKey ? 'fades' : undefined,
        j: 'side',
        m: e.shiftKey ? 'tabScore' : undefined,
        d: 'duplicate',
        e: 'splitclip',
      }[k]
    : {
        ' ': e.shiftKey ? 'backplay' : 'space',
        home: 'home',
        r: 'record',
        l: 'loop',
        f10: 'visualToggle',
        f11: 'performance',
        tab: 'fold',
        delete: 'del',
        backspace: 'del',
      }[k]
  if (k === 'escape') {
    menu.hidden = true
    if (s.pick) return run('select:clear')
    if (s.performance) run('performance')
    else visualPanel.closeExpanded(s)
    return
  }
  if (action) {
    e.preventDefault()
    if (!e.repeat) run(action, action === 'add' ? $('.corner button') : null)
    return
  }
  if (!cmd && !e.repeat && k.length === 1 && kb.includes(k)) keyDown(60 + kb.indexOf(k))
})
addEventListener('keyup', (e) => {
  if (e.key.length === 1 && kb.includes(e.key.toLowerCase())) keyUp(60 + kb.indexOf(e.key.toLowerCase()))
})
addEventListener('blur', () => {
  for (const k of held.keys()) keyUp(k)
})
addEventListener('dragover', (e) => e.preventDefault())
addEventListener('drop', async (e) => {
  e.preventDefault()
  if (dlg.open && ($('#audioConverter') || $('#tracePanel'))) return
  if (!s.record && !fileBusy && e.dataTransfer.files.length && library.drop(e.dataTransfer, workspaceReady())) return
  if (workspaceReady() && e.dataTransfer.files.length) {
    const files = Array.from(e.dataTransfer.files)
    if (files.length === 1 && /\.(cure8theme|gif|jpe?g|png|webp)$/i.test(files[0].name))
      return openThemes(toast, files[0])
    await locked(async () => {
      for (const file of files) {
        try {
          await load(await api.drop(file, workspace.active.id))
        } catch (err) {
          fail(err)
        }
      }
    })
  }
})
addEventListener('resize', () => {
  clearTimeout(scrollTimer)
  scrollTimer = setTimeout(() => redraw(true), 90)
})
api.on('command', () => toast('Finish recording or wait for the file operation to complete.'))
api.on('progress', (n) => {
  const a = $('#progress')
  if (a) {
    a.hidden = false
    a.innerHTML =
      (typeof n === 'number' ? 'Downloading · ' + n + '% ' : esc(n) + ' ') + btn('cancel', 'X', '', 'Cancel')
  }
})
let lastTick = -1,
  previous = -1,
  prevHead,
  prevCursor,
  prevWave,
  prevWavePx
const analyser = new Float32Array(128)
function tick(ms) {
  requestAnimationFrame(tick)
  if (ms - lastTick < 22) return
  lastTick = ms
  if (['broadcast', 'sleeve', 'foundry'].includes(document.documentElement.dataset.layout))
    updateBroadcast(ms, audio, s.p.bpm)
  const at = audio.now(),
    head = $('#playhead'),
    cursor = $('#cliphead'),
    wave = $('#waveHead')
  if (
    previous === at &&
    prevHead === head &&
    prevCursor === cursor &&
    prevWave === wave &&
    prevWavePx === s.wavePx &&
    !audio.playing &&
    !s.performance &&
    !$('#transport .live[data-do=backplay],#transport .live[data-do=play]')
  )
    return
  previous = at
  prevHead = head
  prevCursor = cursor
  prevWave = wave
  prevWavePx = s.wavePx
  moveHeads(s, at, C())
  if (s.tab === 'Score') {
    syncScore(s, at)
    updateTake(ms, at)
  }
  if (s.performance) drawPerformance(s)
  const box = $('#arrange')
  if (audio.playing && !dragging && ms >= holdFollowUntil) {
    const follow = (viewport, x, inset = 0) => {
      const width = viewport.clientWidth - inset
      if (x > viewport.scrollLeft + width - 6 || x < viewport.scrollLeft)
        viewport.scrollLeft = Math.max(0, x - (audio.backward ? width - 25 : 22))
    }
    follow(box, at * s.px, head?.offsetLeft || 215)
    const c = C()
    if (c && at >= c.start && at < c.start + c.duration) {
      if (cursor) follow($('#notes'), (at - c.start) * s.rpx, 47)
      if (wave) follow($('#waveScroll'), (at - c.start) * s.wavePx)
    }
  }
  if (rec?.tap && $('#micLevel')) {
    rec.monitor?.tick(ms)
    $('#micLevel').value = Math.sqrt(rec.tap.peak)
    $('#micTime').textContent = rec.tap.seconds.toFixed(1) + ' s'
  }
  $('#voices').textContent = 'Voices　' + audio.voices.size
  if (audio.graph)
    document.querySelectorAll('#arrange .meter i').forEach((el) => {
      const meter = audio.graph.nodes[+el.id.slice(1)]?.meter
      if (!meter) return
      meter.getFloatTimeDomainData(analyser)
      let peak = 0
      for (const y of analyser) peak = Math.max(peak, Math.abs(y))
      el.style.height = Math.min(100, Math.sqrt(peak) * 150) + '%'
    })
  if (
    !audio.playing &&
    !audio.backward &&
    !dragging &&
    $('#bar [data-do=play].live,#bar [data-do=backplay].live')
  ) {
    bar(s)
    $$('.meter i').forEach((x) => (x.style.height = '0'))
  }
}
async function smoke() {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)),
    assert = (v, msg) => {
      if (!v) throw Error(msg)
    }
  const capture = async (capture) => {
    await wait(300)
    await api.report({ capture })
  }
  const proteus = async () => {
    if (!config.windows) return
    if (s.p.name !== 'Afterimage') await act('demo')
    const { checkVX } = await import('./proteus-check.js')
    await checkVX({ s, modal, dlg, api, assert, act, capture, wait, freeze, locked })
  }
  const layouts = async () => {
    if (s.p.name !== 'Afterimage') await act('demo')
    const { checkLayouts } = await import('./theme-check.js')
    await checkLayouts({ api, act, assert, wait, capture, audio })
  }
  const micTakes = async () => {
    await act('demo')
    const { checkTakes } = await import('./take-check.js')
    await checkTakes({
      s,
      act,
      assert,
      wait,
      capture,
      redraw,
      audio,
      api,
      locked,
      record,
      monitor: () => rec?.monitor,
      options: takes.options,
      setup: takes.setup,
      audition: takes.audition,
      importVoice,
      correctionService,
      workspace,
    })
    await sketchCheck()
  }
  const sketchCheck = async () => {
    const { checkSketch } = await import('./voice-check.js')
    await checkSketch({ s, act, api, assert, audio, wait, capture, options: takes.options, locked, importVoice, record })
  }
  const cues = async () => {
    await act('stop')
    const { checkReverseClip } = await import('./reverse-clip-check.js')
    await checkReverseClip({ assert })
    const { checkBackplay } = await import('./backplay-check.js')
    await checkBackplay({ assert, wait })
    await act('demo')
    const { checkCues } = await import('./cue-check.js')
    await checkCues({ s, act, assert, wait, redraw, audio, keyDown, keyUp })
    const { checkTimeline } = await import('./timeline-check.js')
    await checkTimeline({
      s,
      act,
      assert,
      wait,
      capture,
      redraw,
      audio,
      stash: (bytes) => api.stash(bytes, workspace.active.id),
    })
  }
  const aids = async () => {
    await act('demo')
    const { checkAids } = await import('./aid-check.js')
    await checkAids({
      s,
      act,
      assert,
      wait,
      capture,
      redraw,
      config,
      controlContext,
      runControl,
      ask,
      chat: () => chat,
      audio,
    })
  }
  const visuals = async () => {
    await act('demo')
    const { checkVisuals } = await import('./visual-check.js')
    await checkVisuals({ s, api, assert, act, capture, wait, config, ask, proposal: () => proposal, redraw })
  }
  try {
    if (await api.report({ proteusOnly: true })) {
      await proteus()
      return await api.report({ finished: true })
    }
    if (await api.report({ layoutOnly: true })) {
      await layouts()
      return await api.report({ finished: true })
    }
    if (await api.report({ extensionsOnly: true })) {
      const { checkExtensions } = await import('./extensions/check.js')
      await act('demo')
      await checkExtensions({ s, act, api, assert, capture, wait, select, extensions })
      return await api.report({ finished: true })
    }
    if (await api.report({ sketchOnly: true })) {
      await sketchCheck()
      return await api.report({ finished: true })
    }
    if (await api.report({ takeOnly: true })) {
      await micTakes()
      return await api.report({ finished: true })
    }
    if (await api.report({ cueOnly: true })) {
      await cues()
      return await api.report({ finished: true })
    }
    if (await api.report({ aidOnly: true })) {
      await aids()
      return await api.report({ finished: true })
    }
    if (await api.report({ visualOnly: true })) {
      await visuals()
      return await api.report({ finished: true })
    }
    await capture('arrange')
    const { checkThemes } = await import('./theme-check.js')
    const beforeThemeTest = JSON.stringify(s.p)
    await checkThemes({ assert, capture, wait, api, act, audio })
    const { checkFadeAudio } = await import('./fade-audio-check.js')
    await checkFadeAudio({ assert })
    assert(beforeThemeTest === JSON.stringify(s.p), 'Theme edits changed music')
    const find = async (query, kind) => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }),
      )
      const q = $('#findQuery')
      assert(dlg.open && q && document.activeElement === q, 'Global find shortcut')
      q.value = query
      q.dispatchEvent(new Event('input', { bubbles: true }))
      $('#findKinds [data-kind="' + kind + '"]').click()
      return (key) => q.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    }
    await act('play')
    const findAnchor = audio.anchor,
      findBeat = audio.now()
    let press = await find('piano', 'All')
    await capture('find')
    press('ArrowDown')
    assert($('#findQuery').getAttribute('aria-activedescendant') === 'findRow1', 'Keyboard navigation')
    press('Escape')
    assert(!dlg.open, 'Close search')
    press = await find('Raindrops', 'Clips')
    press('Enter')
    await wait(100)
    assert(C()?.name === 'Raindrops' && $('#arrange .chosen'), 'Reveal clip')
    assert(audio.playing && audio.anchor === findAnchor && audio.now() > findBeat, 'Find reset playback')
    await act('stop')
    press = await find('C5', 'Notes')
    press('Enter')
    await wait(50)
    assert(N()?.pitch === 72 && $('#notes .note.sel'), 'Reveal note')
    press = await find('reverb', 'Tools')
    press('Enter')
    await wait(50)
    assert(s.tab === 'Device' && document.activeElement.dataset.fx === 'reverb', 'Reveal effect')
    press = await find('<no-such-&-result>', 'Files')
    assert(!$('#findMatches [data-hit]'), 'Empty search')
    press('Escape')
    select(2)
    activate('Clip')
    redraw()
    await act('home')
    console.log('Find tests passed')

    const first = workspace.active
    const original = T().clips[s.c]
    const prior = JSON.stringify(original)
    await act('copy')
    await act('new')
    assert(
      workspace.tabs.length === 2 && workspace.active !== first && undo.length === 0,
      'New tab isolation',
    )
    const second = workspace.active
    press = await find(first.state.p.name, 'Projects')
    press('Enter')
    await wait(70)
    assert(workspace.active === first, 'Find across tabs')
    workspace.focus(second.id)
    await act('paste')
    assert(
      C() !== original && C().notes !== original.notes && C().notes.length === original.notes.length,
      'Cross-tab clipboard',
    )
    await act('undo')
    assert(!C() && undo.length === 0, 'Destination undo')
    await act('redo')
    assert(C()?.notes.length === original.notes.length, 'Destination redo')
    const paired = await propose({ action: 'workspace', op: 'split', project: 1 })
    assert(paired.status === 'review' && !workspace.peer, 'Unapproved project split')
    await act('apply')
    assert(workspace.peer === first && $('#peerArrange .block'), 'Second project visible')
    const pointer = (el, type, x, y) =>
      el.dispatchEvent(new PointerEvent(type, { button: 0, bubbles: true, clientX: x, clientY: y }))
    function across(src, dest) {
      const a = $(src).getBoundingClientRect(),
        b = $(dest).getBoundingClientRect()
      pointer($(src), 'pointerdown', a.left + 14, a.top + 12)
      pointer(window, 'pointermove', b.left + 40, b.top + 14)
      pointer(window, 'pointerup', b.left + 40, b.top + 14)
    }
    const originTracks = first.state.p.tracks.length
    across('#arrange .block', '#peerArrange .lane .grid')
    assert(
      workspace.active === first && C() && JSON.stringify(original) === prior,
      'Drag from active to comparison',
    )
    await act('undo')
    assert(undo.length === 0 && s.p.tracks.length === originTracks, 'Undo across split')
    across('#peerArrange .block', '#arrange .lane .grid')
    assert(undo.length === 1 && workspace.active === first, 'Drag from comparison to active')
    await act('undo')
    assert(JSON.stringify(original) === prior, 'Original clip still intact')
    await act('focusPeer')
    assert(workspace.active === second && undo.length === 1, 'Focus follows editor with isolated history')
    await act('focus:' + first.id)
    await act('copyLane')
    await act('focus:' + second.id)
    await act('paste')
    assert(s.p.tracks.length === 2 && T().clips.length > 0, 'Copy whole track')
    await wait(700)
    await capture('split')
    await act('pair')
    assert(!workspace.peer && $('#peerPane').hidden, 'Single project mode')
    await api.changed(false, second.id)
    second.state.dirty = false
    await act('closeDoc')
    assert(workspace.active === first && workspace.tabs.length === 1, 'Closing tab lost original')
    select(2)
    redraw()
    console.log('Project tab tests passed')
    for (const key of ['logic', 'fl', 'live']) {
      const fixture = await api.report({ importFixture: key })
      if (!fixture) continue
      await load(fixture)
      assert(
        s.dirty && dlg.open && dlg.querySelector('[data-do="saveImport"]'),
        'Missing native conversion option',
      )
      const clips = s.p.tracks.flatMap((t) => t.clips)
      if (key === 'logic') {
        assert(
          clips.some((c) => c.audioId && media.has(c.audioId) && !c.offline),
          'Expected Logic audio placements',
        )
        await capture('logicImport')
      }
      dlg.close()
      const saved = await api.report({ convertFixture: { id: workspace.active.id, project: s.p } })
      assert(
        saved.tracks === s.p.tracks.length &&
          saved.clips === clips.length &&
          saved.assets === new Set(clips.filter((c) => c.audioId && !c.offline).map((c) => c.audioId)).size,
        'Native conversion lost clips or media',
      )
      console.log('Native round trip', key, JSON.stringify(saved))
      s.dirty = false
      await act('closeDoc')
      assert(workspace.active === first, 'Close import failed')
    }
    const { checkEditor } = await import('./web/smoke.js')
    await checkEditor({ api, web, workspace, act, propose, wait, assert, capture, audio })
    select(2)
    redraw()
    await act('separate')
    assert(
      $('#stemPort') && $('#stemLab') && $('#stemToken') && $('#stemLab [data-lab="start"]').disabled,
      'Pipeline must require local connection',
    )
    await capture('stemLab')
    const jobId = await api.report({ pipelineJob: true })
    if (jobId) {
      const connect = $('#stemLab [data-lab="connect"]')
      connect.click()
      while (connect.disabled) await wait(40)
      assert(!$('#stemLab [data-lab="start"]').disabled, 'Cannot connect to service')
      first.stemJob = await api.separate('job', { id: jobId })
      await openStems()
      assert($$('#stemResult [data-asset]').length === 14, 'Expected 9 WAV and 5 MIDI')
      assert($('#stemResult .labFile .cut').clientWidth > 45, 'Hidden stem file names')
      await capture('stemResults')
      for (const name of ['bass.wav', 'merged.mid']) {
        const add = $('#stemLab [data-asset="' + name + '"]')
        add.click()
        while (add.disabled) await wait(40)
        assert(
          !$('#stemError').textContent && s.p.tracks.length > originTracks,
          'Failed import ' + name + ' ' + $('#stemError').textContent,
        )
        assert(
          name === 'bass.wav' ? C()?.audioId && C().start === 0 : T().clips.some((c) => c.notes.length),
          'Missing content ' + name,
        )
        await act('undo')
        assert(s.p.tracks.length === originTracks, 'Cannot undo stem import')
      }
      delete first.stemJob
      console.log('Live stem and MIDI imports passed')
    }
    dlg.close()
    const agentStatus = await api.agents('status')
    assert($('#agentTools') && $('#dictate'), 'Missing voice controls')
    $('#agentTools').click()
    for (let i = 0; i < 80 && !$('#reviewMode'); i++) await wait(30)
    assert($('#reviewMode'), 'Missing decision setup')
    if (agentStatus.python) {
      const choose = async (value) => {
        const sel = $('#reviewMode')
        sel.value = value
        sel.dispatchEvent(new Event('change', { bubbles: true }))
        while (sel.disabled) await wait(20)
        assert(sel.value === value, 'Cannot set review engine')
      }
      await choose(agentStatus.installed ? 'laya' : 'freefall')
      $('#testDecision').click()
      for (let i = 0; i < 400 && $('#reviewMode').disabled; i++) await wait(100)
      const checks = $('#agentStatus').textContent
      console.log('Agent decisions', agentStatus.installed ? 'Laya' : 'Freefall', checks)
      assert(checks.includes('Delete track · Review'), 'Decision worker failed: ' + checks)
      await capture('decisions')
      automatic = true
      const result = await propose(
        { action: 'removeTrack', track: 1 },
        'Studio controls',
        false,
        captureTarget(),
        'Delete the first track',
      )
      assert(
        result.status === 'review' &&
          result.labels[0].includes('Freefall') &&
          s.p.tracks.length === originTracks,
        'Decision engine did not hold the destructive edit',
      )
      await act('discard')
      automatic = false
      await choose('off')
    }
    dlg.close()
    const roll = $('#rollGrid'),
      r = roll.getBoundingClientRect(),
      orig = C().notes.length
    const event = {
      clientX: r.left + 86,
      clientY: $('#notes').getBoundingClientRect().top + 30,
      button: 0,
      bubbles: true,
    }
    roll.dispatchEvent(new PointerEvent('pointerdown', event))
    window.dispatchEvent(new PointerEvent('pointerup', event))
    assert(C().notes.length === orig + 1, 'Pointer note edit')
    await act('undo')
    assert(C().notes.length === orig, 'Undo note edit')
    const pairs = await api.report({ midiCheck: s.p })
    assert(pairs === events(s.p).length, 'MIDI round trip ' + pairs + ' vs ' + events(s.p).length)
    assert($$('.block').length > 15 && $$('.note').length > 5, 'Missing clip content')
    await act('play')
    await wait(850)
    const at = audio.now()
    await act('stop')
    const buf = await render(s.p, 44100, 5),
      bytes = wav(buf)
    const pcm = buf.getChannelData(0),
      rms = Math.sqrt(pcm.reduce((sum, x) => sum + x * x, 0) / pcm.length)
    assert(rms > 0.003 && rms < 0.6 && at > 0.1, 'Silent playback')
    const test = await decode(bytes)
    assert(test.duration > 4.99, 'Invalid rendered WAV')
    const n = T().clips.length
    await act('duplicate')
    assert(T().clips.length === n + 1, 'Duplicate')
    await act('undo')
    assert(T().clips.length === n, 'Undo')
    const unchanged = JSON.stringify(s.p)
    for (const [ti, part] of [
      [0, 'piano'],
      [0, 'guitar'],
      [3, 'bassTab'],
      [5, 'kit'],
      [2, 'altoSax'],
      [2, 'tenorSax'],
      [2, 'sopranoSax'],
      [2, 'bariSax'],
      [2, 'treble'],
      [2, 'bass'],
      [2, 'viola'],
    ]) {
      select(ti)
      setPart(s, part)
      s.tab = 'Score'
      redraw()
      await paintScore(s)
      assert(
        $('.musicSystem svg') && $('.musicSystem svg').querySelectorAll('text').length > 3,
        'No sheet for ' + part + ' ' + $('.musicPaper')?.textContent?.slice(0, 120),
      )
      if (['piano', 'guitar', 'kit', 'altoSax'].includes(part)) {
        assert(document.fonts.check('16px Bravura'), 'Score font missing')
        await wait(1250)
        await capture(part)
      }
    }
    assert(unchanged === JSON.stringify(s.p), 'Score must never change the MIDI source')
    setPart(s, 'auto')
    const pick = document.querySelector('.musicSystem .vf-notehead')
    if (pick) {
      const box = pick.getBoundingClientRect()
      pick.dispatchEvent(
        new MouseEvent('click', { bubbles: true, clientX: box.left + 2, clientY: box.top + 2 }),
      )
      assert(s.n >= 0, 'Score click did not select MIDI')
      audio.beat = 0
    }
    const roll2 = $('#rollGrid'),
      pos = roll2.getBoundingClientRect(),
      n2 = C().notes.length
    const move = { ...event, clientX: pos.left + 100, clientY: $('#notes').getBoundingClientRect().top + 34 }
    const oldSheet = $('.musicSystem svg')
    roll2.dispatchEvent(new PointerEvent('pointerdown', move))
    window.dispatchEvent(new PointerEvent('pointerup', move))
    await wait(200)
    assert(
      C().notes.length === n2 + 1 && $('.musicSystem svg') !== oldSheet && $('.musicSystem svg'),
      'Score refreshed on piano roll edit',
    )
    await act('undo')
    assert(C().notes.length === n2, 'Score edit undo')
    await (await import('./score-check.js')).testStaffEditor({ s, act, assert, paintScore })
    s.score.scope = 'track'
    await act('scoreNext')
    await paintScore(s)
    assert(s.score.page === 1 && $('#pageCount').textContent.startsWith('5'), 'Track score page')
    s.score = scoreSettings()
    await act('tabDevice')
    await capture('device')
    await act('tabTheory')
    await act('chord:0')
    await act('progression')
    assert(C().notes.length === 3, 'Chord insert')
    await act('undo')
    await act('tabTheory')
    select(0)
    await act('tabTheory')
    const preset = $('#progressionPreset')
    preset.value = 'seq1'
    preset.dispatchEvent(new Event('change', { bubbles: true }))
    await act('seventh')
    assert(s.progression.length === 4 && $('.detected button'), 'MIDI detection or chord preset')
    await act('listenChords')
    await wait(140)
    assert($('.sequence .on'), 'Sequence preview')
    await act('listenChords')
    await wait(900)
    await capture('theory')
    $('#arrange').scrollTo(0, 0)
    await wait(60)
    const oldKey = s.p.root
    across('[data-theory="key:0:0"]', '#arrange .lane .grid')
    assert(
      C()?.notes.length === 3 &&
        C().duration === s.chordBeats &&
        C().start % s.grid === 0 &&
        s.p.root === oldKey,
      'Drag a chord from the wheel',
    )
    await act('undo')
    activate('Theory')
    $('#arrange').scrollTo(0, 0)
    await wait(60)
    across('.wheel [data-theory="progression"]', '#arrange .lane .grid')
    assert(
      C()?.notes.length === 16 && C().duration === s.chordBeats * 4,
      'Drag a progression ' +
        JSON.stringify([
          C()?.name,
          C()?.notes.length,
          C()?.duration,
          s.chordBeats,
          s.progression,
          $('#toast').textContent,
        ]),
    )
    await act('undo')
    activate('Theory')
    console.log('Chord drag tests passed')
    await act('omitChord:1')
    s.chordBeats = 2
    await act('progression')
    assert(C().notes.length === 12 && C().duration === 6, 'Seventh chord duration or removal')
    await act('undo')
    await act('tabTheory')
    await act('readChords:song')
    assert($('.detected button'), 'No arrangement analysis')
    await act('newmelody')
    assert(C().duration === 6 && C().notes.length >= 6, 'Melody does not follow progression')
    await act('undo')
    s.seventh = false
    s.chordBeats = 4
    await act('tabMix')
    await capture('mix')
    await act('performance')
    await capture('performance')
    await act('performance')
    await studioConnections()
    assert(
      $('#provider') && $('#approval') && $('#bridgePort') && (config.engineMB === 0 || $('[data-do="model:file"]')),
      'Missing connections',
    )
    if (config.lite) {
      assert(
        !config.engine &&
          !config.bundled &&
          config.mode === 'off' &&
          (config.engineMB === 0 || ($('[data-do="download:engine"]') && $('[data-do="download:0"]'))),
        'Lite must have no preinstalled engine but keep model setup',
      )
    }
    await wait(1000)
    await capture('connections')
    await setBridge('start')
    assert(config.bridge.port && config.bridge.enabled && !config.bridge.token, 'Bridge startup')
    dlg.close()
    const remote = async (bridgeTest, body) => api.report({ bridgeTest, body })
    const state = (await remote('state')).json
    assert(
      state.workspace?.active === 1 &&
        state.workspace.projects.length === 1 &&
        state.project?.bpm === s.p.bpm &&
        state.tracks.length === s.p.tracks.length &&
        state.notes.length,
      'Bridge state read',
    )
    const remoteTools = (await remote('tools')).json
    assert(Object.keys(tools).every(name => remoteTools.tools[name] === tools[name]), 'Missing app commands')
    assert(remoteTools.tools.voiceSampler && remoteTools.voiceSampler?.action === 'voiceSampler', 'Missing voice pattern command')
    const staged = await remote('execute', {
      revision,
      commands: [
        { action: 'setProject', bpm: 131 },
        { action: 'setTrack', track: 1, volume: -12 },
        { action: 'score', part: 'guitar' },
      ],
    })
    assert(staged.json.status === 'review' && proposal && s.p.bpm !== 131, 'Remote edit skipped review')
    await act('apply')
    assert(s.p.bpm === 131 && s.p.tracks[0].volume === -12 && s.tab === 'Score', 'Approved batch failed')
    await act('undo')
    assert(
      s.p.bpm === state.project.bpm && s.p.tracks[0].volume === state.tracks[0].volume,
      'One-step agent undo',
    )
    automatic = true
    const stale = await remote('execute', {
      revision: state.revision,
      commands: [{ action: 'tempo', value: 141 }],
    })
    assert(stale.status !== 200 && s.p.bpm !== 141, 'Stale request')
    const partial = await remote('execute', {
      commands: [
        { action: 'tempo', value: 123 },
        { action: 'setTrack', track: 99999, volume: -20 },
      ],
    })
    assert(partial.status !== 200 && s.p.bpm !== 123, 'Partial edit')
    const mcp = await remote('mcp', {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'cure8_execute',
        arguments: {
          commands: [
            { action: 'view', tab: 'Mix' },
            { action: 'transport', op: 'seek', beat: 2 },
            { action: 'transport', op: 'play' },
          ],
        },
      },
    })
    assert(
      mcp.json.result?.structuredContent?.status === 'applied' &&
        audio.playing &&
        s.tab === 'Mix' &&
        audio.now() >= 2,
      'MCP playback ' + JSON.stringify(mcp).slice(0, 220),
    )
    await remote('execute', { commands: [{ action: 'transport', op: 'stop' }] })
    assert(!audio.playing, 'REST stop')
    const guarded = await remote('execute', { commands: [{ action: 'file', op: 'wav' }] })
    assert(guarded.json.status === 'review' && proposal, 'WAV export not confirmed')
    await act('discard')
    await studioConnections()
    await setBridge('stop')
    assert(!config.bridge.enabled && !automatic, 'Bridge still enabled')
    const mock = await api.report({ mock: 'start' })
    $('#provider').value = 'harness'
    $('#provider').dispatchEvent(new Event('change', { bubbles: true }))
    $('#auth').value = mock.token
    $('#port').value = mock.port
    await act('connect')
    assert(
      config.mode === 'harness' && config.tokenSet && !JSON.stringify(config).includes(mock.token),
      'Connection credential leaked',
    )
    dlg.close()
    s.edit = false
    $('#prompt').value = 'Explain the session.'
    await ask()
    assert(chat.at(-1).text === 'Test reply', 'Custom harness ask')
    s.edit = true
    $('#prompt').value = 'Set track 1 to 35 percent right and open the mixer.'
    await ask()
    assert(proposal?.labels.length === 2, 'Custom harness proposal')
    await act('apply')
    assert(s.p.tracks[0].pan === 0.35 && s.tab === 'Mix', 'Harness edit')
    await act('undo')
    $('#prompt').value = 'Open the orbit visualizer'
    await ask()
    assert(proposal?.staged.control?.action === 'visuals', 'Harness visual proposal')
    await act('apply')
    assert(s.tab === 'Visuals' && s.visuals.scene === 'orbit', 'Harness visual edit')
    await act('tabMix')
    console.log('Harness visual control passed')
    await api.report({ mock: 'end' })
    config = await api.model(config.lite ? 'off' : 'bundled')
    if (config.lite) {
      const ok = await api.report({ localSetup: true })
      if (ok !== undefined && ok !== null) assert(ok, 'Optional local engine failed')
      console.log('Lite optional engine', ok ?? 'not configured')
    }
    console.log(
      'Control tests passed',
      JSON.stringify({ actions: Object.keys(tools).length, lite: config.lite }),
    )
    $('#prompt').value =
      config.mode === 'off' ? '{"action":"volume","track":4,"value":-3}' : 'Turn the bass down by 3 dB'
    await ask()
    await act('apply')
    assert(s.p.tracks[3].volume === -10, 'Volume request')
    if (config.bundled) {
      $('#prompt').value = 'Add four bars of drums'
      await ask()
      assert(proposal, 'AI request')
      await act('apply')
      assert(T().instrument === 'drums', 'AI drums')
    }
    await settings()
    assert(dlg.open && dlg.clientHeight > 350 && $('#input'), 'Settings dialog')
    await wait(600)
    await capture('settings')
    dlg.close()
    await act('stop')
    await act('mic')
    assert($('#micSource') && $('#dialog .startMic'), 'Missing recording setup')
    dlg.close()
    const ctx = audio.ensure(),
      feed = ctx.createMediaStreamDestination(),
      tone = ctx.createOscillator(),
      level = ctx.createGain()
    tone.frequency.value = 440
    level.gain.value = 0.28
    tone.connect(level)
    level.connect(feed)
    tone.start()
    await locked(() => record(feed.stream, true))
    await wait(850)
    assert(s.record && rec.tap.peak > 0.1 && $('#micLevel'), 'Microphone meter')
    await capture('mic')
    await act('stop')
    tone.stop()
    tone.disconnect()
    level.disconnect()
    assert(
      feed.stream.getTracks().every((tr) => tr.readyState === 'ended'),
      'Recording input left running',
    )
    const micClip = C(),
      micId = micClip.audioId
    const wave = await api.load(micId)
    assert(wave[0] === 82 && wave[1] === 73 && media.get(micId).duration > 0.5, 'Microphone PCM recording')
    await act('transcribe')
    assert($('.transcribeModes'), 'Transcription menu')
    await wait(350)
    await capture('audioToMidi')
    const cancelled = act('transcribe:melody')
    for (let i = 0; i < 50 && !$('#cancelConvert'); i++) await wait(10)
    dlg.querySelector('[data-do="dismiss"]').click()
    await cancelled
    assert(C() === micClip && !dlg.open, 'Dismissed transcription changed the project')
    const convertReview = await propose({ action: 'transcribe', mode: 'melody' })
    assert(convertReview.status === 'review' && C() === micClip, 'Conversion bypassed review')
    await act('apply')
    assert(
      T().mute && C().start === micClip.start && C().notes.some((n) => n.pitch === 69),
      'Mic conversion did not preserve A4',
    )
    assert(s.p.tracks.at(-2).clips[0].audioId === micId, 'Conversion modified the source')
    T().mute = false
    const midiSource = JSON.stringify(C().notes)
    const snippet = () => render({ ...s.p, tracks: [T()] }, ctx.sampleRate, 1)
    const clean = await snippet()
    const freezeReview = await propose({ action: 'freezeMidi', op: 'freeze' })
    assert(freezeReview.status === 'review' && !T().frozen, 'Freeze bypassed review')
    await act('apply')
    assert(T().frozen && C().audioId && $('#tabs .freezeControl'), 'Freeze did not render')
    const frozenBytes = await api.load(C().audioId),
      reloaded = await decode(frozenBytes)
    media.set(C().audioId, reloaded)
    const bounce = await snippet()
    const left = clean.getChannelData(0),
      right = bounce.getChannelData(0)
    let err = 0,
      power = 0
    for (let i = 0; i < left.length; i++) {
      err += (left[i] - right[i]) ** 2
      power += left[i] ** 2
    }
    console.log('Freeze relative RMS', Math.sqrt(err / power), power)
    assert(power > 0.01 && Math.sqrt(err / power) < 0.025, 'Frozen audio changed')
    await wait(450)
    await capture('freeze')
    await propose({ action: 'freezeMidi', op: 'unfreeze' })
    await act('apply')
    assert(!T().frozen && JSON.stringify(C().notes) === midiSource, 'MIDI loss after unfreeze')
    await act('undo')
    assert(T().frozen && media.has(C().audioId), 'Frozen undo lost source')
    await act('undo')
    await act('undo')
    await act('undo')
    await act('home')
    console.log('Recording, audio-to-MIDI and freeze tests passed')
    const list = config.windows ? await api.scan() : []
    const devices = await navigator.mediaDevices.enumerateDevices()
    console.log(
      'Device check',
      JSON.stringify({
        audio: devices.map((d) => d.kind),
        midi: midi?.inputs.size,
        outputs: midi?.outputs.size,
      }),
    )
    select(2)
    s.arm = 2
    await act('tabScore')
    await act('record')
    keyDown(60)
    await wait(400)
    assert(s.liveTake?.notes[0]?.pitch === 60 && $('.musicSystem svg'), 'Live score input')
    keyUp(60)
    await act('stop')
    assert(C()?.notes?.length === 1 && C().notes[0].duration > 0.05, 'MIDI take')
    const id = await api.stash(bytes, workspace.active.id)
    await putAudio({ id, name: 'Bounce.wav', bytes }, false, 0)
    await api.autosave(s.p, workspace.active.id)
    await api.changed(false, workspace.active.id)
    const saved = await api.recover()
    const restored = saved.project.tracks.at(-1).clips[0].audioId
    assert(restored && restored !== id, 'Audio identities must be private to each loaded project')
    assert((await api.load(restored)).length === bytes.length, 'Restore audio')
    await api.cancel()
    const { checkClipEditing } = await import('./clip-check.js')
    await act('new')
    await checkClipEditing({
      s,
      assert,
      wait,
      capture,
      act,
      redraw,
      stash: (bytes) => api.stash(bytes, workspace.active.id),
    })
    await visuals()
    await aids()
    await cues()
    await micTakes()
    await layouts()
    await proteus()
    await api.report({
      finished: true,
      at,
      rms,
      notes: events(s.p).length,
      plugins: list.length,
      model: config.bundled,
    })
  } catch (e) {
    await api.report({ finished: true, error: e.stack })
  }
}
let booted = false,
  launching = false,
  launchSignal = false
api.on('launch', () => {
  launchSignal = true
  void drainLaunches()
})
async function drainLaunches() {
  if (!booted || launching) return
  if (!workspaceReady()) return setTimeout(drainLaunches, 500)
  launching = true
  launchSignal = false
  let more = false
  try {
    await locked(async () => {
      const opened = await api.queuedProject()
      if (opened) {
        more = true
        await load(opened)
      }
    })
  } catch (e) {
    fail(e)
    more = true
  } finally {
    launching = false
    if ((more || launchSignal) && !fileBusy) setTimeout(drainLaunches, 150)
  }
}
async function boot() {
  installLocale()
  await loadAppearance()
  audio.invalidate(s.p)
  config = await api.config()
  launches(config, !!api.browser)
  setKeyPlatform(config.system)
  for (const el of $$('#projects [title]')) el.title = keyHint(el.title)
  visualPanel.init({
    audio,
    held,
    icon,
    toast,
    fail,
    save: api.visualExport,
    mixdown: () => act('wav'),
    keep: (state) => {
      if (state !== s || s.record || fileBusy || acting) throw Error('Finish the current edit first.')
      const label = 'Keep visual look'
      remember(label)
      s.p.visuals = readLook(s.visuals)
      changed(label, false, false)
      toast('Look attached. Save the project to keep it.')
    },
  })
  workspace = startWorkspace()
  workspace.active.undo = undo
  workspace.active.redo = redo
  completion = setupCompletion({
    state: () => s, workspace, edit, redraw, modal, toast, fail, ready: workspaceReady,
    open: () => locked(() => fileAction('open')),
    create: (p) => locked(async () => {
      const r = await api.project('new', workspace.active.id)
      if (r) {
        await load({ project: p, id: r.id })
        changed('Genre starter')
      }
    }),
    ask: async (context) => {
      if (busy || acting || proposal || fileBusy) throw Error('Finish the current request first.')
      busy = true
      sidebar()
      try { return await askForNotes(api, config, context) }
      finally { busy = false; sidebar() }
    },
  })
  lessons = setupLessons({
    api, workspace, modal, toast, fail, reviewAgent, edit, select, activate, redraw, act, btn,
    state: () => s, ready: () => workspaceReady() && !busy && !proposal,
    practice: () => locked(createPractice), save: () => locked(() => fileAction('save')),
    close: (id) => locked(() => workspace.close(id)),
    model: async (context, prompt) => {
      if (api.browser || config.mode === 'off') throw Error('Connect a model in Studio settings first.')
      if (busy || acting || fileBusy) throw Error('Finish the current request first.')
      busy = true
      try { return await api.ai({ prompt, edit: true, context, tools: { lesson: tools.lesson } }) }
      finally { busy = false; sidebar() }
    },
  })
  web = api.browser?.web ?? installWeb({
    tab: () => workspace.active,
    tabs: () => workspace.tabs,
    modal,
    toast,
    ready: workspaceReady,
    insert: (fn, beat) => locked(() => insertDownload(fn, beat)),
    cycle: (n) => workspace.cycle(n),
    redraw,
    drag,
  })
  $('#findButton').innerHTML = icon('Search') + `<span>Find anything</span><kbd>${keyHint(api.browser ? 'Ctrl F' : 'Ctrl K')}</kbd>`
  $('#findButton').onclick = searchStudio
  await extensions.init()
  connectScoreEditor({
    edit,
    drag,
    toast,
    ready: (state) => s === state && !fileBusy && !dragging && !dlg.open && !s.record,
  })
  installTheoryDrag({
    getState: () => s,
    workspace,
    ready: workspaceReady,
    toast,
    insert: ({ item, target, index, beat, alt }) => {
      const stay = target === workspace.active
      stopSequence()
      workspace.paste(item, target, index, beat, alt)
      if (stay) activate('Theory')
    },
  })
  if (!api.browser) installAgents({
    windows: config.windows,
    api,
    modal,
    dlg,
    toast,
    getProject: () => s.p,
    getInput: () => inputId,
    canRecord: () => !s.record && !busy && !fileBusy,
  })
  for (const b of $$('[data-i]')) b.innerHTML = icon(b.dataset.i)
  redraw()
  if (!api.browser) connectMidi()
  requestAnimationFrame(tick)
  const ready = await locked(() => api.ready())
  if (ready === 'sampleTest') {
    try {
      const { runSample } = await import('../tests/live-sample.js')
      await runSample({
        api,
        web,
        workspace,
        act,
        ask,
        redraw,
        audio,
        media,
        proposal: () => proposal,
        chat: () => chat,
      })
      await api.report({ finished: true })
    } catch (e) {
      await api.report({ finished: true, error: String(e) + ' ' + e.stack })
    }
  } else if (ready === 'bench') {
    try {
      const { measure } = await import('../tests/editor-bench.js')
      const report = await measure({ s, select, snapshot, redraw, arrange, detail, act, api })
      await api.report({ finished: true, benchmark: report })
    } catch (e) {
      await api.report({ finished: true, error: e.stack })
    }
  } else if (ready === 'desktop-test') {
    const { checkDesktop } = await import('./desktop-check.js')
    await checkDesktop({ api, config, s, act, select, redraw, audio, render, wav, decode, events, workspace })
  } else if (ready === 'test') await smoke()
  else {
    try {
      if (ready) await locked(() => load(ready))
      else if (config.circuitPreview) circuitShelf()
    } finally {
      booted = true
      void drainLaunches()
    }
  }
}
boot().catch((e) => {
  fail(e)
  api.report({ finished: true, error: e.stack })
})
