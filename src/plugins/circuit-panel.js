import { circuitRack, circuitState } from './circuit.js'
import { circuitArt } from './circuit-art.js'
import { escape as esc, icon, btn } from '../views.js'

const cover = (m) => `<div class="ctPlate" style="--circuit-accent:${m.accent}">${circuitArt(m.id)}</div>`
const heading = (m) =>
  `<div class="ctHeadline"><span>${m.number} / ${esc(m.family)}</span><strong>${esc(m.title)}</strong><b>${esc(m.source)}</b></div>`
const cmd = (id, text, cls = '') => `<button data-circuit="${id}" class="${cls}">${text}</button>`
function error(root, reason) {
  const status = root.querySelector('.ctStatus')
  if (status) status.textContent = String(reason.message || reason)
}

export function openCircuitShelf({ modal, items, scan, load, selected, windows, folders = [], native = true, sampler }) {
  const rack = circuitRack(items)
  let current = rack.find((r) => r.model.id === selected) || rack.find((r) => r.choices.length) || rack[0]
  modal(
    'CURE8 Circuit',
    `<section id="circuitShelf" class="ctRoot">
    <div class="ctBar">
     <input type="search" placeholder="Search by panel or instrument…" aria-label="Search instruments" maxlength="90" autocomplete="off">
     ${native ? cmd('defaults', icon('RefreshCw') + ' Scan defaults') + cmd('folder', icon('FolderOpen') + (windows ? ' Add folders or drive' : ' Add folders')) : ''}
    </div>
    ${native ? `<details class="ctLocations"><summary>${folders.length} saved folders · How to connect</summary>
      <p>Choose up to 16 plug-in folders to remember on this device. ${windows ? 'Selecting a drive checks known instrument folders only.' : 'Choose folders containing compatible VST3 bundles.'} Scanning never starts a plug-in.</p>
      ${folders.map(path => '<small class="ctFile">' + esc(path) + '</small>').join('')}
      ${folders.length ? cmd('forget', 'Forget folders') : ''}</details>` : ''}
    <div class="ctShelf">
      <div class="ctRail" aria-label="Instrument profiles"></div>
      <div class="ctDetails"></div>
    </div>
    <div class="ctStatus" role="status"></div>
  </section>`,
  )
  const root = document.querySelector('#circuitShelf'),
    rail = root.querySelector('.ctRail'),
    details = root.querySelector('.ctDetails'),
    input = root.querySelector('input')
  const available = rack.filter((r) => r.choices.length).length
  const sorted = rack.slice().sort((a, b) => Number(!a.choices.length) - Number(!b.choices.length))
  function select(entry) {
    current = entry
    const { model: m, choices } = entry
    root.style.setProperty('--circuit-accent', m.accent)
    for (const b of rail.querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(b.dataset.circuitModel === m.id))
    details.innerHTML = `${cover(m)}<div class="ctChoice">${heading(m)}
      <div class="ctSource">
      ${
        choices.length
          ? `<label for="ctSourceSelect">Installed plug-in</label>
        <select id="ctSourceSelect">${choices.map(({ item }, i) => `<option value="${i}">${esc(item.format + ' · ' + (item.architecture || 'native') + ' · ' + item.name)}</option>`).join('')}</select>
        <small class="ctFile"></small>
        <button class="primary" data-circuit-open>Review & open ${icon('ArrowRight')}</button>`
          : native ? `<p>Connect your installed ${esc(m.source)} to use its sounds and programs. Choose its folder or drop the plug-in here to review it.</p>
        ${cmd('folder', 'Locate plug-in folder', 'primary')}`
          : '<p>Choose a recording of a single note or drum hit and play it with MIDI. The recording supplies the sound.</p>'
      }
      ${sampler ? cmd('sample', 'Play a recording', native ? '' : 'primary') : ''}
      </div>
      </div>
      <small class="ctAbout">${native ? available + ' of ' + rack.length + ' profiles found by filename. Only open plug-ins you trust. Sounds require the original installation or your own recordings.' : 'Sampler mode · Use your own audio. For native plug-ins open this project in CURE8 on Windows or macOS.'}</small>`
    const selector = details.querySelector('select')
    if (selector) {
      selector.onchange = () => {
        details.querySelector('.ctFile').textContent = choices[selector.selectedIndex].item.path
      }
      selector.onchange()
    }
  }
  function filter() {
    const query = input.value.replace(/[^a-z0-9]/gi, '').toLowerCase()
    const visible = sorted.filter(({ model: m }) =>
      [m.title, m.id, 'Roland ' + m.source, m.family].some((k) =>
        k
          .replace(/[^a-z0-9]/gi, '')
          .toLowerCase()
          .includes(query),
      ),
    )
    rail.innerHTML =
      visible
        .map(
          ({
            model: m,
            choices,
          }) => `<button data-circuit-model="${m.id}" title="${esc(m.source)}" aria-pressed="${m === current.model}">
     ${cover(m)}<span><b>${esc(m.title)}</b><small>${esc(m.source)}</small></span>
     <small class="ctFlag">${choices.length ? 'Found' : native ? '—' : 'Audio'}</small></button>`,
        )
        .join('') || '<p>No matching instruments.</p>'
    if (!visible.length)
      details.innerHTML = '<p>Try a source model like JUNO-106 or search for a sound family.</p>'
    else select(visible.includes(current) ? current : visible[0])
  }
  let busy = false
  root.onclick = async (e) => {
    const b = e.target.closest('button')
    if (!b || busy) return
    if (b.dataset.circuitModel) return select(rack.find((entry) => entry.model.id === b.dataset.circuitModel))
    if (b.dataset.circuit === 'sample') return sampler(current.model)
    const opening = b.hasAttribute('data-circuit-open')
    const choice = opening ? current.choices[details.querySelector('select').selectedIndex] : null
    const dlg = root.closest('dialog')
    const prevent = (e) => e.preventDefault()
    dlg.addEventListener('cancel', prevent)
    const close = dlg.querySelector('[data-do="dismiss"]')
    busy = true
    close.disabled = true
    root.inert = true
    const status = root.querySelector('.ctStatus')
    status.textContent = opening ? 'Waiting for plug-in review…' : 'Checking plug-in files…'
    try {
      if (opening) await load(choice.index)
      else await scan({folder:'circuit', forget:'circuitForget', defaults:'circuitRefresh'}[b.dataset.circuit], current.model.id)
      status.textContent = ''
    } catch (err) {
      error(root, opening ? new Error(err.message + ' Check the installation and activation in the vendor app, try another available format, or use a recording.') : err)
    } finally {
      close.disabled = false
      root.inert = false
      busy = false
      dlg.removeEventListener('cancel', prevent)
    }
  }
  input.oninput = filter
  filter()
  rail.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' })
  input.focus()
}

export function openCircuit({
  modal,
  item,
  info,
  model: m,
  targets,
  targetIndex,
  publish,
  editor,
  audition,
}) {
  const state = circuitState(info, publish)
  const names = info.presets
    .map((p, i) => `<option value="${i}">${esc(p || 'Program ' + (i + 1))}</option>`)
    .join('')
  const groups = [...new Set(state.controls.map((p) => p.group))]
  const size = 8
  let page = 0,
    changedOnly = false,
    generic = false
  modal(
    'CURE8 Circuit',
    `<section class="ctRoot" id="circuit" style="--circuit-accent:${m.accent}">
   <div class="ctFace">${cover(m)}${heading(m)}
    <div class="ctCurrent">
      <b class="cut" title="${esc(item.path)}">${esc(info.name)} · ${esc(item.format)}</b>
      <label for="ctTrack">MIDI source</label>
      <select id="ctTrack" ${targets.length ? '' : 'disabled'}>
        <option value="" disabled>${targets.length ? 'Select a MIDI track…' : 'Add notes to a MIDI track first'}</option>
        ${targets.map(({ index, name }) => `<option value="${index}">${index + 1} · ${esc(name)}</option>`).join('')}
      </select>
      <label class="ctProgramLabel" for="ctProgram">Program</label>
      <select id="ctProgram" ${names ? '' : 'disabled'}><option value="-1">Plug-in default</option>${names}</select>
    </div>
   </div>
   <div class="ctBar">
      <input type="search" id="ctFilter" aria-label="Filter controls" placeholder="Find a control…" spellcheck="false" maxlength="100">
      <select id="ctGroup" aria-label="Control section"><option value="">All sections</option>${groups.map((k) => '<option>' + k + '</option>').join('')}</select>
      ${cmd('changed', 'Edited (0)') + cmd('reset', 'Reset edits') + cmd('view', 'List view')}
   </div>
   <div id="ctControls"></div>
   <div class="ctFoot"><small class="ctNote"></small><span class="push"></span>${cmd('prev', 'Previous')}<small id="ctPage"></small>${cmd('next', 'Next')}</div>
   <div class="ctTransport">${btn('circuit:' + m.id, 'LayoutGrid', '', 'Circuit rack')}${btn('plugins', 'Plug2', '', 'Plug-ins')}<span class="push"></span>
    ${cmd('audition', 'Audition')}
    ${editor ? btn('freeze:editor', 'Piano', 'Choose a program in the original editor before rendering', 'Native editor & render') : ''}
    ${btn('freeze', 'AudioLines', '', 'Render to track', 'primary')}
   </div>
   <div class="ctStatus" role="status"></div>
  </section>`,
  )
  const root = document.querySelector('#circuit'),
    grid = root.querySelector('#ctControls')
  const query = root.querySelector('#ctFilter'),
    section = root.querySelector('#ctGroup'),
    program = root.querySelector('#ctProgram')
  const control = (key) => root.querySelector('[data-circuit="' + key + '"]')
  const track = root.querySelector('#ctTrack')
  track.value = targets.some((t) => t.index === targetIndex) ? String(targetIndex) : ''
  const listen = control('audition')
  const dialog = root.closest('dialog')
  let preview,
    preparing = false
  function transport() {
    listen.textContent = preparing ? 'Preparing…' : preview ? 'Stop' : 'Audition'
    listen.title =
      track.value === '' ? 'Hear a short test pattern' : 'Hear up to four beats from the first note'
    listen.disabled = preparing
    for (const button of root.querySelectorAll('[data-do^="freeze"]'))
      button.disabled = preparing || track.value === ''
  }
  function stop() {
    preview?.abort()
    preview = undefined
    transport()
  }
  async function play() {
    if (preparing) return
    if (preview) return stop()
    root.querySelector('.ctStatus').textContent = ''
    const job = (preview = new AbortController())
    dialog.addEventListener('close', stop, { once: true, signal: job.signal })
    preparing = true
    transport()
    try {
      const { ctx, buffer, level } = await audition(track.value === '' ? null : Number(track.value))
      if (job.signal.aborted || !root.isConnected || !dialog.open) return stop()
      const source = ctx.createBufferSource(),
        gain = ctx.createGain()
      source.buffer = buffer
      const start = ctx.currentTime + 0.01
      gain.gain.setValueAtTime(level, start)
      gain.gain.setValueAtTime(level, start + Math.max(0, buffer.duration - 0.04))
      gain.gain.linearRampToValueAtTime(0, start + buffer.duration)
      source.connect(gain).connect(ctx.destination)
      job.signal.addEventListener(
        'abort',
        () => {
          source.onended = null
          source.stop()
          source.disconnect()
          gain.disconnect()
        },
        { once: true },
      )
      source.onended = stop
      source.start(start)
    } catch (err) {
      if (!job.signal.aborted) error(root, err)
      stop()
    } finally {
      preparing = false
      transport()
    }
  }
  track.onchange = stop
  transport()
  const lookup = new Map(state.controls.map((c) => [c.id, c]))
  function update(card, c) {
    const value = state.value(c),
      unset = value == null
    const slider = card.querySelector('input')
    slider.value = unset ? 0.5 : value
    slider.setAttribute(
      'aria-valuetext',
      unset ? 'Program value' : Math.round(value * 1000) / 10 + ' percent',
    )
    card.classList.toggle('ctEdited', state.edited(c.id))
    card.classList.toggle('ctUnset', unset)
    card.style.setProperty('--ct-turn', (value ?? 0.5) * 276 + 'deg')
    card.querySelector('output').textContent = unset ? 'Program' : value.toFixed(3)
    card.querySelector('[data-reset]').disabled = !state.edited(c.id)
  }
  function meter() {
    control('changed').textContent = 'Edited (' + state.count + ')'
    control('changed').setAttribute('aria-pressed', String(changedOnly))
    control('reset').disabled = !state.count
  }
  function draw() {
    const q = query.value.toLowerCase().trim()
    const filtered = state.controls.filter(
      (c) =>
        (!changedOnly || state.edited(c.id)) &&
        (!section.value || c.group === section.value) &&
        c.search.includes(q),
    )
    const pages = Math.max(1, Math.ceil(filtered.length / size))
    page = Math.max(0, Math.min(page, pages - 1))
    const rows = filtered.slice(page * size, (page + 1) * size)
    grid.classList.toggle('ctList', generic)
    grid.innerHTML =
      rows
        .map(
          (c) => `<div class="ctCard">
      <div class="ctCaption"><span class="cut" title="${esc(c.name)} · ID ${c.id}">${esc(c.name)}</span>
        <button data-reset="${c.id}" title="Remove this override" aria-label="Reset ${esc(c.name)}">${icon('RotateCcw') || '↺'}</button></div>
      <div class="ctDial" aria-hidden="true"><i></i></div>
      <input type="range" min="0" max="1" step="0.001" ${generic ? 'data-param' : 'data-circuit-param'}="${c.id}" aria-label="${esc(c.name)}">
      <output></output>
    </div>`,
        )
        .join('') ||
      `<div class="ctEmpty">${state.controls.length ? 'No controls match this filter.' : 'This instrument exposes no adjustable controls. Use a program or the available native editor.'}</div>`
    rows.forEach((c, i) => update(grid.children[i], c))
    control('prev').disabled = page === 0
    control('next').disabled = page + 1 >= pages
    control('view').textContent = generic ? 'Dial view' : 'List view'
    program.id = generic ? 'program' : 'ctProgram'
    root.querySelector('.ctProgramLabel').htmlFor = program.id
    root.querySelector('#ctPage').textContent = page + 1 + ' / ' + pages
    root.querySelector('.ctNote').textContent =
      state.program === -1
        ? filtered.length + ' controls · Drag a dial or use the arrow keys. Values run from 0 to 1.'
        : 'Program values stay with the plug-in until you edit a control.'
    meter()
  }
  program.onchange = (e) => {
    e.stopPropagation()
    stop()
    state.choose(+program.value)
    changedOnly = false
    draw()
  }
  query.oninput = section.onchange = () => {
    page = 0
    draw()
  }
  grid.oninput = (e) => {
    const slider = e.target
    if (!slider.matches('input')) return
    e.stopPropagation()
    if (preview) stop()
    const id = +(slider.dataset.circuitParam ?? slider.dataset.param)
    state.set(id, +slider.value)
    update(slider.closest('.ctCard'), lookup.get(id))
    meter()
  }
  root.addEventListener('click', (e) => {
    const button = e.target.closest('button')
    if (button?.dataset.circuit === 'audition') return play()
    if (
      preview &&
      (button?.dataset.do || button?.dataset.circuit === 'reset' || button?.hasAttribute('data-reset'))
    )
      stop()
    if (!button || button.disabled || button.dataset.do) return
    const a = button.dataset.circuit
    if (a === 'view') generic = !generic
    else if (a === 'next') page++
    else if (a === 'prev') page--
    else if (a === 'changed') {
      changedOnly = !changedOnly
      page = 0
    } else if (a === 'reset') {
      state.reset()
      changedOnly = false
    } else if (button.hasAttribute('data-reset')) state.reset(+button.dataset.reset)
    else return
    draw()
  })
  grid.onpointerdown = (e) => {
    const dial = e.target.closest('.ctDial')
    if (!dial || e.button !== 0 || generic) return
    e.preventDefault()
    const input = dial.parentElement.querySelector('input')
    input.focus({ preventScroll: true })
    const start = +input.value
    dial.setPointerCapture(e.pointerId)
    dial.onpointermove = (move) => {
      if (move.pointerId !== e.pointerId) return
      const delta = (e.clientY - move.clientY + move.clientX - e.clientX) / (e.shiftKey ? 1000 : 155)
      input.value = Math.max(0, Math.min(1, start + delta))
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    dial.onlostpointercapture = () => {
      dial.onpointermove = null
    }
  }
  draw()
}
