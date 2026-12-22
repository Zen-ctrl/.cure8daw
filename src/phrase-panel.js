import { pitchName } from './music.js'
import { readGuide, listenGuide, analyzeGuide } from './phrase-input.js'
import { applyPhraseEdits, refinePhrase, makePhrase, sliceFor } from './phrase-model.js'
import { slicePoints, playSlice } from './phrase-sound.js'
import { phraseShare, reviewChanges, spokenDirection } from './phrase-draft.js'
import { preparePhrase, auditionPhrase, guideFromClip } from './phrase-project.js'
import { followPreview, options, panelMarkup, patternView, waveDisplay } from './phrase-view.js'
import { analyzeTake } from './take-analysis.js'

export function openPhrase({
  bank,
  dialog,
  project,
  active,
  api,
  level,
  signal,
  ctx,
  source,
  name,
  settings,
  service,
  deviceId,
  windows,
  bridge,
  connect,
  commit,
  recordingBeat,
  getBuffer,
}) {
  const { bpm } = project
  const maxCount = Math.min(16, source.length)
  let points = slicePoints(source, Math.min(maxCount, source.duration < 0.7 ? 1 : 4))
  const el = document.createElement('section')
  el.id = 'phrasePanel'
  el.innerHTML = panelMarkup
  bank.after(el)
  bank.hidden = true
  const title = dialog.querySelector('h2')
  const previous = title.textContent
  title.textContent = 'Voice sampler'
  const q = (id) => el.querySelector('#ph' + id)
  const alive = () => active() && el.isConnected
  const report = (message) => (q('Status').textContent = message)
  const draw = waveDisplay(q, source)
  const model = !api.browser && service.model()
  const history = []
  let phrase,
    guide,
    detected,
    clean = false,
    candidate,
    chosen = 0,
    job,
    capture,
    player,
    gesture
  let lastControls,
    fromAgent = false
  let anchor = null,
    takeBeat = null
  const stops = new Set()
  const config = () => ({
    bpm,
    root: +q('Root').value,
    mode: q('Mode').value,
    count: points.length - 1,
    grid: +q('Grid').value,
    key: { root: project.root, scale: project.scale },
  })
  const playback = () => ({ ...settings, root: +q('Root').value, mode: q('PlayMode').value })
  // Follow may already be set for a different kind of performance. Describe
  // the actual draft to the agent while that next take is still pending.
  function draftOptions() {
    const melody = phrase.events.some((n) => !n.unpitched)
    const drums = phrase.events.some((n) => n.unpitched)
    return { ...config(), mode: melody ? (drums ? 'mixed' : 'melody') : 'beatbox' }
  }
  const state = () => ({ phrase, points, options: draftOptions() })
  const shared = phraseShare({
    bridge,
    ready: () => alive() && !!phrase && !candidate && !job && gesture == null,
    snapshot: state,
    preview: suggest,
  })
  const disconnect = connect(shared)
  let stopFollowing, cached
  const bus = ctx.createGain()
  bus.gain.value = 0.32 * Math.min(1, level())
  bus.connect(ctx.destination)
  function silence() {
    stopFollowing?.()
    stopFollowing = null
    if (player) {
      player.onended = null
      player.stop()
      player.disconnect()
      player = null
    }
    for (const stop of stops) stop()
    stops.clear()
    q('Preview').textContent = '▶ Preview'
    q('Guide').textContent = 'Hear guide'
    q('Compare').textContent = 'Hear original'
  }
  function close() {
    signal.removeEventListener('abort', close)
    window.removeEventListener('pagehide', close)
    observer.disconnect()
    job?.abort()
    disconnect()
    silence()
    bus.disconnect()
    el.remove()
    bank.hidden = false
    if (bank.isConnected) title.textContent = previous
  }
  // The dialog is also reused by other tools without a native close event.
  const observer = new MutationObserver(() => {
    if (!alive()) close()
  })
  observer.observe(dialog, { childList: true, attributes: true, attributeFilter: ['open'] })
  signal.addEventListener('abort', close, { once: true })
  window.addEventListener('pagehide', close, { once: true })
  const editing = () => alive() && !job && !candidate
  function controls() {
    const review = !!candidate
    for (const control of el.querySelectorAll('input,select,button')) {
      const id = control.id.slice(2)
      control.disabled =
        !!job ||
        (review &&
          !['Compare', 'Accept', 'Reject', 'Preview', 'Guide', 'Share'].includes(id) &&
          !control.hasAttribute('data-trigger') &&
          !control.hasAttribute('data-pad'))
    }
    q('Finish').hidden = !capture
    q('Finish').disabled = !capture
    q('Meter').hidden = !capture
    q('Cancel').hidden = !job
    q('Cancel').disabled = !job
    q('Review').hidden = !review
    q('Guide').disabled = !!job || !guide
    q('KeepGuide').disabled = !editing() || !guide
    q('Undo').disabled = !editing() || !history.length
    q('Rebuild').disabled = !editing() || !guide
    q('Match').disabled = !editing() || !guide || !phrase || points.length < 3
    q('Preview').disabled = !!job || !phrase
    q('Commit').disabled = !editing() || !phrase
    for (const id of ['Arrange', 'Repeat', 'Ask', 'Talk', 'Delete']) q(id).disabled = !editing() || !phrase
    q('Delete').disabled ||= phrase?.events.length === 1
    q('Split').disabled ||= !phrase || phrase.events[chosen]?.duration < 0.01
    q('Arrange').textContent =
      phrase && (phrase.bass.length || phrase.drums.length) ? 'Remove backing' : 'Add bass + drums'
    q('Share').disabled = !!job || !phrase
    q('Text').disabled = review || !!job
    if (job && capture && windows && model && capture.music) {
      q('Talk').disabled = false
      q('Talk').textContent = 'Finish & dictate'
    } else q('Talk').textContent = 'Dictate'
  }
  function edge() {
    q('EdgeControl').hidden = points.length < 3
    if (points.length < 3) return
    const i = +q('Edge').value
    q('Slide').min = Math.round(points[i - 1] * source.sampleRate) + 1
    q('Slide').max = Math.round(points[i + 1] * source.sampleRate) - 1
    q('Slide').value = Math.round(points[i] * source.sampleRate)
    q('Time').textContent = points[i].toFixed(3) + ' s'
  }
  function refresh() {
    const shown = candidate || phrase
    chosen = Math.max(0, Math.min(chosen, (shown?.events.length || 1) - 1))
    const count = points.length - 1
    q('Count').value = count
    if (q('Slice').length !== count) {
      options(q('Slice'), count, (i) => i + 1)
      options(q('Edge'), count - 1, (i) => i, 1)
    }
    edge()
    draw(points, shown?.events[chosen]?.slice)
    patternView(q, shown, chosen, !!candidate)
    controls()
  }
  function currentControls() {
    return {
      root: +q('Root').value,
      mode: q('Mode').value,
      grid: q('Grid').value,
      smart: q('Smart').checked,
      play: q('PlayMode').value,
    }
  }
  function restoreControls(old) {
    q('Root').value = old.root
    q('Mode').value = old.mode
    q('Grid').value = old.grid
    q('Smart').checked = old.smart
    q('PlayMode').value = old.play
    lastControls = currentControls()
  }
  function stash() {
    history.push({ phrase, points, chosen, ...lastControls })
    if (history.length > 40) history.shift()
  }
  function replace(next, message, remember = true) {
    silence()
    if (remember && phrase) stash()
    shared.rotate()
    phrase = next
    candidate = null
    lastControls = currentControls()
    refresh()
    report(message)
  }
  function edit(change) {
    const next = applyPhraseEdits(phrase, config(), [change])
    if (change.op === 'set' && 'start' in change)
      chosen = next.events.findIndex((n) => n.start === change.start)
    replace(next, 'Pattern updated.')
  }
  function suggest(next, from, remote = false) {
    if (!alive()) return
    silence()
    shared.rotate()
    candidate = next
    fromAgent = remote
    q('Diff').textContent = from + ' · ' + reviewChanges(phrase, next)
    refresh()
    report('Preview the suggestion or compare it with your original. Nothing has been added.')
  }
  function attempt(fn) {
    try {
      fn()
    } catch (error) {
      restoreControls(lastControls)
      refresh()
      report(error.message)
    }
  }
  async function task(label, fn) {
    if (job || !alive()) return
    silence()
    report(label)
    job = new AbortController()
    const { signal } = job
    controls()
    try {
      await fn(signal)
    } catch (error) {
      if (alive()) report(signal.aborted ? 'Canceled.' : error.message)
    } finally {
      job = null
      capture = null
      if (alive()) refresh()
    }
  }
  function hit(n) {
    const stop = playSlice(ctx, bus, source, points, { ...n, start: 0 }, playback())
    stops.add(stop)
    if (stops.size > 8) {
      const first = stops.values().next().value
      first()
      stops.delete(first)
    }
  }
  async function audition(pattern, signal) {
    const setup = playback()
    if (
      cached &&
      cached.pattern === pattern &&
      cached.points === points &&
      cached.mode === setup.mode &&
      cached.root === setup.root
    )
      return cached.buffer
    cached = null
    const buffer = await auditionPhrase(source, points, setup, pattern, signal)
    if (buffer.duration <= 30) cached = { pattern, points, mode: setup.mode, root: setup.root, buffer }
    return buffer
  }
  function preview(kind) {
    if (player && player.kind === kind) return silence()
    task('Preparing playback…', async (signal) => {
      await ctx.resume()
      signal.throwIfAborted()
      const pattern = kind === 'Compare' ? phrase : candidate || phrase
      const buffer = kind === 'Guide' ? guide : await audition(pattern, signal)
      signal.throwIfAborted()
      player = ctx.createBufferSource()
      player.buffer = buffer
      player.kind = kind
      player.connect(bus)
      player.onended = () => {
        silence()
        report('Playback finished.')
      }
      player.start()
      if (kind === 'Preview') stopFollowing = followPreview(q, ctx, bpm, pattern.events)
      q(kind).textContent = '■ Stop'
      report(
        kind === 'Guide'
          ? 'Playing your original guide.'
          : kind === 'Compare'
            ? 'Playing the original pattern.'
            : 'Playing the sample pattern.',
      )
    })
  }

  function missingPart(result) {
    const mode = q('Mode').value
    return (mode === 'melody' && !result.melody.length) || (mode === 'beatbox' && !result.drums.length)
  }
  function trace(result, remember, next = makePhrase(result, config())) {
    replace(
      next,
      `Heard ${result.melody.length} notes and ${result.drums.length} hits. Select a cut to fine-tune it.`,
      remember,
    )
  }
  async function analyze(audio, signal, fresh, request, start = null) {
    const cleaning = q('Clean').checked
    const result = await analyzeGuide(audio, {
      bpm,
      signal,
      clean: cleaning,
      onProgress: (f) => {
        if (!signal.aborted) report('Tracing voice · ' + Math.round(100 * f) + '%')
      },
    })
    signal.throwIfAborted()
    // Validate the new draft before retiring the previous take. A take in
    // the other mode is still usable even if the singer picked Melody.
    const useBoth = fresh && missingPart(result)
    const next = makePhrase(result, useBoth ? { ...config(), mode: 'mixed' } : config())
    if (fresh) {
      if (useBoth) q('Mode').value = 'mixed'
      guide = audio
      anchor = start
      q('AlignControl').hidden = anchor == null
      q('Align').checked = true
      chosen = 0
      history.length = 0
      phrase = null
      shared.share(false)
      q('Share').checked = false
      q('KeepGuide').checked = false
    }
    q('GuideInfo').textContent =
      guide.duration.toFixed(2) + ' s · ' + (cleaning ? 'Clean analysis' : 'Raw analysis')
    clean = cleaning
    detected = result
    trace(result, !fresh, next)
    if (useBoth) report('Switched to Voice + hits to keep what was detected.')
    if (fresh && request) await askModel(request, signal)
  }
  function afterTake() {
    if (!model || !q('After').checked) return
    return q('Text').value.trim() || 'Tighten the timing of all the notes a little.'
  }
  async function askModel(direction, signal) {
    report('Waiting for a suggestion…')
    const result = await refinePhrase(phrase, draftOptions(), direction, service, signal)
    signal.throwIfAborted()
    suggest(result, model)
  }
  function load(file) {
    if (!file || !editing()) return
    const request = afterTake()
    task('Reading voice guide…', async (signal) =>
      analyze(await readGuide(file, ctx, signal), signal, true, request),
    )
  }
  async function listen(signal, music) {
    await ctx.resume()
    signal.throwIfAborted()
    const pitches = new Map()
    const mode = q('Mode').value
    const onNote = (n) => {
      if (signal.aborted || (mode === 'melody' && n.unpitched) || (mode === 'beatbox' && !n.unpitched)) return
      const slice = sliceFor(n, points.length - 1, pitches)
      hit({ ...n, slice })
      draw(points, slice, true)
    }
    const mic = await listenGuide(ctx, {
      bpm,
      signal,
      deviceId,
      onNote: music && q('Live').checked ? onNote : undefined,
      onTime: (time, level) => {
        q('Meter').value = level
        report(
          (music ? 'Recording your guide' : 'Listening for a direction') +
            ' · ' +
            time.toFixed(1) +
            ' / 30 s',
        )
      },
      onWarning: report,
    })
    if (music) takeBeat = recordingBeat()
    capture = { ...mic, music }
    controls()
    q('Finish').textContent = music ? 'Finish take' : 'Finish direction'
    try {
      return await mic.done
    } finally {
      capture = null
      silence()
      controls()
    }
  }
  async function dictate(signal) {
    q('After').checked = false
    report('Listening for your direction…')
    const audio = await listen(signal, false)
    report('Transcribing on this computer…')
    const text = await spokenDirection(api, audio, signal)
    signal.throwIfAborted()
    q('Text').value = text
    report('Check the wording, then choose Suggest edit.')
  }
  function record() {
    task('Requesting the microphone…', async (signal) => {
      const request = afterTake()
      const audio = await listen(signal, true)
      signal.throwIfAborted()
      const spoken = toDirection
      let warning
      if (spoken) {
        try {
          await dictate(signal)
        } catch (e) {
          if (signal.aborted) throw e
          warning = e.message
        }
      }
      await analyze(audio, signal, true, spoken ? null : request, takeBeat)
      if (spoken) report(warning || 'Check your spoken direction, then choose Suggest edit.')
    })
  }
  let toDirection = false

  const patterns = [],
    clips = []
  for (const t of project.tracks) {
    for (const c of t.clips) {
      if (c.voiceMap && c.notes.length && c.notes.length <= 1024 && patterns.length < 256) patterns.push(c)
      if (c.audioId && !c.offline && clips.length < 256 && getBuffer(c)) clips.push(c)
    }
  }
  function restore(c) {
    const { edges, root } = c.voiceMap
    const nextPoints = edges.map((x) => x * source.duration)
    if (
      nextPoints.some(
        (x, i) => i && Math.round(x * source.sampleRate) <= Math.round(nextPoints[i - 1] * source.sampleRate),
      )
    )
      throw Error('This sound is too short to fit those cuts.')
    const pitches = new Map()
    const events = c.notes.map((n) => ({
      ...n,
      slice: n.slice ?? sliceFor(n, edges.length - 1, pitches),
      reverse: !!n.reverse,
      unpitched: !!n.unpitched,
    }))
    const next = applyPhraseEdits(
      { events, drums: [], bass: [] },
      { ...config(), count: edges.length - 1, root },
      [{ op: 'backing', style: 'none' }],
    )
    if (phrase) stash()
    shared.share(false)
    q('Share').checked = false
    q('Root').value = root
    points = nextPoints
    chosen = 0
    replace(next, 'Using edited MIDI with this sound. Retrace returns to the vocal guide.', false)
  }
  function cut() {
    if (!editing()) return
    const count = +q('Count').value
    const nextPoints = slicePoints(source, count, q('Smart').checked)
    stash()
    const pitches = new Map()
    const remap = count !== points.length - 1
    points = nextPoints
    const next =
      phrase && remap
        ? { ...phrase, events: phrase.events.map((n) => ({ ...n, slice: sliceFor(n, count, pitches) })) }
        : phrase
    replace(next, remap ? 'Mapped notes and hits to the new slices.' : 'Updated slice boundaries.', false)
  }
  function move(edgeId, frame) {
    if (!editing()) return
    silence()
    shared.rotate()
    const rate = source.sampleRate
    const lo = Math.round(points[edgeId - 1] * rate) + 1
    const hi = Math.round(points[edgeId + 1] * rate) - 1
    points = points.with(edgeId, Math.max(lo, Math.min(hi, frame)) / rate)
    q('Edge').value = edgeId
    edge()
    draw(points, edgeId)
  }
  const wave = q('Wave')
  const position = (e) =>
    Math.round(((e.clientX - wave.getBoundingClientRect().left) / wave.clientWidth) * source.length)
  wave.onpointerdown = (e) => {
    if (!editing() || points.length < 3 || e.button !== 0 || gesture != null) return
    wave.setPointerCapture(e.pointerId)
    const frame = position(e)
    let id = 1
    for (let i = 2; i < points.length - 1; i++)
      if (Math.abs(frame - source.sampleRate * points[i]) < Math.abs(frame - source.sampleRate * points[id]))
        id = i
    stash()
    gesture = id
    move(id, frame)
  }
  wave.onpointermove = (e) => {
    if (gesture != null && wave.hasPointerCapture(e.pointerId)) move(gesture, position(e))
  }
  wave.onlostpointercapture = () => {
    gesture = null
    refresh()
  }
  q('Edge').onchange = edge
  q('Slide').onpointerdown = () => stash()
  q('Slide').onkeydown = () => stash()
  q('Slide').oninput = () => move(+q('Edge').value, +q('Slide').value)
  q('Count').onchange = q('Smart').onchange = () => attempt(cut)
  q('Back').onclick = () => {
    close()
    bank.querySelector('#openPhrase').focus()
  }
  q('Cancel').onclick = () => {
    toDirection = false
    job?.abort()
    report('Canceling…')
  }
  q('Finish').onclick = () => capture?.stop()
  q('Load').onclick = () => q('File').click()
  q('Clips').onchange = () => {
    const c = clips[q('Clips').selectedIndex - 1]
    q('Clips').selectedIndex = 0
    if (!c) return
    task('Reading project clip…', (signal) =>
      analyze(guideFromClip(ctx, getBuffer(c), c, bpm), signal, true, afterTake(), c.start),
    )
  }
  q('File').onchange = () => {
    load(q('File').files[0])
    q('File').value = ''
  }
  el.ondragover = el.ondrop = (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.type === 'drop') load(e.dataTransfer.files[0])
  }
  q('Record').onclick = () => {
    toDirection = false
    record()
  }
  q('Talk').onclick = () => {
    if (capture?.music) {
      toDirection = true
      capture.stop()
    } else task('Getting ready to dictate…', dictate)
  }
  q('Share').onchange = () => {
    shared.share(q('Share').checked)
    if (!q('Share').checked && candidate && fromAgent) q('Reject').click()
    report(
      q('Share').checked
        ? 'Your connected agent can read the pattern and suggest edits.'
        : 'Stopped sharing.',
    )
  }
  q('Ask').onclick = () => task('Waiting for a suggestion…', (signal) => askModel(q('Text').value, signal))
  q('After').onchange = () => {
    if (q('After').checked && !q('Text').value.trim())
      q('Text').value = 'Tighten the timing of all the notes a little.'
    report(
      q('After').checked
        ? 'Each new guide will send its notes and this direction for review.'
        : 'Suggestions run only when you ask.',
    )
  }
  q('Detect').onclick = () =>
    task('Checking the sample pitch…', async (signal) => {
      const { notes } = await analyzeTake(source, bpm, { signal })
      signal.throwIfAborted()
      const lengths = new Float64Array(128)
      let total = 0
      for (const n of notes) {
        lengths[n.pitch] += n.duration
        total += n.duration
      }
      const longest = Math.max(...lengths)
      if (longest < bpm / 600 || longest < total * 0.68)
        throw Error('No steady pitch. Set Root manually or trim to one sustained tone.')
      stash()
      const root = lengths.indexOf(longest)
      q('Root').value = root
      replace(phrase, 'Estimated ' + pitchName(root) + '. Audition it against the guide to check.', false)
    })
  q('Match').onclick = () =>
    task('Matching the sound of each attack…', async (signal) => {
      const { matchSlices } = await import('./phrase-match.js')
      const next = await matchSlices(phrase, guide, source, points, config(), signal)
      signal.throwIfAborted()
      replace(next, 'Matched cuts to the voice guide. Use Undo to compare with the previous mapping.')
    })
  q('Accept').onclick = () => replace(candidate, 'Suggestion applied to this draft. You can still undo.')
  q('Reject').onclick = () => replace(phrase, 'Suggestion discarded.', false)
  q('Restore').onchange = () => {
    const pattern = patterns[q('Restore').selectedIndex - 1]
    q('Restore').selectedIndex = 0
    if (pattern) attempt(() => restore(pattern))
  }
  q('Rebuild').onclick = () => {
    if (q('Clean').checked !== clean) task('Analyzing the guide…', (signal) => analyze(guide, signal, false))
    else attempt(() => trace(detected, true))
  }
  q('Clean').onchange = () => {
    if (guide) report('Choose Retrace to analyze the guide with this setting.')
  }
  q('Mode').onchange = q('Grid').onchange = () => {
    shared.rotate()
    if (detected && !missingPart(detected)) return attempt(() => trace(detected, true))
    lastControls = currentControls()
    if (phrase) report('The current pattern is unchanged. The next guide will use these settings.')
  }
  q('Root').onchange = q('PlayMode').onchange = () => {
    stash()
    replace(phrase, 'Playback updated.', false)
  }
  q('Undo').onclick = () => {
    const old = history.pop()
    points = old.points
    chosen = old.chosen
    restoreControls(old)
    replace(old.phrase, 'Undid the last change.', false)
  }
  q('Arrange').onclick = () =>
    attempt(() =>
      edit({ op: 'backing', style: phrase.bass.length || phrase.drums.length ? 'none' : 'pulse' }),
    )
  q('Repeat').onclick = () => attempt(() => edit({ op: 'repeat' }))
  q('Split').onclick = () =>
    attempt(() => {
      const n = phrase.events[chosen]
      const duration = n.duration / 2
      const start = n.start + duration
      const next = applyPhraseEdits(phrase, config(), [
        { op: 'set', lane: 'events', index: chosen, duration },
        { op: 'add', lane: 'events', ...n, start, duration },
      ])
      stash()
      chosen = next.events.findLastIndex((e) => e.start === start)
      replace(next, 'Split the trigger. Adjust the second half below.', false)
    })
  q('Delete').onclick = () => attempt(() => edit({ op: 'remove', lane: 'events', index: chosen }))
  q('Ribbon').onclick = (e) => {
    const btn = e.target.closest('[data-trigger]')
    if (!btn || job) return
    chosen = +btn.dataset.trigger
    silence()
    refresh()
    ctx.resume().catch((e) => report(e.message))
    attempt(() => hit((candidate || phrase).events[chosen]))
  }
  q('Pads').onclick = (e) => {
    const btn = e.target.closest('[data-pad]')
    if (!btn || job) return
    silence()
    ctx.resume().catch((e) => report(e.message))
    const slice = +btn.dataset.pad
    draw(points, slice)
    attempt(() =>
      hit({
        slice,
        pitch: +q('Root').value,
        duration: ((points[slice + 1] - points[slice]) * bpm) / 60,
        velocity: 0.9,
      }),
    )
  }
  for (const [id, field] of Object.entries({
    Slice: 'slice',
    Pitch: 'pitch',
    Start: 'start',
    Length: 'duration',
    Velocity: 'velocity',
    Fixed: 'unpitched',
    Reverse: 'reverse',
  })) {
    const node = q(id)
    node.onchange = () =>
      attempt(() => {
        const value =
          node.type === 'checkbox'
            ? node.checked
            : node.value === ''
              ? NaN
              : +node.value / (id === 'Velocity' ? 100 : 1)
        edit({ op: 'set', lane: 'events', index: chosen, [field]: value })
      })
  }
  for (const id of ['Guide', 'Compare', 'Preview']) q(id).onclick = () => preview(id)
  q('Commit').onclick = () =>
    task('Preparing the audio and MIDI…', (signal) =>
      preparePhrase({
        source,
        points,
        settings: playback(),
        phrase,
        name,
        project,
        signal,
        commit,
        active: () => alive() && !signal.aborted,
        guide: q('KeepGuide').checked ? guide : null,
        keepSource: q('KeepSound').checked,
        anchor: q('Align').checked ? anchor : null,
      }),
    )

  options(q('Count'), maxCount, (i) => i, 1)
  options(q('Root'), 128, pitchName)
  options(q('Pitch'), 128, pitchName)
  q('Root').value = settings.root
  q('PlayMode').value = settings.mode
  q('Name').textContent = name + ' · ' + source.duration.toFixed(2) + ' s · ' + bpm + ' BPM'
  q('Restore').hidden = !patterns.length
  q('Clips').hidden = !clips.length
  if (clips.length)
    options(q('Clips'), clips.length + 1, (i) => (i ? i + ' · ' + clips[i - 1].name : 'Project guide…'))
  if (patterns.length)
    options(q('Restore'), patterns.length + 1, (i) => (i ? patterns[i - 1].name : 'Load edited MIDI…'))
  q('Agent').hidden = !!api.browser
  q('Model').textContent = model || 'Musical directions'
  q('Directions').hidden = !model
  q('AfterControl').hidden = !model
  q('Talk').hidden = !windows || !model
  q('ShareControl').hidden = !bridge()
  q('Privacy').textContent = model
    ? 'Suggest edit sends your direction and note data to the selected model. Audio stays here.'
    : 'Connect a model or turn on the agent bridge in AI connections to get suggestions.'
  lastControls = currentControls()
  refresh()
  report('Set Root to the original pitch. For a single tone, try one slice and Loop.')
  dialog.scrollTop = 0
  q('Back').focus()
}
