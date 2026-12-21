import {
  readBrief,
  tastes,
  perspectives,
  lens,
  rhythm,
  measure,
  comments,
  memoryKey,
  recall,
  listenContext,
  rememberMeasurement,
  suggestPart,
} from './critique.js'
import { keys } from './music.js'
import { listenAlong } from './listen-along.js'
import { persona, localLine } from './mascot-voice.js'
import { selectStem } from './dynamics.js'
import { branchProject } from './revisions.js'

// Bound memory even on long sessions. A short pre-roll lets the dynamics settle.
export function excerpt(project, target, start, length) {
  const p = branchProject(project)
  if (target >= 0) selectStem(p, target)
  const beat = 60 / p.bpm,
    pre = Math.min(start, 4),
    lo = start - pre,
    hi = start + length
  for (const t of p.tracks) {
    t.clips = t.clips
      .filter((c) => c.start < hi && c.start + c.duration > lo)
      .map((c) => {
        const drop = Math.max(0, lo - c.start),
          duration = c.duration - drop
        const edited = { ...c, start: Math.max(0, c.start - lo), duration }
        if (drop > 0) {
          if (c.audioId && !c.reversed) edited.offset = (c.offset || 0) + drop * beat
          if (c.fadeIn) edited.fadeIn = Math.max(0, c.fadeIn - drop)
          edited.notes = c.notes
            .filter((n) => n.start + n.duration > drop)
            .map((n) => ({
              ...n,
              start: Math.max(0, n.start - drop),
              duration: n.duration - Math.max(0, drop - n.start),
            }))
        }
        return edited
      })
  }
  return { p, pre, seconds: (length + pre) * beat }
}
export function openCritique({
  project,
  selected,
  prompt,
  modal,
  dlg,
  esc,
  edit,
  render,
  service,
  active,
  version,
  beat,
  checkMedia,
  mascot,
  getAudio,
  occupied,
}) {
  const initial = readBrief(project.critique)
  let last,
    previous,
    valid = version(),
    running = false,
    playback
  const abort = new AbortController()
  const model = service?.model()
  const labels = {
    timing: 'How should the beat feel?',
    dynamics: 'How much contrast?',
    texture: 'How dense is the arrangement?',
  }
  modal(
    'Critiquing Wizard',
    `<section id="critique">
 <div class="row critiqueMonitor">
   <label class="remember"><input type="checkbox" id="critPlay" ${mascot.prefs().play ? 'checked' : ''}> Play the passage while reviewing</label>
   <button id="critStopPreview" hidden>Stop preview</button>
   <small id="critPlaying" aria-live="polite"></small>
 </div>
 <div class="critiqueColumns"><div>
 <h3>Your sound</h3>
 <label>Genre or your own description<input id="critGenre" list="genreOptions" maxlength="48" value="${esc(initial.genre)}"></label>
 <datalist id="genreOptions">${Object.keys(perspectives)
   .map((name) => `<option value="${esc(name)}"></option>`)
   .join('')}</datalist>
 <div class="row"><button id="critRecall">Load saved taste</button><button id="critForget">Forget genre</button></div>
 ${Object.entries(tastes)
   .map(
     ([k, v]) =>
       `<label>${labels[k]}<select id="crit-${k}">${v.map((t) => `<option ${initial[k] === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`,
   )
   .join('')}
 <label>What should stay as it is?<textarea id="critIntent" maxlength="400" placeholder="Keep the loose snare and the grit in the chorus.">${esc(initial.intent)}</textarea></label>
 <label class="remember"><input type="checkbox" id="critRemember"> Remember for this genre on this device</label>
 <button id="critSave">Save preferences to project</button>
 <p>Saved preferences travel with the project and are available to connected agents. Audio analysis stays in this session.</p>
 </div><div>
 <h3>Listen locally</h3>
 <label>Source<select id="critSource"><option value="-1">Current mix · respect mute and solo</option>${project.tracks.map((t, i) => `<option value="${i}">${i + 1} · ${esc(t.name)}${i === selected ? ' · selected' : ''}</option>`).join('')}</select></label>
 <div class="row"><select id="critRange" aria-label="Listening range"><option value="8">8 bars at playhead</option><option value="4">4 bars at playhead</option><option value="60">First minute</option></select>
 <button id="critListen" class="primary">Analyze</button></div>
 <div id="critMeter"></div>
 <div id="critResponse" aria-live="polite"></div>
 <p id="critLens"></p>
 <label>Ask for a track suggestion<textarea id="critPrompt" maxlength="500" placeholder="What could answer the lead without crowding it?">${esc(prompt)}</textarea></label>
 <button id="critAsk">${model ? 'Ask ' + esc(model) : 'Suggest a part'}</button>
 <p>${model ? 'Sends your question, last exchange, choices, enabled writing style and measurements to your connected model. No recording or mascot image is attached.' : 'Local suggestions work offline. The wizard never changes a track for you.'}</p>
 <div id="critAnswer" aria-live="polite"></div></div></div>
 <div id="critStatus" role="status"></div></section>`,
  )
  const root = dlg.querySelector('#critique'),
    q = (id) => root.querySelector('#crit' + id)
  const status = (msg) => (q('Status').textContent = msg)
  mascot.dismiss()
  const speak = (state, text = '') => {
    const prefs = mascot.prefs()
    if (prefs.enabled && root.isConnected) mascot.say(state, localLine(prefs, state, text), root)
  }
  const preview = listenAlong({
    getAudio,
    occupied,
    changed(on) {
      q('StopPreview').hidden = !on
      q('Playing').textContent = on ? 'Playing the analyzed passage' : ''
    },
  })
  const stopPreview = () => {
    preview.stop()
    playback = undefined
    q('Playing').textContent = ''
  }
  q('StopPreview').onclick = () => {
    q('Play').checked = false
    stopPreview()
  }
  q('Play').onchange = () => {
    if (!q('Play').checked) stopPreview()
  }
  const live = () => active() && dlg.open && root.isConnected && version() === valid && !abort.signal.aborted
  function closing() {
    if (dlg.open && root.isConnected) return
    abort.abort()
    stopPreview()
    dlg.removeEventListener('close', closing)
  }
  dlg.addEventListener('close', closing)
  const brief = () =>
    readBrief({
      genre: q('Genre').value,
      intent: q('Intent').value,
      ...Object.fromEntries(Object.keys(tastes).map((k) => [k, q('-' + k).value])),
    })
  function refresh() {
    const b = brief()
    previous = undefined
    q('Lens').textContent = 'One idea · ' + lens(b)
    q('Response').replaceChildren()
    if (last)
      for (const line of comments(b, last)) {
        const p = document.createElement('p')
        p.textContent = line
        q('Response').append(p)
      }
    q('Answer').textContent = ''
  }
  function busy(task) {
    return async () => {
      if (running || !live()) return status('Reopen the wizard after changing projects or editing the song.')
      running = true
      root.querySelector('.critiqueColumns').inert = true
      try {
        await task()
      } catch (e) {
        if (root.isConnected) {
          status(e.message)
          speak('error', e.message)
        }
      } finally {
        running = false
        root.querySelector('.critiqueColumns').inert = false
        if (live() && q('Answer').textContent) q('Status').scrollIntoView({ block: 'nearest' })
      }
    }
  }
  async function analyze(asking = false) {
    const exchange = asking && last ? previous : undefined
    const initialBeat = last?.fromBeat
    stopPreview()
    const target = +q('Source').value,
      mode = +q('Range').value
    const from = mode === 60 ? 0 : Math.max(0, Math.floor(beat() / 4) * 4)
    const beats = mode === 60 ? project.bpm : mode * 4
    const { p, pre, seconds } = excerpt(project, target, from, beats)
    checkMedia(p)
    speak('listening', 'Checking sample peaks and MIDI timing…')
    if (q('Play').checked) {
      try {
        playback = await preview.arm()
        if (!playback) q('Playing').textContent = 'Transport already playing'
      } catch {
        q('Playing').textContent = 'Preview unavailable'
      }
      if (!live()) return false
    }
    status('Rendering a private listening copy…')
    const mix = await render(p, 44100, seconds)
    if (!live()) return false
    const skip = Math.round(((pre * 60) / p.bpm) * mix.sampleRate)
    const segment = {
      numberOfChannels: mix.numberOfChannels,
      length: mix.length - skip,
      sampleRate: mix.sampleRate,
      getChannelData: (i) => mix.getChannelData(i).subarray(skip),
    }
    last = {
      source: target < 0 ? 'mix' : 'track ' + (target + 1),
      bpm: p.bpm,
      key: keys[p.root] + ' ' + p.scale,
      ...measure(segment, p.bpm, from),
      ...rhythm(p, pre, pre + beats),
    }
    rememberMeasurement(project, valid, last)
    if (playback && q('Play').checked) {
      try {
        playback(mix, skip, last.peakDbfs)
      } catch {
        q('Playing').textContent = 'Preview unavailable'
      }
      playback = undefined
    }
    const db = (x) => (x == null ? 'silence' : x + ' dBFS')
    const count = (n, name) => n + ' ' + name + (n === 1 ? '' : 's')
    q('Meter').textContent =
      `Bar ${1 + from / 4} · ${p.bpm} BPM\nPeak ${db(last.peakDbfs)} · RMS ${db(last.rmsDbfs)}\n${count(last.parts, 'active part')} · ${count(last.midiAttacks, 'MIDI start')}` +
      (last.drumHits
        ? '\n' + last.gridPercent + '% of ' + count(last.drumHits, 'MIDI drum hit') + ' on grid'
        : '')
    refresh()
    if (exchange && initialBeat === from) previous = exchange
    if (!asking) speak('idea', comments(brief(), last)[0])
    status('Offline sample peaks, not true peaks. At later bars, sustained sounds and tails are approximate.')
    return true
  }
  q('Listen').onclick = busy(analyze)
  q('Recall').onclick = busy(() => {
    const b = recall(localStorage, brief().genre)
    if (!b) return status('No preference saved for this genre yet.')
    for (const k of Object.keys(tastes)) q('-' + k).value = b[k]
    q('Intent').value = b.intent
    refresh()
    status('Loaded. You can adjust any answer before saving.')
  })
  q('Forget').onclick = busy(() => {
    localStorage.removeItem(memoryKey(brief().genre))
    status('Device preference removed. Existing project files stay as saved.')
  })
  q('Save').onclick = busy(() => {
    const b = brief()
    edit('Set critique preferences', () => (project.critique = b))
    valid = version()
    if (last) rememberMeasurement(project, valid, last)
    if (q('Remember').checked) localStorage.setItem(memoryKey(b.genre), JSON.stringify(b))
    status(
      'Preferences applied. Save the project to keep them.' +
        (q('Remember').checked ? ' You can load this taste in other projects.' : ''),
    )
  })
  q('Ask').onclick = busy(async () => {
    if ((!last || (q('Play').checked && !preview.playing() && !occupied())) && !(await analyze(true))) return
    const b = brief()
    const question =
      q('Prompt').value.trim() || 'What track or change would fit this section? Ask about anything uncertain.'
    if (!model) {
      const answer = suggestPart(b, last)
      q('Answer').textContent =
        answer + ' ' + (b.timing === 'Ask me' ? 'Should that part follow the grid or the original take?' : '')
      speak('idea', q('Answer').textContent)
      return status(
        'Local suggestion based on measured parts and your choices. Free-form questions need a connected model.',
      )
    }
    status('Waiting for your model…')
    speak('waiting')
    const prefs = mascot.prefs()
    const response = await service.ask(
      {
        prompt: question,
        edit: false,
        tools: {},
        context: {
          critiqueOnly: true,
          critique: { ...listenContext(b, last), previous },
          ...(prefs.enabled ? { mascot: persona(prefs) } : {}),
        },
      },
      abort.signal,
    )
    if (!live()) return
    q('Answer').textContent = String(response).slice(0, 5000)
    speak('idea', q('Answer').textContent)
    previous = { question, response: String(response).slice(0, 900) }
    q('Prompt').value = ''
    q('Prompt').placeholder = 'Reply to the suggestion or ask a follow-up…'
    status('Reply above to continue. Only choices you save go into the project.')
  })
  root.oninput = (e) => {
    if (e.target === q('Play') || e.target.closest('#mascot')) return
    if (e.target === q('Source') || e.target === q('Range')) {
      stopPreview()
      mascot.dismiss()
      last = null
      q('Meter').textContent = ''
    }
    if (e.target !== q('Prompt')) refresh()
    status('')
  }
  refresh()
}
