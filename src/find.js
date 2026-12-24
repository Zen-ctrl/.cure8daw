import { findIndex } from './find-index.js'
import { parts } from './notation.js'
import { fxRanges, instruments, scales } from './music.js'
import { $, icon, escape as esc } from './views.js'

const filters = {
  All: '',
  Projects: 'Project',
  Tracks: 'Track',
  Clips: 'Clip',
  Notes: 'Note',
  Tools: ['View', 'Effect', 'Instrument', 'Notation', 'Setting', 'Plug-in', 'Command'],
  Files: ['Download','File'],
  Chat: 'Message',
}
const glyph = {
  Project: 'Folder',
  Track: 'AudioLines',
  Clip: 'AudioWaveform',
  Note: 'Music2',
  Download: 'ArrowDownToLine',
  File: 'Folder',
  Instrument: 'Piano',
  Setting: 'Settings2',
  View: 'LayoutGrid',
  Effect: 'SlidersHorizontal',
  'Plug-in': 'Plug2',
  Command: 'ArrowRight',
  Message: 'Sparkles',
  Notation: 'BookOpen',
}
import { translate } from './locale.js'
const entries = [
  ['View', 'CURE8 manual', 'manual', 'help guide tutorials how to shortcuts F1'],
  ['Command', 'Select all clips on this track', 'select:track', 'group selection Ctrl Shift A'],
  ['Command', 'Select all clips in project', 'select:clips', 'multiple marquee Ctrl A'],
  ['Command', 'Select all notes in clip', 'select:notes', 'piano roll multiple Ctrl A'],
  ['View', 'Writing tools', 'writing', 'autocomplete ideas learn history preferences language'],
  ['View', 'Music suggestions', 'completion:settings', 'auto complete prediction follow style import training'],
  ['View', 'Genre starters', 'completion:genres', 'new template style bpm starter project preset'],
  ['Command', 'Suggest notes', 'completion:suggest', 'melody harmony drums autocomplete pattern'],
  ['Command', 'Ask model', 'completion:ai', 'ai suggest notes llm Qwen'],
  ['View', 'Guided lessons', 'lessons', 'tutorial guide practice freefall'],
  ['Setting', 'History settings', 'historySettings', 'changes undo redo memory allocation limit'],
  ['Setting', 'Language', 'writing', 'translate locale language idioma'],
  ['Setting', 'Reset studio settings', 'studioReset', 'restore defaults'],
  ['Setting', 'Render options', 'renderOptions', 'WAV MP3 AAC AIFF FLAC Opus Ogg Vorbis export rate bitrate bit depth dither normalize mono stereo tail'],
  ['Command', 'Audio converter', 'convertAudio', 'batch convert files folder WAV MP3 AAC AIFF FLAC Opus Ogg Vorbis transcode quality'],
  ['View', 'Extensions', 'extensions', 'extension browser community library tools GitHub install macros'],
  ['View', 'Critiquing Wizard','critique','listen analyze mix feedback suggestions genre style clipping beat rhythm'],
  ['View', 'Mascot settings','mascot','assistant companion style personality speech slang appearance picture listen playback'],
  ['Instrument', 'Drum machine', 'drumMachine', 'step sequencer drums pads beat 808 percussion kit'],
  ['Instrument', 'Sampler', 'sampler', 'voice sampler sing lyrics hum beatbox guide recording chop sample slice loop one shot trim reverse'],
  ['Effect', 'Dynamics', 'dynamics', 'compressor compression sidechain ducking limiter peak ceiling'],
  ['View', 'CURE8 Atelier', 'atelier', 'instrument bank synth drums offline original sounds render MIDI'],
  ['View', 'File library', 'library', 'search organize folders scan files vst plugins projects Logic Ableton FL Studio samples'],
  ['Command', 'Create an extension', 'extensions:create', 'new tool build AI local Qwen macro'],
  ['Command', 'Import an extension', 'extensions:installed', 'install .cure8ext file package'],
  ['View', 'Piano roll', 'tabClip', 'note editor MIDI velocity length quantize clip sample waveform trim'],
  [
    'View',
    'Live visuals',
    'tabVisuals',
    'animation visualizer visualiser audio reactive image video music generate orbit spectrum ribbons F10',
  ],
  [
    'View',
    'Live circle of fifths',
    'liveFifths',
    'animated harmony aura wheel notes chord indicator glowing',
  ],
  [
    'View',
    '3D world flight',
    'worldView',
    'terrain landscape Winamp animation seed flythrough video visuals',
  ],
  ['Command', 'Reverse audio clip', 'reverseClip', 'flip sample backwards Ctrl+R'],
  ['Command', 'Play backwards', 'backplay', 'reverse preview whole mix Shift+Space'],
  ['Command', 'Fit MIDI clip to scale', 'fitScale', 'quantize pitch notes harmony melody key'],
  ['Command', 'Toggle scale lock', 'snapscale', 'constrain key piano roll snap notes'],
  ['View', 'Mixer', 'tabMix', 'mix pan volume fader mute solo master'],
  ['View', 'Device rack', 'tabDevice', 'effects fx parameters'],
  ['View', 'Stacked piano roll', 'tabStacked', 'ghost notes compare layers'],
  ['View', 'Sheet music', 'tabScore', 'score notation staff page split Ctrl Shift M'],
  [
    'View',
    'Music theory aids',
    'aidOpen',
    'music theory properties note guide chromatic degree scale interval harmony',
  ],
  ['View', 'Next chord ideas', 'aidIdeas', 'progression music theory aids harmonize'],
  ['View', 'Next note outside scale', 'aidNext', 'chromatic out of key music theory'],
  ['View', 'Toggle theory tips', 'aidTips', 'help music properties hints'],
  ['View', 'Circle of fifths', 'tabTheory', 'theory harmony chord wheel relative keys'],
  [
    'View',
    'Chords & progressions',
    'tabTheory',
    'chord progression melody harmony pattern presets sequence analyze',
    '#progressionPreset',
  ],
  ['View', 'Key & scales', 'tabTheory', 'key root scale mode ' + Object.keys(scales).join(' '), '#scale'],
  ['View', 'Project browser', 'web', 'search web Chrome internet Google Freesound sample loops downloads'],
  ['View', 'Co-producer', 'assistant', 'AI prompt chat model coproducer assistant Qwen'],
  ['View', 'Session changes', 'changes', 'undo history edits'],
  ['View', 'Performance piano', 'performance', 'keyboard full screen F11'],
  [
    'View',
    'Stem separation',
    'separate',
    'stem lab vocals drums bass guitar piano isolate MIDI recover extract transcribe demucs',
  ],
  [
    'Setting',
    'Audio & MIDI devices',
    'settings',
    'preferences interface sound card sample rate output',
    '#output',
  ],
  [
    'Setting',
    'Theme studio',
    'themes',
    'customize colors appearance themes background wallpaper image gif palette colour wheel hex randomize import export layout Relay FM Marigold Index Foundry Signal Garden Press Check Ctrl Shift T',
  ],
  [
    'Setting',
    'Snap grid & overlaps',
    'snapHelp',
    'clip grid smart magnetic timing triplets free snap ctrl g',
  ],
  [
    'Command',
    'Edit clip fades',
    'fades',
    'crossfade audio MIDI waveform envelope volume fade in fade out linear equal power',
  ],
  ['Setting', 'Microphone input', 'settings', 'mic recording input record device', '#input'],
  ['Setting', 'MIDI keyboard', 'settings', 'controller input device', '#midiInput'],
  [
    'Setting',
    'AI connections',
    'connections',
    'agent harness Qwen gguf server model weights bridge MCP inference engine',
  ],
  ['Setting', 'Voice & decisions', 'voice', 'dictation dictate Laya Freefall transcription microphone'],
  [
    'Plug-in',
    'E-MU Proteus VX',
    'proteus',
    'proteusvx composer exb sound central preset library bank vst2 32 bit',
  ],
  ['Setting', 'Plug-ins', 'plugins', 'VST2 VST3 scan folder plugins'],
  ['View', 'CURE8 Circuit', 'circuit', 'Roland JUNO JUPITER JV SYSTEM VST TR-808 TR-909 TB-303 instrument rack'],
  ['Setting', 'Keyboard shortcuts', 'help', 'help controls hotkeys keys'],
  ['Setting', 'Project tempo', 'tempo', 'BPM speed'],
  ['Command', 'New project tab', 'new', 'blank Ctrl N'],
  ['Command', 'Open or import', 'open', 'cure8 project Ableton Live ALS FL Studio FLP MIDI MID LMMS Ctrl O'],
  [
    'Command',
    'Open Logic Pro or project folder',
    'folder',
    'logicx Apple audio files project directory package macOS folder',
  ],
  ['Command', 'Import audio', 'audio', 'sample load wav mp3 FLAC AIFF'],
  [
    'Command',
    'Record microphone',
    'mic',
    'new audio track recording voice mic vocals take live notes audio and midi sing pitch instrument detection',
  ],
  [
    'Command',
    'Review mic take',
    'takeReview',
    'original raw WAV cleanup clean vocal audio notes first pass MIDI tabs sheet music',
  ],
  ['Command', 'Audio to MIDI', 'transcribe', 'convert melody harmony drums notes transcription pitch'],
  ['Command', 'Trace · Pitch to MIDI', 'trace', 'voice mic pitch curve editor samples sing note AI review transcription'],
  ['Command', 'Setup and removal', 'updates', 'installation wizard download versions uninstall upgrade switch lite full extensions'],
  ['Command', 'Freeze MIDI track', 'freezeMidi', 'render instrument audio bounce unfreeze thaw'],
  ['Command', 'Save project as…', 'as', 'save copy cure8 Ctrl Shift S'],
  ['Command', 'Open recovery', 'recover', 'recover backup autosave'],
  ['Command', 'Export mix', 'wav', 'bounce stereo WAV render project'],
  ['Command', 'Export selected track', 'stem', 'stem bounce WAV render audio'],
  ['Command', 'Export MIDI', 'mid', 'export MIDI file all tracks notes'],
  ['Command', 'Split projects', 'pair', 'split screen side by side comparison tabs'],
  ['Command', 'Add MIDI clip', 'newclip', 'new clip pattern draw notes'],
  ['Command', 'Quantize clip', 'quantize', 'timing align grid snap notes'],
  ['Command', 'Metronome', 'metro', 'toggle click tempo'],
  ['Command', 'Loop arrangement', 'loop', 'toggle repeat playback'],
  ['Command', 'Undo', 'undo', 'undo edit Ctrl Z'],
  ['Command', 'Redo', 'redo', 'redo edit Ctrl Y'],
]
const catalog = entries.map(([kind, title, action, keywords, focus]) => ({
  kind,
  title,
  action,
  keywords: /\bctrl\b/i.test(keywords) ? keywords + ' cmd' + (action === 'redo' ? ' shift z' : '') : keywords,
  focus,
  detail: kind === 'Command' ? 'Studio command' : kind === 'Setting' ? 'Studio settings' : 'Workspace',
}))
for (const [key, title] of Object.entries(parts))
  if (key !== 'auto')
    catalog.push({
      kind: 'Notation',
      title,
      detail: 'Show selected track in Score',
      action: 'tabScore',
      part: key,
      keywords: 'sheet music tablature notation saxophone'.replace(
        ' saxophone',
        key.includes('Sax') ? ' saxophone' : '',
      ),
    })
for (const [key, title] of Object.entries(instruments))
  catalog.push({
    kind: 'Instrument',
    title,
    detail: 'Add a new track',
    action: 'instrument:' + key,
    keywords: 'add track ' + key,
  })
const groups = {
  attack: 'Envelope',
  release: 'Envelope',
  cutoff: 'Low-pass filter',
  resonance: 'Low-pass filter',
  delay: 'Tape delay',
  feedback: 'Tape delay',
  reverb: 'Space & color',
  drive: 'Space & color',
}
for (const key of Object.keys(fxRanges))
  catalog.push({
    kind: 'Effect',
    title: key[0].toUpperCase() + key.slice(1),
    detail: groups[key] + ' · Selected track',
    action: 'tabDevice',
    focus: '[data-fx="' + key + '"]',
    keywords: 'effect fx ' + groups[key],
  })

export function openFind({ workspace, plugins, chat, choose, fail, playing, extensions = [], files = [] }) {
  const dlg = $('#dialog')
  if (dlg.open) {
    $('#findQuery')?.select()
    return
  }
  $('#menu').hidden = true
  const active = workspace.active
  const extras = [
    ...(window.studio?.browser
      ? catalog.filter(
          (item) => !['web', 'folder', 'plugins', 'proteus', 'voice', 'connections', 'separate', 'as'].includes(item.action),
        )
      : catalog)
      .map((item) => ({ ...item, title: translate(item.title), keywords: (item.keywords || '') + ' ' + item.title })),
    ...extensions,
    ...files,
    ...plugins.map((p, i) => ({
      kind: 'Plug-in',
      title: p.name,
      detail: p.format + ' · Show in plug-in list',
      keywords: p.format + ' plugin vst',
      action: 'plugins',
      focus: '[data-do="inspect:' + i + '"]',
    })),
  ]
  for (const tab of workspace.tabs) {
    const messages = tab === active ? chat : tab.chat
    messages.forEach((m, i) => {
      if (m.text)
        extras.push({
          kind: 'Message',
          tabId: tab.id,
          message: i,
          title: String(m.text).slice(0, 150),
          detail: tab.state.p.name + ' · ' + (m.user ? 'You' : m.source || 'Co-producer'),
          keywords: String(m.text).slice(0, 1800),
        })
    })
  }
  const lookup = findIndex(
    workspace.tabs,
    active,
    extras.map((r) =>
      r.action === 'freezeMidi' && active.state.p.tracks[active.state.t]?.frozen
        ? { ...r, title: 'Unfreeze MIDI track' }
        : r,
    ),
  )
  dlg.innerHTML = `<section id="findBox" aria-label="Find in cure8daw">
  <div class="findTop">${icon('Search')}<input id="findQuery" type="text" autocomplete="off" spellcheck="false" autofocus role="combobox" aria-label="Search all open projects and tools" aria-autocomplete="list" aria-controls="findMatches" aria-expanded="true" maxlength="120" placeholder="Search projects, tracks, notes and tools…"><button id="findExit" aria-label="Close search">Esc</button></div>
  <div id="findKinds" aria-label="Filter results">${Object.keys(filters)
    .map((key) => '<button type="button" data-kind="' + key + '">' + key + '</button>')
    .join('')}</div>
  <div id="findMatches" role="listbox" aria-label="Search results"></div>
  <div class="findFoot"><span id="findSummary" role="status"></span><span class="push"></span><kbd>↑</kbd><kbd>↓</kbd> Move　<kbd>↵</kbd> Open</div>
 </section>`
  const input = $('#findQuery'),
    list = $('#findMatches'),
    box = $('#findBox')
  let selected = 0,
    group = 'All',
    items = [],
    frame
  function close() {
    cancelAnimationFrame(frame)
    dlg.close()
  }
  function highlight(i) {
    if (!items.length) return
    list.children[selected]?.setAttribute('aria-selected', 'false')
    selected = (i + items.length) % items.length
    const row = list.children[selected]
    row.setAttribute('aria-selected', 'true')
    input.setAttribute('aria-activedescendant', row.id)
    row.scrollIntoView({ block: 'nearest' })
  }
  function refresh() {
    frame = 0
    if (!box.isConnected) return
    for (const b of box.querySelectorAll('[data-kind]'))
      b.setAttribute('aria-pressed', b.dataset.kind === group)
    items = lookup(input.value, 81, filters[group])
    const more = items.length > 80
    if (more) items.length = 80
    const empty = !input.value.trim()
    $('#findSummary').textContent =
      empty && group === 'All'
        ? 'All open projects · Local search'
        : items.length + (more ? '+' : '') + (items.length === 1 ? ' match' : ' matches')
    input.removeAttribute('aria-activedescendant')
    list.innerHTML =
      items
        .map((r, i) => {
          const warning = playing && r.tabId && r.tabId !== active.id ? ' · Switch pauses playback' : ''
          return `<div class="findHit" role="option" id="findRow${i}" data-hit="${i}" aria-selected="false">
       <span class="findGlyph" data-type="${esc(r.kind)}">${icon(glyph[r.kind] || 'Search')}</span>
       <div class="findNames"><b class="cut">${esc(r.title)}</b><small class="cut">${esc(r.detail)}${warning}</small></div>
       <span class="findKind">${esc(r.kind)}</span>${icon('ArrowRight')}</div>`
        })
        .join('') ||
      '<div class="findEmpty">No matches in ' +
        group.toLowerCase() +
        '. Try a shorter name or another filter.</div>'
    list.scrollTop = 0
    selected = 0
    highlight(0)
  }
  function flush() {
    if (frame) {
      cancelAnimationFrame(frame)
      refresh()
    }
  }
  function pick(i) {
    const result = items[i]
    if (!result) return
    close()
    Promise.resolve()
      .then(() => choose(result))
      .catch(fail)
  }
  input.oninput = () => {
    if (!frame) frame = requestAnimationFrame(refresh)
  }
  box.onkeydown = (e) => {
    e.stopPropagation()
    if (e.isComposing) return
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
      return
    }
    if (e.target !== input) return
    const steps = { ArrowDown: 1, ArrowUp: -1, PageDown: 6, PageUp: -6 }
    if (Object.hasOwn(steps, e.key)) {
      e.preventDefault()
      flush()
      highlight(selected + steps[e.key])
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      flush()
      pick(selected)
    }
  }
  $('#findExit').onclick = close
  $('#findKinds').onclick = (e) => {
    if (!e.target.dataset.kind) return
    group = e.target.dataset.kind
    cancelAnimationFrame(frame)
    refresh()
    input.focus()
  }
  list.onclick = (e) => {
    const row = e.target.closest('[data-hit]')
    if (row) pick(+row.dataset.hit)
  }
  // A previous dialog can dispatch its queued close event after Find reopens.
  function cleanFind() {
    if (dlg.open && box.isConnected) return
    dlg.removeEventListener('close', cleanFind)
    cancelAnimationFrame(frame)
    if (box.isConnected) box.remove()
  }
  dlg.addEventListener('close', cleanFind)
  dlg.showModal()
  refresh()
  input.focus()
}
