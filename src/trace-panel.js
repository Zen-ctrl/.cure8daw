import { pitchName, keys } from './music.js'
import { renderInstrument, encodeMix } from './sound.js'
import { guideFromClip } from './phrase-project.js'
import { readGuide, listenGuide } from './phrase-input.js'
import { traceTake, cleanTake } from './take-analysis.js'
import { mountTraceEditor, splitTraceNote } from './trace-editor.js'
import {
  checkLine,
  fromTake,
  peaksOf,
  traceProject,
  joinNotes,
  snapScale,
  reviewRequest,
  proposedLine,
} from './trace.js'

export function openTrace({
  modal,
  dialog,
  ctx,
  api,
  esc,
  project,
  selection,
  deviceId,
  service,
  commit,
  level,
}) {
  const key = keys[project.root] + ' ' + project.scale
  const model = !api.browser && service.model()
  const button = (op, text, extra = '') =>
    `<button type="button" data-trace="${op}" ${extra}>${text}</button>`
  modal(
    'CURE8 Trace',
    `<section id="tracePanel">
    <div id="traceDrop">
      <div><strong id="traceSource">Drop a solo vocal or instrument here</strong>
      <small>One note at a time · 0.15–30 s · up to 24 MB</small></div>
      <input type="file" id="traceFile" accept="audio/*,.wav,.aiff,.aif,.caf,.flac,.mp3,.ogg,.opus,.m4a" hidden>
      ${button('open', 'Open audio')}${button('clip', 'Use selected clip', selection ? '' : 'disabled')}${button('record', 'Record mic', 'class="primary"')}
    </div>
    <div class="row traceControls">
      <label>Range <select id="tracePart"><option value="voice">Voice</option><option value="wide">Instrument</option></select></label>
      <label>Tracking <select id="traceResponse"><option value="balanced">Balanced</option><option value="fast">Fast notes</option><option value="steady">Steady</option></select></label>
      <label>Gate <select id="traceGate"><option value="-65">Quiet · −65 dB</option><option selected value="-55">Normal · −55 dB</option><option value="-40">Noisy · −40 dB</option></select></label>
      <label><input type="checkbox" id="traceClean"> Reduce noise</label>
      <span class="push"></span>${button('analyze', 'Retrace')}
    </div>
    <div id="traceWorkspace" hidden>
      <div class="row traceControls">
        ${button('source', '▶ Original')}${button('midi', '▶ MIDI')}${button('stop', 'Stop')}
        <output id="traceTime">0.00 s</output><span class="push"></span><b id="traceInfo"></b>
        ${button('undo', 'Undo')}${button('redo', 'Redo')}
      </div>
      <div id="traceGrid"></div>
      <div class="row traceControls">
        ${button('split', 'Split')}${button('join', 'Join next')}${button('remove', 'Delete')}
        ${button('scale', 'Snap to ' + esc(key))}${button('reset', 'First pass')}
        <span class="push"></span>${button('review', 'Review with AI')}
      </div>
      <details id="traceReview" hidden><summary>Review corrections</summary>
        <p id="tracePrivacy"></p>
        <div id="traceExternal">
          <label>Copy this request to your model<textarea readonly id="tracePrompt" rows="3"></textarea></label>
          <label>Paste its JSON reply<textarea id="traceAnswer" rows="2" maxlength="4096"></textarea></label>
        </div>
        <div class="row traceControls">
        ${model ? button('ask', 'Ask ' + esc(model)) : ''}${button('external', 'Use another model')}${button('parse', 'Preview reply')}
        ${button('accept', 'Apply changes', 'class="primary"')}${button('reject', 'Cancel review')}
        </div>
      </details>
    </div>
    <div class="row traceControls">
      <span id="traceStatus" role="status">Analysis stays on this device. Use headphones while recording.</span>
      ${button('cancel', 'Cancel', 'hidden')}${button('wav', 'Save source WAV')}${button('save', 'Save MIDI')}${button('add', 'Add to project', 'class="primary"')}
    </div>
  </section>`,
  )
  const panel = dialog.querySelector('#tracePanel')
  const get = (id) => panel.querySelector('#trace' + id)
  const control = (op) => panel.querySelector('[data-trace="' + op + '"]')
  const alive = () => dialog.open && panel.isConnected && !closed
  const say = (text) => {
    get('Status').textContent = text
  }
  const session = new AbortController()
  let closed = false,
    job,
    recording,
    player,
    tick,
    editor,
    raw,
    name,
    original,
    current,
    request,
    proposal,
    existing = false,
    selected = -1,
    cursor = 0
  const undo = [],
    redo = []
  function stop() {
    cancelAnimationFrame(tick)
    if (player) {
      player.onended = null
      player.stop()
      player.disconnect()
      player = null
    }
  }
  function close() {
    if (closed) return
    closed = true
    session.abort()
    job?.abort()
    stop()
    editor?.destroy()
    observer.disconnect()
    // A closed shared dialog can remain in the DOM until the next command.
    // Release handlers and their audio buffers immediately.
    panel.remove()
  }
  const observer = new MutationObserver(() => {
    if (!alive()) close()
  })
  observer.observe(dialog, { childList: true, attributes: true, attributeFilter: ['open'] })
  dialog.addEventListener(
    'close',
    () => {
      if (!dialog.open) close()
    },
    { signal: session.signal },
  )
  window.addEventListener('pagehide', close, { signal: session.signal })
  function seek(t) {
    cursor = Math.min(raw?.duration ?? 0, Math.max(0, t))
    get('Time').value = cursor.toFixed(2) + ' s'
    editor?.playhead(cursor)
  }
  function paint() {
    const line = proposal ?? current ?? [],
      note = line[selected],
      has = !!line.length
    const reviewing = !!request
    for (const el of panel.querySelectorAll('button,select,input,textarea'))
      if (!el.closest('.traceEditor')) el.disabled = !!job
    const disable = (list, when) => {
      if (when) for (const op of list.split(' ')) control(op).disabled = true
    }
    disable('clip', !selection)
    disable('analyze wav', !raw)
    disable('midi save add scale review', !has)
    disable('remove split', !note)
    disable('join', !note || !line[selected + 1])
    disable('undo', !undo.length)
    disable('redo', !redo.length)
    disable('save add scale reset review undo redo split join remove open clip record analyze', reviewing)
    control('record').textContent = recording ? 'Finish recording' : 'Record mic'
    if (recording) control('record').disabled = false
    control('cancel').hidden = !job || job.saving
    control('cancel').disabled = false
    get('Grid').inert = !!job || reviewing
    get('Workspace').hidden = !original
    get('Review').hidden = !request
    control('accept').hidden = !proposal
    control('external').hidden = !model || !get('External').hidden || !!proposal
    control('parse').hidden = get('External').hidden || !!proposal
    if (model) control('ask').hidden = !!proposal || !get('External').hidden
    get('Info').textContent =
      line.length +
      (line.length === 1 ? ' note' : ' notes') +
      (note ? ' · ' + pitchName(note.midi) + ' · ' + Math.round((note.end - note.start) * 1000) + ' ms' : '')
  }
  function update(line, index = selected) {
    stop()
    current = checkLine(line, raw.duration)
    selected = Math.min(index, current.length - 1)
    editor.update(line, selected)
    paint()
  }
  function change(line, index = selected) {
    if (job || request) return
    checkLine(line, raw.duration)
    if (line === current) return
    if (undo.length >= 80) undo.shift()
    undo.push(current)
    redo.length = 0
    update(line, index)
    say('MIDI changes only. The original audio stays intact.')
  }
  function history(from, to) {
    if (!from.length) return
    to.push(current)
    update(from.pop())
  }
  function asProject(addSource = false) {
    return traceProject({
      name,
      bpm: project.bpm,
      duration: raw.duration,
      notes: proposal ?? current,
      original: addSource,
      base: addSource ? project.tracks.length : 0,
    })
  }
  async function run(label, fn, saving = false) {
    if (job) return
    stop()
    const controller = (job = new AbortController())
    job.saving = saving
    say(label)
    paint()
    try {
      await fn(controller.signal)
    } catch (e) {
      if (alive())
        say(controller.signal.aborted ? 'Cancelled.' : e.message || 'Trace could not complete this step.')
    } finally {
      job = null
      recording = null
      if (alive()) paint()
    }
  }
  async function analyze(buffer, title, fromClip, signal) {
    const pitch = {
      voice: get('Part').value === 'voice',
      response: get('Response').value,
      gateDb: +get('Gate').value,
    }
    let input = buffer
    if (get('Clean').checked) {
      say('Reducing noise for analysis…')
      const { channels } = await cleanTake(buffer, { signal })
      input = {
        ...Object.fromEntries(['sampleRate', 'length', 'numberOfChannels'].map((k) => [k, buffer[k]])),
        copyFromChannel(out, ch, i) {
          out.set(channels[ch].subarray(i, i + out.length))
        },
      }
    }
    const result = await traceTake(input, {
      pitch,
      signal,
      onProgress: (p) => say('Tracing pitch · ' + Math.round(p * 100) + '%'),
    })
    signal.throwIfAborted()
    const next = fromTake(result, buffer.duration)
    editor?.destroy()
    original = next
    raw = buffer
    existing = fromClip
    name = title.trim().slice(0, 80) || 'Recording'
    current = next.notes
    undo.length = redo.length = 0
    selected = current.length ? 0 : -1
    get('Source').textContent = name + ' · ' + raw.duration.toFixed(2) + ' s'
    get('Workspace').hidden = false
    editor = mountTraceEditor(get('Grid'), {
      ...next,
      duration: raw.duration,
      peaks: peaksOf(raw),
      onChange: change,
      onSelect: (i) => {
        selected = i
        paint()
      },
      onSeek: (t) => {
        stop()
        seek(t)
      },
    })
    editor.update(current, selected)
    seek(0)
    say(
      current.length
        ? 'Drag notes or edges. Double-click to split. Ctrl/Cmd + wheel zooms.'
        : 'No steady pitch. Try Instrument, a quieter gate or another take. You can still save the audio.',
    )
  }
  async function preview(midi, signal) {
    await ctx.resume()
    const buffer = midi
      ? await renderInstrument(
          asProject().tracks[0],
          project.bpm,
          ctx.sampleRate,
          0,
          Math.max(10, Math.ceil(ctx.sampleRate * raw.duration)),
        )
      : raw
    signal.throwIfAborted()
    if (cursor >= raw.duration - 0.01) seek(0)
    const start = ctx.currentTime,
      offset = cursor
    const source = (player = ctx.createBufferSource())
    const gain = ctx.createGain()
    source.buffer = buffer
    gain.gain.value = (midi ? 0.32 : 0.7) * Math.min(1, level())
    source.connect(gain).connect(ctx.destination)
    source.onended = () => {
      if (source === player) {
        stop()
        seek(0)
      }
    }
    source.start(start, offset)
    function advance() {
      if (source !== player) return
      seek(offset + ctx.currentTime - start)
      tick = requestAnimationFrame(advance)
    }
    advance()
    say(midi ? 'Playing the current MIDI draft.' : 'Playing the original recording.')
  }
  function candidate(reply) {
    const next = proposedLine(current, request, reply)
    const count = next.filter((n, i) => n !== current[i]).length
    if (!count) return say('No changes proposed. Cancel review to keep editing.')
    proposal = next
    get('External').hidden = true
    editor.update(proposal, selected)
    seek(0)
    const summary = next.flatMap((n, i) =>
      n === current[i] ? [] : ['#' + (i + 1) + ' ' + pitchName(current[i].midi) + ' → ' + pitchName(n.midi)],
    )
    get('Privacy').textContent = 'Proposed changes · ' + summary.join(', ')
    say('Play MIDI to hear the preview, then apply or cancel.')
    paint()
  }
  function load(file) {
    if (!file || request || job) return
    return run('Opening recording…', async (signal) => {
      const buffer = await readGuide(file, ctx, signal)
      await analyze(buffer, file.name.replace(/\.[^.]*$/, ''), false, signal)
    })
  }
  function action(op) {
    if (op === 'cancel') {
      job?.abort()
      return
    }
    if (op === 'record' && recording) {
      recording.stop()
      return
    }
    if (job) return
    if (op === 'stop') {
      stop()
      seek(0)
      say('Stopped.')
      return
    }
    if (op === 'source' || op === 'midi')
      return run('Preparing playback…', (signal) => preview(op === 'midi', signal))
    stop()
    if (op === 'open') get('File').click()
    if (op === 'clip' && selection)
      return run('Reading selected audio…', (signal) =>
        analyze(
          guideFromClip(ctx, selection.buffer, selection.clip, project.bpm),
          selection.clip.name,
          true,
          signal,
        ),
      )
    if (op === 'analyze') return run('Tracing again…', (signal) => analyze(raw, name, existing, signal))
    if (op === 'record')
      return run('Allow microphone access to start.', async (signal) => {
        await ctx.resume()
        recording = await listenGuide(ctx, {
          bpm: project.bpm,
          deviceId,
          signal,
          onTime: (t, v) =>
            say('Recording · ' + t.toFixed(1) + ' / 30 s · Peak ' + Math.round(v * 100) + '%'),
        })
        paint()
        const buffer = await recording.done
        recording = null
        paint()
        await analyze(buffer, 'Mic take', false, signal)
      })
    if (op === 'remove') change(current.filter((_, i) => i !== selected))
    if (op === 'join') change(joinNotes(current, selected))
    if (op === 'split') {
      const n = current[selected]
      const next = splitTraceNote(
        current,
        selected,
        cursor > n.start && cursor < n.end ? cursor : (n.start + n.end) / 2,
      )
      if (next === current) return say('Choose a note at least 60 ms long.')
      change(next)
    }
    if (op === 'scale') change(snapScale(current, project))
    if (op === 'reset') change(original.notes, 0)
    if (op === 'undo') history(undo, redo)
    if (op === 'redo') history(redo, undo)
    if (op === 'review') {
      request = reviewRequest(current, original.trace, project, selected)
      get('Privacy').textContent =
        'Review notes ' +
        (request.first + 1) +
        '–' +
        (request.first + request.count) +
        '. Only key, pitches, deviations and note lengths are shared when you ask. Audio stays here.'
      get('Prompt').value = request.prompt
      get('Answer').value = ''
      get('External').hidden = !!model
      get('Review').open = true
      say('Suggestions are previews until you apply them.')
      paint()
      get('Review').scrollIntoView({ block: 'nearest' })
    }
    if (op === 'external') {
      get('External').hidden = false
      paint()
    }
    if (op === 'parse') candidate(get('Answer').value)
    if (op === 'ask')
      return run('Reviewing pitch estimates…', async (signal) => {
        const reply = await service.ask(
          { edit: false, tools: {}, context: { traceReview: true }, prompt: request.prompt },
          signal,
        )
        signal.throwIfAborted()
        candidate(reply)
      })
    if (op === 'reject' || op === 'accept') {
      const next = proposal
      request = proposal = null
      if (op === 'accept') change(next)
      else {
        update(current)
        say('Kept your notes.')
      }
    }
    if (op === 'add')
      return run(
        'Adding to the timeline…',
        async (signal) => {
          const draft = asProject(!existing)
          const bytes = existing ? null : await encodeMix(raw)
          signal.throwIfAborted()
          await commit({ tracks: draft.tracks, raw, bytes, existing, alive })
        },
        true,
      )
    if (op === 'wav' || op === 'save')
      return run(
        'Saving…',
        async (signal) => {
          const bytes = op === 'wav' ? await encodeMix(raw) : null
          signal.throwIfAborted()
          const saved = bytes ? await api.render(name, bytes) : await api.midi(asProject())
          say(saved ? (api.browser ? 'Download requested.' : 'Saved.') : 'Save cancelled.')
        },
        true,
      )
  }
  panel.onclick = (e) => {
    const op = e.target.closest('[data-trace]')?.dataset.trace
    if (!op) return
    try {
      action(op)
    } catch (error) {
      say(error.message)
    }
  }
  get('File').onchange = (e) => {
    load(e.target.files[0])
    e.target.value = ''
  }
  panel.ondragover = (e) => {
    e.preventDefault()
    e.stopPropagation()
  }
  panel.ondrop = (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.dataTransfer.files.length !== 1) return say('Drop one audio file at a time.')
    load(e.dataTransfer.files[0])
  }
  panel.onkeydown = (e) => {
    if (e.target.matches('textarea,input,select') || request || job) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      action(e.shiftKey ? 'redo' : 'undo')
    }
  }
  paint()
}
