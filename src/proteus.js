import { escape as esc, icon, btn, opts } from './views.js'
import { playableMidi, midiAddress, searchBank } from './plugins/vx.js'

const padded = (n) => String(n).padStart(4, '0')
const control = (id, label, image, tip = label) =>
  `<button data-vx="${id}" title="${tip}" aria-label="${tip}">${icon(image)}${label}</button>`
const integer = (id, label, max = 127) =>
  `<label>${label}<input id="vx${id}" type="number" min="0" max="${max}" step="1" value="0"></label>`
const saved = new Map()
function bookmarks(key) {
  try {
    return new Set(JSON.parse(localStorage.getItem(key) || '[]'))
  } catch {
    return new Set()
  }
}
export function proteusPanel({ modal, dlg, api, bank, item, tracks, selected, scan, render }) {
  const eligible = Object.fromEntries(
    tracks.flatMap((t, i) => (playableMidi(t) ? [[i, i + 1 + ' · ' + t.name]] : [])),
  )
  const source = eligible[selected] ? selected : Number(Object.keys(eligible)[0])
  const valid = Number.isInteger(source)
  modal(
    'E-MU Proteus VX',
    `<div id="vx">
   <div class="vxStrip row">${icon('Piano')}<strong>${esc(bank?.name || 'Composer library')}</strong>
   <span class="push"></span><span>${bank?.preview ? 'ZIP · index only' : bank?.samples ? 'EXB · sample pool found' : bank ? 'EXB · check sample pool' : 'Local instrument'}</span></div>
   <div class="vxColumns">
    <div class="vxLibrary">
      <div class="row">${control('choose', 'Open EXB or ZIP', 'FolderOpen')}${control('default', '', 'RefreshCw', 'Look for the installed Composer bank')}<span class="push"></span>${bank && !bank.preview ? control('copy', '', 'Copy', 'Copy EXB path for File → Open') : ''}${control('archive', 'Archive', 'ExternalLink', 'View Proteus VX on Internet Archive')}</div>
      ${
        bank
          ? `<div class="row"><input id="vxQuery" type="search" aria-label="Search presets" placeholder="Search by name or preset number">${control('favorites', '', 'Bookmark', 'Only saved presets')}</div>
       <select id="vxList" size="10" aria-label="Bank presets"></select>
       <div class="row"><span id="vxCount"></span><span class="push"></span>${control('save', 'Bookmark', 'Bookmark')}</div>`
          : `<div class="vxBlank">${icon('LibraryBig')}<h3>Browse sounds</h3>
       <p>Open a local Composer bank or the original ProteusVX.zip to search 1,024 preset names and bookmark favorites.</p>
       <p>For sound, install a trusted copy of the 32-bit VST and the Composer library with its SamplePool folder.</p>
       <small>Browsing the ZIP does not install or run code.</small></div>`
      }
    </div>
    <div class="vxRoute">
      <div class="row"><span class="vxStatus" title="${esc(item?.path || '')}">${item ? 'VST2 · 32-bit' : 'Choose ProteusVX.dll'}</span><span class="push"></span>${control('plugin', item ? 'Change DLL' : 'Locate DLL', 'Plug2')}${control('scan', '', 'RefreshCw', 'Scan default plug-in folders')}</div>
      <div class="vxTarget">
       <label>MIDI source<select id="vxTrack">${valid ? opts(eligible, source) : '<option>Add notes to a MIDI track first</option>'}</select></label>
       <label>Channel<select id="vxChannel">${opts(Object.fromEntries(Array.from({ length: 16 }, (_, i) => [i + 1, i + 1])), 1)}</select></label>
      </div>
      <label for="vxMode">Sound selection</label><select id="vxMode"><option value="editor">Choose in the VX editor</option><option value="program">Send bank and program</option></select>
      <div class="vxMidi">${integer('MSB', 'Bank MSB') + integer('LSB', 'Bank LSB') + integer('Program', 'Program')}</div>
      <div class="vxHelp"><b id="vxName">Use the editor preset</b>
       <p>In VX, use File → Open to load the installed EXB. Set the matching channel to stereo outputs 1–2.</p>
       <p id="vxTip"></p>
      </div>
    </div>
   </div>
   <div id="vxMessage" role="status"></div>
   <div class="row vxBottom">${btn('plugins', 'ChevronLeft', '', 'Plug-ins')}<span>Render a stereo track and mute the editable MIDI.</span><span class="push"></span>${control('render', 'Open editor', 'Piano')}</div>
   </div>`,
  )
  const root = dlg.querySelector('#vx')
  const $ = (sel) => root.querySelector(sel),
    button = (key) => $('[data-vx="' + key + '"]')
  const list = $('#vxList'),
    mode = $('#vxMode'),
    message = $('#vxMessage')
  const fields = Array.from(root.querySelectorAll('.vxMidi input'))
  const key = 'vx.bookmarks.' + bank?.name
  const pins = bookmarks(key)
  const byId = new Map(bank?.presets.map((p) => [p.number, p]))
  let patch,
    pinned = false
  function refresh() {
    const manual = mode.value === 'editor'
    fields.forEach((input) => (input.disabled = manual))
    $('#vxName').textContent = manual
      ? 'Use the editor preset'
      : patch
        ? 'P' + padded(patch.number) + '  ' + patch.name
        : 'Custom program change'
    $('#vxTip').textContent = manual
      ? 'Pick a preset in VX. Audition it before rendering.'
      : 'Turn on Receive Program Changes in VX. Check the sound with Audition before rendering.'
    button('render').disabled = !item || !valid
    if (list) {
      const pin = pins.has(Number(list.value))
      button('save').disabled = list.selectedIndex < 0
      button('save').innerHTML = icon(pin ? 'Check' : 'Bookmark') + (pin ? 'Saved' : 'Bookmark')
    }
  }
  function filter() {
    const results = searchBank(bank.presets, $('#vxQuery').value, pinned ? pins : null)
    const old = list.value
    list.innerHTML = results
      .map(
        (p) =>
          `<option value="${p.number}">${pins.has(p.number) ? '◆' : '　'} ${padded(p.number)}　${esc(p.name)}</option>`,
      )
      .join('')
    list.value = old
    $('#vxCount').textContent =
      results.length.toLocaleString('en-US') +
      ' / ' +
      bank.presets.length.toLocaleString('en-US') +
      ' presets'
    refresh()
  }
  if (list) {
    $('#vxQuery').oninput = filter
    list.onchange = () => {
      patch = byId.get(Number(list.value))
      if (!patch || list.selectedIndex < 0) return
      saved.set(key, patch.number)
      fields.forEach((f, i) => (f.value = [patch.msb, patch.lsb, patch.program][i]))
      mode.value = 'program'
      refresh()
    }
    filter()
    if (byId.has(saved.get(key))) {
      list.value = String(saved.get(key))
      list.onchange()
    }
  }
  mode.onchange = () => {
    if (mode.value === 'editor') saved.delete(key)
    refresh()
  }
  for (const f of fields)
    f.oninput = () => {
      patch = null
      saved.delete(key)
      refresh()
    }
  refresh()
  root.onclick = async (e) => {
    const op = e.target.closest('[data-vx]')?.dataset.vx
    if (!op) return
    message.textContent = ''
    if (op === 'favorites') {
      pinned = !pinned
      button(op).setAttribute('aria-pressed', String(pinned))
      return filter()
    }
    if (op === 'save' && list.selectedIndex !== -1) {
      const n = Number(list.value)
      if (pins.has(n)) pins.delete(n)
      else pins.add(n)
      try {
        localStorage.setItem(key, JSON.stringify([...pins]))
      } catch {
        message.textContent = 'Bookmark storage is full.'
      }
      return filter()
    }
    const next = { modal, dlg, api, bank, item, tracks, selected: +$('#vxTrack').value, scan, render }
    const prevent = (e) => e.preventDefault()
    dlg.addEventListener('cancel', prevent)
    dlg.inert = true
    try {
      if (op === 'archive') return await api.proteus('archive')
      if (op === 'copy') {
        await api.proteus('copy')
        message.textContent = 'Bank path copied. Paste it in the VX Open dialog.'
        return
      }
      if (op === 'choose' || op === 'default') {
        const result = await api.proteus(op)
        if (!result) {
          if (op === 'default') message.textContent = 'No installed Composer bank found. Choose an EXB file.'
          return
        }
        next.bank = result
      } else if (op === 'scan' || op === 'plugin') {
        next.item = await scan(op === 'plugin' ? 'vx' : undefined)
      } else if (op === 'render' && item && valid) {
        const address =
          mode.value === 'program'
            ? midiAddress({
                msb: fields[0].valueAsNumber,
                lsb: fields[1].valueAsNumber,
                program: fields[2].valueAsNumber,
              })
            : undefined
        message.textContent =
          'Use the separate VX window to load the bank, audition and render. Close that window to cancel.'
        await render({
          item,
          index: next.selected,
          channel: +$('#vxChannel').value,
          address,
          patch: address && patch,
        })
        message.textContent = 'Canceled. MIDI unchanged.'
        return
      } else return
      if (root.isConnected && dlg.open) proteusPanel(next)
    } catch (err) {
      message.textContent = err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    } finally {
      dlg.inert = false
      dlg.removeEventListener('cancel', prevent)
    }
  }
}
