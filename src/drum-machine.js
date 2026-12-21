import { clip, note, track, trackUnits } from './music.js'
import { audio, db, media, renderInstrument } from './sound.js'
import { commitPrint } from './instrument-print.js'
import { defaultRender, encodeExport } from './render-options.js'
import { readSample } from './plugins/circuit-sampler.js'

export const pads = [
  [36, 'Kick'],
  [38, 'Snare'],
  [39, 'Clap'],
  [42, 'Closed hat'],
  [46, 'Open hat'],
  [45, 'Low tom'],
  [50, 'High tom'],
  [49, 'Crash'],
]
const rows = new Map(pads.map(([pitch], i) => [pitch, i]))
const steps = 16
const length = steps * pads.length
const rate = 44100
const padOf = (i) => Math.floor(i / steps)
const velocityOf = (cell) => cell.reduce((peak, event) => Math.max(peak, event.velocity), 0)
const setOf = (count) => Array.from({ length: count }, (_, i) => i)
const rhythms = {
  'Four on the floor': [[0, 4, 8, 12], [4, 12], [], [0, 4, 8, 12], [2, 6, 10, 14]],
  Breakbeat: [[0, 6, 10], [4, 12], [], [0, 2, 4, 6, 8, 10, 12, 14], [], [15]],
  'Half-time': [[0, 7, 10, 14], [8], [8], [0, 2, 4, 5, 6, 9, 10, 12, 14], [15]],
}

// A cell owns all onsets in its sixteenth. Keep the original event objects
// (including off-grid starts, rolls, lengths and silent notes) until edited.
export function drumBar(source, page = 0) {
  const from = page * 4
  const span = source ? Math.min(4, source.duration - from) : 4
  if (!Number.isInteger(page) || page < 0 || span <= 0) throw Error('Choose a bar inside this clip.')
  const cells = Array.from({ length }, () => [])
  for (const event of source?.notes ?? []) {
    const offset = event.start - from
    const row = rows.get(event.pitch)
    if (row != null && offset >= 0 && offset < span) cells[row * steps + Math.floor(offset * 4)].push(event)
  }
  return { from, span, cells }
}

export function setHit(bar, index, strength) {
  if (!Number.isInteger(index) || index < 0 || index >= length) return
  const offset = (index % steps) / 4
  if (offset >= bar.span) return
  const existing = bar.cells[index]
  if (!(strength > 0)) bar.cells[index] = []
  else if (existing.length) bar.cells[index] = existing.map((n) => ({ ...n, velocity: strength }))
  else
    bar.cells[index] = [
      note(pads[padOf(index)][0], bar.from + offset, Math.min(0.2, bar.span - offset), strength),
    ]
}

export function mergeDrumBars(source, edits) {
  const result = source.notes.filter(
    (n) => !rows.has(n.pitch) || n.start >= source.duration || !edits.has(Math.floor(n.start / 4)),
  )
  for (const bar of edits.values()) {
    for (const cell of bar.cells) for (const n of cell) result.push(n)
  }
  return result.sort((a, b) => a.start - b.start)
}

export function repeatBar(bar, repeats) {
  if (![1, 2, 4, 8].includes(repeats)) throw Error('Choose 1, 2, 4 or 8 bars.')
  const notes = []
  for (let pass = 0; pass < repeats; pass++) {
    for (const cell of bar.cells)
      for (const n of cell) {
        const offset = n.start - bar.from
        notes.push({ ...n, start: 4 * pass + offset, duration: Math.min(n.duration, 4 - offset) })
      }
  }
  return notes.sort((a, b) => a.start - b.start)
}

// One dry Studio kit hit per pitch. The same small buffers feed a pad tap,
// the Web Audio clock and the final offline sample print on every platform.
export function kitHit(index, bpm) {
  const source = track('Pad', 'drums', 0, [clip('Hit', 0, 1, [note(pads[index][0], 0, 0.2, 1)])])
  return renderInstrument(source, bpm, rate, 0, Math.ceil(rate * 0.84))
}

function trigger(context, output, buffer, when, velocity, available, voices) {
  const seconds = Math.min(buffer.duration, available)
  if (seconds < 1 / rate) return
  const source = context.createBufferSource()
  const amp = context.createGain()
  source.buffer = buffer
  amp.gain.setValueAtTime(0, when)
  amp.gain.linearRampToValueAtTime(velocity, when + Math.min(0.001, seconds / 4))
  amp.gain.setValueAtTime(velocity, when + seconds - Math.min(0.005, seconds / 4))
  amp.gain.linearRampToValueAtTime(0, when + seconds)
  source.connect(amp)
  amp.connect(output)
  if (voices) {
    voices.add(source)
    source.onended = () => {
      source.disconnect()
      amp.disconnect()
      voices.delete(source)
    }
  }
  source.start(when)
  source.stop(when + seconds)
}

// Retrigger a pad cleanly even when the player drops a long loop on it.
// Different pads can overlap. The last hit rings out beyond the MIDI bar.
function strikes(notes, bpm, cycle = 0) {
  const next = new Map()
  if (cycle) for (const n of notes) if (n.velocity && !next.has(n.pitch)) next.set(n.pitch, n.start + cycle)
  const hits = []
  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i]
    if (!n.velocity) continue
    const gap = (next.get(n.pitch) ?? Infinity) - n.start
    if (gap > 0)
      hits.push({
        row: rows.get(n.pitch),
        time: (n.start * 60) / bpm,
        velocity: n.velocity,
        available: (gap * 60) / bpm,
      })
    next.set(n.pitch, n.start)
  }
  return hits.reverse()
}

export async function drumPrint(notes, bpm, sounds) {
  if (!notes.length || notes.length > 8192 || !Number.isFinite(bpm) || bpm < 20 || bpm > 999)
    throw Error('Choose a pattern with up to 8,192 hits and a project tempo between 20 and 999 BPM.')
  const hits = strikes(notes, bpm)
  const buffers = new Map()
  let duration = 0
  for (const h of hits) {
    if (!buffers.has(h.row)) buffers.set(h.row, await sounds(h.row))
    duration = Math.max(duration, h.time + Math.min(buffers.get(h.row).duration, h.available))
  }
  if (!duration || duration > 180) throw Error('Use an audible pattern under three minutes long.')
  const context = new OfflineAudioContext(2, Math.ceil(duration * rate), rate)
  for (const h of hits)
    trigger(context, context.destination, buffers.get(h.row), h.time, h.velocity, h.available)
  const buffer = await context.startRendering()
  let peak = 0
  for (let ch = 0; ch < 2; ch++) {
    const values = buffer.getChannelData(ch)
    for (let i = 0; i < values.length; i++) peak = Math.max(peak, Math.abs(values[i]))
  }
  if (!Number.isFinite(peak) || peak < 1 / 8388607)
    throw Error('The pad mix is silent. Check the samples and hit levels.')
  if (peak > 1)
    for (let ch = 0; ch < 2; ch++) {
      const values = buffer.getChannelData(ch)
      for (let i = 0; i < values.length; i++) values[i] *= 0.98 / peak
    }
  const bytes = await encodeExport(buffer, { ...defaultRender, bits: 24 })
  return { buffer, bytes }
}

const each = (count, fn) => setOf(count).map(fn).join('')
function face() {
  return `<section id="drumMachine" aria-label="Drum machine">
    <div class="dmToolbar">
      <select id="dmTarget" aria-label="Pattern destination"><option value="new">New pattern</option></select>
      <div class="dmGroup" id="dmPage">
        <button id="dmPrev" aria-label="Previous bar">‹</button><output id="dmBar"></output><button id="dmNext" aria-label="Next bar">›</button>
      </div>
      <button id="dmCopy" title="Copy the visible pad hits to a new one-bar pattern">Copy to new</button>
      <label id="dmRepeatLabel">Repeat<select id="dmRepeat">${each(4, (i) => `<option value="${2 ** i}">${2 ** i} bar${i ? 's' : ''}</option>`)}</select></label>
      <span class="push"></span><span id="dmTempo"></span><button id="dmLoop" aria-pressed="false">▶ Loop bar</button>
    </div>
    <div class="dmViewport">
      <div class="dmGrid" role="group" aria-label="Sixteen steps per bar" aria-describedby="dmGuide">
        <div class="dmLane dmCounter" aria-hidden="true"><span>Studio kit</span>${each(steps, (i) => `<span data-count="${i}">${i + 1}</span>`)}</div>
        ${each(
          pads.length,
          (i) => `<div class="dmLane" role="group" aria-label="${pads[i][1]}" data-row="${i}">
          <div class="dmPad">
            <button data-hit="${i}" aria-label="Play ${pads[i][1]}, MIDI note ${pads[i][0]}"><b>${pads[i][1]}</b><small>${pads[i][0]}</small></button>
            <button data-load="${i}" aria-label="Load sample on ${pads[i][1]}" title="Load a local sample or drop it here">+</button>
          </div>
          ${each(steps, (j) => `<button class="dmCell" data-cell="${steps * i + j}" tabindex="${i || j ? -1 : 0}"></button>`)}
        </div>`,
        )}
      </div>
    </div>
    <div class="dmToolbar">
      <label>Velocity<input id="dmLevel" type="range" min="1" max="127" step="1" value="100"><output id="dmValue">100</output></label>
      <select id="dmStyle" aria-label="Fill this bar with a rhythm"><option value="">Fill bar…</option>${Object.keys(
        rhythms,
      )
        .map((name) => `<option>${name}</option>`)
        .join('')}</select>
      <button id="dmClear">Clear bar</button>
      <span class="push"></span>
      <button id="dmUndo" disabled>Undo</button><button id="dmRedo" disabled>Redo</button>
    </div>
    <input type="file" id="dmFile" hidden accept="audio/*,.wav,.aif,.aiff,.caf">
    <div class="dmToolbar" id="dmLoaded" hidden><span id="dmName"></span><button id="dmReset">Restore pad</button></div>
    <p id="dmGuide">Click or drag across steps. Shift-click sets the chosen velocity. Use arrows to move and Space to toggle. Click a pad name to play it.</p>
    <div class="dmToolbar dmFooter"><span id="dmInfo"></span><button id="dmAccept" class="primary"></button></div>
    <div id="dmStatus" role="status"></div>
  </section>`
}

function monitor(machine, current, sampleFor, project, report) {
  const loop = machine.querySelector('#dmLoop')
  const counters = [...machine.querySelectorAll('[data-count]')]
  const kit = new Map()
  const voices = new Set()
  let run = 0,
    timer,
    update,
    cursor = -1
  const sound = (i) => {
    if (sampleFor(i)) return sampleFor(i).buffer
    if (!kit.has(i)) kit.set(i, kitHit(i, project.bpm))
    return kit.get(i)
  }
  function mark(i) {
    if (i === cursor) return
    counters[cursor]?.classList.remove('dmNow')
    counters[i]?.classList.add('dmNow')
    cursor = i
  }
  function stop() {
    run++
    clearInterval(timer)
    timer = null
    update = null
    for (const source of voices) source.stop()
    voices.clear()
    mark(-1)
    loop.setAttribute('aria-pressed', 'false')
    loop.textContent = '▶ Loop bar'
  }
  const gain = () => 0.45 * db(project.master)
  async function tap(i, strength) {
    const stamp = run
    const ctx = audio.ensure()
    const [buffer] = await Promise.all([sound(i), ctx.resume()])
    if (run === stamp && voices.size < 40)
      trigger(ctx, ctx.destination, buffer, ctx.currentTime + 0.006, gain() * strength, 3, voices)
  }
  loop.onclick = async () => {
    if (loop.getAttribute('aria-pressed') === 'true') return stop()
    stop()
    const stamp = run
    loop.setAttribute('aria-pressed', 'true')
    loop.textContent = '■ Stop loop'
    try {
      const ctx = audio.ensure()
      const [buffers] = await Promise.all([Promise.all(pads.map((_, i) => sound(i))), ctx.resume()])
      if (stamp !== run) return
      const period = 240 / project.bpm
      const start = ctx.currentTime + 0.03
      let from = start,
        hits
      update = () => {
        const notes = repeatBar(current(), 1)
        if (notes.length > 2048) {
          stop()
          report('Choose a bar with up to 2,048 hits to preview.')
          return
        }
        hits = strikes(notes, project.bpm, 4)
      }
      update()
      if (stamp !== run) return
      const tick = () => {
        if (!machine.isConnected || stamp !== run) return stop()
        const now = ctx.currentTime,
          until = now + 0.07
        // Rejoin the current beat after background tab throttling.
        from = Math.max(from, now)
        for (const h of hits) {
          const first = start + h.time
          const at = first + Math.max(0, Math.ceil((from - first) / period)) * period
          if (at < until && voices.size < 128)
            trigger(ctx, ctx.destination, buffers[h.row], at, gain() * h.velocity, h.available, voices)
        }
        from = until
        mark(Math.floor(((Math.max(0, now - start) % period) * steps) / period))
      }
      tick()
      timer = setInterval(tick, 24)
    } catch (e) {
      if (stamp === run) {
        stop()
        report(e.message)
      }
    }
  }
  return { tap, stop, sound, refresh: () => update?.() }
}

// Keep edits local until the user commits. The editor's undo history receives
// one transaction for the entire sequence, including a staged sample bounce.
export function openDrumMachine({
  modal,
  dialog,
  state,
  api,
  tab,
  at,
  edit,
  addTrack,
  select,
  locked,
  check,
}) {
  const project = state.p,
    lane = project.tracks[state.t],
    trackIndex = state.t,
    clipIndex = state.c
  const source = lane?.instrument === 'drums' && !lane.frozen ? lane.clips[clipIndex] : null
  const original = source && !source.audioId && !source.offline ? source : null
  modal('Drum machine', face())
  const machine = dialog.querySelector('#drumMachine')
  const get = (key) => machine.querySelector('#dm' + key)
  const buttons = [...machine.querySelectorAll('[data-cell]')]
  const samples = new Map(),
    target = get('Target')
  const initialPage =
    original && at >= original.start && at < original.start + original.duration
      ? Math.floor((at - original.start) / 4)
      : 0
  const makeBook = (clip, page) => ({ clip, page, cache: new Map(), undo: [], redo: [] })
  const existing = makeBook(original, initialPage)
  const fresh = makeBook(null, 0)
  let book = original ? existing : fresh
  let pad = 0,
    selectFile = 0,
    focused = 0,
    gesture,
    busy = false,
    closed = false
  const active = () => !closed && machine.isConnected && dialog.open
  const current = () => {
    if (!book.cache.has(book.page)) book.cache.set(book.page, drumBar(book.clip, book.page))
    return book.cache.get(book.page)
  }
  const report = (message) => {
    get('Status').textContent = message
  }
  const player = monitor(machine, current, (i) => (book.clip ? null : samples.get(i)), project, report)
  const cleanup = () => {
    closed = true
    player.stop()
    samples.clear()
    watcher.disconnect()
    dialog.removeEventListener('close', cleanup)
  }
  const watcher = new MutationObserver(() => {
    if (!active()) cleanup()
  })
  watcher.observe(dialog, { childList: true })
  dialog.addEventListener('close', cleanup)
  get('Tempo').textContent = project.bpm + ' BPM'
  if (original) {
    const option = document.createElement('option')
    option.value = 'edit'
    option.textContent = 'Edit · ' + original.name
    target.appendChild(option)
    target.value = 'edit'
  } else target.disabled = true

  const strength = () => Number(get('Level').value) / 127
  const total = () => current().cells.reduce((n, cell) => n + cell.length, 0)
  function seePad(i) {
    pad = i
    const sample = book.clip ? null : samples.get(i)
    get('Loaded').hidden = !!book.clip || !sample
    get('Name').textContent = sample ? pads[i][1] + ' · ' + sample.name : ''
  }
  function paintCell(i) {
    const bar = current(),
      cell = bar.cells[i]
    const btn = buttons[i],
      step = i % steps
    const level = Math.round(127 * velocityOf(cell))
    const label = pads[padOf(i)][1] + ', step ' + (step + 1)
    btn.disabled = step / 4 >= bar.span
    btn.setAttribute('aria-pressed', String(!!cell.length))
    btn.setAttribute(
      'aria-label',
      (btn.title =
        label +
        (cell.length ? ', velocity ' + level : '') +
        (cell.length > 1 ? ', ' + cell.length + ' hits' : '')),
    )
    btn.style.setProperty('--dm-strength', level / 127)
    btn.textContent = cell.length > 1 ? String(cell.length) : ''
    btn.tabIndex = focused === i ? 0 : -1
  }
  function footer() {
    const isEdit = !!book.clip
    const printed =
      !isEdit && current().cells.some((cell, i) => samples.has(padOf(i)) && cell.some((n) => n.velocity))
    get('Undo').disabled = !book.undo.length
    get('Redo').disabled = !book.redo.length
    get('Accept').textContent = isEdit ? 'Apply to clip' : printed ? 'Add MIDI + WAV' : 'Add MIDI track'
    get('Accept').disabled = isEdit ? !book.undo.length : !total()
    get('Info').textContent = isEdit
      ? 'Edits keep other pitches. Copy this bar to a new pattern to use samples.'
      : (printed
          ? 'Samples print to stereo audio. The MIDI copy starts muted. '
          : 'Use + on a pad to load a sample. ') +
        'New track at bar ' +
        (1 + at / 4).toFixed(2) +
        '.'
    player.refresh()
  }
  function draw() {
    const bar = current()
    const editing = !!book.clip
    get('Page').hidden = get('Copy').hidden = !editing
    get('RepeatLabel').hidden = editing
    get('Prev').disabled = !book.page
    get('Next').disabled = !editing || bar.from + 4 >= book.clip.duration
    get('Bar').textContent = editing
      ? 'Bar ' + (book.page + 1) + ' / ' + Math.ceil(book.clip.duration / 4)
      : ''
    if ((focused % steps) / 4 >= bar.span) focused = padOf(focused) * steps
    for (const btn of machine.querySelectorAll('[data-load]')) {
      const i = Number(btn.dataset.load)
      const sample = book.clip ? null : samples.get(i)
      btn.hidden = editing
      btn.textContent = sample ? '✓' : '+'
      btn.title = sample ? sample.name + ' · Replace sample' : 'Load a sample on ' + pads[i][1]
      btn.setAttribute(
        'aria-label',
        sample ? 'Replace sample on ' + pads[i][1] + ' · ' + sample.name : btn.title,
      )
      btn.closest('.dmPad').querySelector('small').textContent = sample ? 'WAV' : pads[i][0]
    }
    seePad(pad)
    buttons.forEach((_, i) => paintCell(i))
    footer()
  }
  function remember(before) {
    book.undo.push({ page: book.page, before, after: current().cells.slice() })
    if (book.undo.length > 128) book.undo.shift()
    book.redo.length = 0
    footer()
  }
  function restore(redo) {
    const change = (redo ? book.redo : book.undo).pop()
    if (!change) return
    ;(redo ? book.undo : book.redo).push(change)
    book.page = change.page
    current().cells = (redo ? change.after : change.before).slice()
    draw()
  }
  function rewrite(fill) {
    const before = current().cells
    current().cells = Array.from({ length }, () => [])
    fill?.()
    remember(before)
    draw()
  }
  function walk(page) {
    player.stop()
    book.page = page
    report('')
    draw()
  }
  target.onchange = () => {
    book = target.value === 'edit' ? existing : fresh
    walk(book.page)
  }
  get('Prev').onclick = () => walk(book.page - 1)
  get('Next').onclick = () => walk(book.page + 1)
  get('Copy').onclick = () => {
    const bar = drumBar({ duration: 4, notes: repeatBar(current(), 1) })
    book = fresh
    target.value = 'new'
    rewrite(() => {
      current().cells = bar.cells
    })
    walk(0)
    report('Copied the visible pad hits. The source clip stays unchanged.')
  }
  get('Undo').onclick = () => restore(false)
  get('Redo').onclick = () => restore(true)
  get('Clear').onclick = () => rewrite()
  get('Style').onchange = (e) => {
    const pattern = rhythms[e.target.value]
    if (!pattern) return
    rewrite(() =>
      pattern.forEach((list, i) =>
        list.forEach((j) => setHit(current(), steps * i + j, strength() * (j % 4 === 0 ? 1 : 0.77))),
      ),
    )
    e.target.value = ''
  }
  get('Level').oninput = (e) => {
    get('Value').textContent = e.target.value
  }

  function focus(i) {
    if (!buttons[i] || buttons[i].disabled) return
    buttons[focused].tabIndex = -1
    focused = i
    buttons[i].tabIndex = 0
    buttons[i].focus({ preventScroll: true })
    buttons[i].scrollIntoView({ block: 'nearest', inline: 'nearest' })
    seePad(padOf(i))
  }
  function paint(i) {
    if (!gesture || buttons[i].disabled || gesture.seen.has(i)) return
    gesture.seen.add(i)
    setHit(current(), i, gesture.velocity)
    paintCell(i)
    player.refresh()
  }
  function start(i, shift) {
    focus(i)
    const bar = current()
    gesture = {
      before: bar.cells.slice(),
      seen: new Set(),
      velocity: shift || !bar.cells[i].length ? strength() : 0,
    }
    paint(i)
  }
  function end() {
    if (!gesture) return
    const { before } = gesture
    gesture = null
    remember(before)
  }
  const grid = machine.querySelector('.dmGrid')
  grid.onpointerdown = (e) => {
    const btn = e.target.closest('[data-cell]')
    if (!btn || btn.disabled || e.button !== 0 || gesture) return
    e.preventDefault()
    grid.setPointerCapture(e.pointerId)
    start(Number(btn.dataset.cell), e.shiftKey)
    gesture.id = e.pointerId
  }
  grid.onpointermove = (e) => {
    if (!gesture || e.pointerId !== gesture.id) return
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-cell]')
    if (!el || !grid.contains(el)) return
    const index = Number(el.dataset.cell)
    const previous = gesture.last ?? focused
    if (padOf(previous) === padOf(index)) {
      for (let i = Math.min(index, previous); i <= Math.max(index, previous); i++) paint(i)
    } else paint(index)
    gesture.last = index
  }
  grid.onlostpointercapture =
    grid.onpointercancel =
    grid.onpointerup =
      (e) => {
        if (gesture?.id === e.pointerId) end()
      }
  grid.onkeydown = (e) => {
    if (!e.target.hasAttribute('data-cell')) return
    const i = Number(e.target.dataset.cell)
    const next = {
      ArrowLeft: i % steps ? i - 1 : i,
      ArrowRight: i % steps === steps - 1 ? i : i + 1,
      ArrowUp: i - steps,
      ArrowDown: i + steps,
      Home: i - (i % steps),
      End: i - (i % steps) + Math.ceil(current().span * 4) - 1,
    }
    if (Object.hasOwn(next, e.key)) {
      e.preventDefault()
      focus(next[e.key])
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      if (!e.repeat && !gesture) {
        start(i, e.shiftKey)
        end()
      }
    }
  }

  async function useFile(i, file) {
    if (busy || book.clip || !file) return
    player.stop()
    busy = machine.inert = true
    report('Reading sample…')
    try {
      const buffer = await readSample(file, audio.ensure())
      if (!active()) return
      const size = (b) => b.numberOfChannels * b.length * 4
      let bytes = size(buffer)
      for (const [row, item] of samples) if (row !== i) bytes += size(item.buffer)
      if (bytes > 48 * 1024 * 1024) throw Error('Use shorter samples. The decoded kit limit is 48 MB.')
      samples.set(i, { buffer, name: file.name })
      seePad(i)
      draw()
      report(
        'Sample ready. The project saves the rendered sound and MIDI. Pad assignments last until this panel closes.',
      )
    } catch (e) {
      report(e.message)
    } finally {
      busy = machine.inert = false
    }
  }
  grid.onclick = (e) => {
    const el = e.target.closest('button')
    if (!el) return
    if (el.hasAttribute('data-cell') && !e.detail && !gesture) {
      start(Number(el.dataset.cell), e.shiftKey)
      end()
    } else if (el.hasAttribute('data-hit')) {
      const i = Number(el.dataset.hit)
      seePad(i)
      player.tap(i, strength()).catch((e) => report(e.message))
    } else if (el.hasAttribute('data-load')) {
      selectFile = Number(el.dataset.load)
      get('File').click()
    }
  }
  grid.ondragover = (e) => {
    if (!e.target.closest('.dmPad') || book.clip) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'copy'
  }
  grid.ondrop = (e) => {
    e.preventDefault()
    e.stopPropagation()
    const row = e.target.closest('.dmPad')?.closest('[data-row]')
    if (!row || book.clip) return
    if (e.dataTransfer.files.length !== 1) return report('Drop one sample on a pad.')
    useFile(Number(row.dataset.row), e.dataTransfer.files[0])
  }
  get('File').onchange = (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    useFile(selectFile, file)
  }
  get('Reset').onclick = () => {
    player.stop()
    samples.delete(pad)
    draw()
    report('Restored ' + pads[pad][1] + ' from Studio kit.')
  }

  function reserve(count, delta) {
    if (
      (count && project.tracks.length + count > 256) ||
      project.tracks.reduce((sum, t) => sum + trackUnits(t), delta) > 1500000
    )
      throw Error('Make room for the new drum parts before continuing.')
  }
  async function savePattern() {
    if (!active()) return
    check()
    if (book.clip) {
      const notes = mergeDrumBars(original, book.cache)
      reserve(0, notes.length - original.notes.length)
      edit('Edit drum pattern', () => {
        lane.clips[clipIndex] = { ...original, notes }
        select(trackIndex, clipIndex)
      })
      return
    }
    const repeats = Number(get('Repeat').value)
    const notes = repeatBar(current(), repeats)
    if (!notes.length) throw Error('Add a step first.')
    const bounce = notes.some((n) => samples.has(rows.get(n.pitch)) && n.velocity > 0)
    reserve(bounce ? 2 : 1, notes.length + (bounce ? 2 : 1))
    const midi = track('Drum machine', 'drums', project.tracks.length, [
      clip('Drum pattern', at, repeats * 4, notes),
    ])
    if (!bounce) {
      edit('Add drum pattern', () => addTrack(midi))
      return
    }
    report('Rendering the sample kit…')
    const { buffer, bytes } = await drumPrint(notes, project.bpm, player.sound)
    if (!active()) return
    check()
    const item = {
      ...clip('Sample kit', at, (buffer.duration * project.bpm) / 60),
      offset: 0,
      fileName: 'Sample kit.wav',
    }
    const out = track('Sample kit', 'audio', project.tracks.length + 1, [item])
    midi.name = 'Drum machine · MIDI'
    midi.mute = true
    await commitPrint({
      api,
      tab,
      project,
      additions: [midi, out],
      bytes,
      buffer,
      media,
      check,
      active,
      apply: () =>
        edit('Add sampled drums', () => {
          project.tracks.push(midi)
          addTrack(out)
        }),
    })
  }
  get('Accept').onclick = async () => {
    if (busy || gesture) return
    player.stop()
    busy = machine.inert = true
    try {
      await locked(savePattern)
      if (active()) dialog.close()
    } catch (e) {
      report(e.message)
    } finally {
      busy = machine.inert = false
    }
  }
  draw()
}
