import { classifyFile, indexLibrary, filterLibrary, libraryAction } from './library-types.js'
import { icon, escape as esc } from './views.js'

const kinds = { all: 'All', project: 'Projects', audio: 'Audio', midi: 'MIDI', plugin: 'Plug-ins' }
const symbols = { project: 'Folder', audio: 'AudioLines', midi: 'Piano', plugin: 'Plug2' }
const pageSize = 48
function bytes(n) {
  if (!n) return '—'
  const scale = Math.min(3, Math.floor(Math.log(n) / Math.log(1024)))
  return (n / 1024 ** scale).toFixed(scale > 1 ? 1 : 0) + ' ' + ['B', 'KB', 'MB', 'GB'][scale]
}
function source(data) {
  const files = Array.from(data.files)
  const entries = Array.from(data.items || [])
    .filter((item) => item.kind === 'file')
    .map((item) => {
      try {
        return item.webkitGetAsEntry?.() || item.getAsFile()
      } catch {
        return item.getAsFile()
      }
    })
  return { files, entries: entries.length === files.length && entries.every(Boolean) ? entries : files }
}

export function createLibrary({ api, dialog, modal, getConfig, openFile, review, toast }) {
  const browser = !!api.browser
  let index = [],
    limited = false,
    skipped = 0,
    busy = false,
    root,
    query = '',
    sort = 'group',
    kind = '',
    format = '',
    page = 0,
    matches = [],
    pending = null
  const visible = () => dialog.open && root?.isConnected
  const copyable = (item) => !item.folder && item.kind !== 'plugin' && (!browser || item.size > 0)
  const find = (id) => root.querySelector('#lib' + id)
  const reset = () => {
    query = ''
    kind = ''
    format = ''
    page = 0
    pending = null
  }
  function notice(message, error = false) {
    if (!visible()) return message && toast(message)
    find('Status').textContent = message
    find('Status').classList.toggle('libError', error)
  }
  function controls() {
    const formats = [...new Set(index.filter((i) => !kind || i.kind === kind).map((i) => i.format))].sort()
    if (!formats.includes(format)) format = ''
    find('Format').innerHTML =
      '<option value="">All formats</option>' + formats.map((v) => '<option>' + esc(v) + '</option>').join('')
    find('Format').value = format
    find('Sort').value = sort
    find('Query').value = query
    const totals = { all: index.length }
    for (const i of index) totals[i.kind] = (totals[i.kind] || 0) + 1
    find('Kinds').innerHTML = Object.entries(kinds)
      .map(
        ([k, title]) =>
          `<button data-kind="${k}" aria-pressed="${(kind || 'all') === k}">${title} <small>${totals[k] || 0}</small></button>`,
      )
      .join('')
    find('Scope').textContent = index.length
      ? [
          limited ? 'Limit reached. Clear and choose a smaller folder.' : '',
          skipped ? skipped + ' skipped' : '',
          'Session only',
        ]
          .filter(Boolean)
          .join(' · ')
      : limited || skipped
        ? 'No matches · ' + skipped + ' skipped' + (limited ? ' · Scan limit reached' : '')
        : 'Session only'
  }
  function row(item, i) {
    const action = libraryAction(item, getConfig(), browser)
    const label =
      action === 'review'
        ? 'Review'
        : action === 'catalog'
          ? 'Indexed'
          : item.kind === 'audio'
            ? 'Add audio'
            : 'Open'
    const why =
      item.kind === 'plugin'
        ? 'Native plug-in candidates need a compatible desktop host.'
        : 'Open this Logic project in CURE8 desktop.'
    const size = item.folder ? 'Bundle' : bytes(item.size)
    const modified = item.modified ? new Date(item.modified).toLocaleDateString() : ''
    return `<div class="libRow" data-type="${item.kind}">
      <span class="libSymbol">${icon(symbols[item.kind])}</span>
      <div class="libPath" title="${esc(item.relative)}"><b class="cut" dir="auto">${esc(item.name)}</b>
      <small class="cut" dir="auto">${esc(item.relative)}</small></div>
      <span class="libFormat">${esc(item.format)}${item.kind === 'plugin' ? ' ?' : ''}</span>
      <span class="libSize">${size}<small>${esc(modified)}</small></span>
      ${browser ? '' : `<button data-reveal="${i}" aria-label="Show ${esc(item.name)} in folder" title="Show in folder">${icon('FolderOpen')}</button>`}
      <button class="libAction" data-item="${i}" ${action === 'catalog' ? 'disabled title="' + why + '"' : ''}>${label}</button>
    </div>`
  }
  function render() {
    if (!visible()) return
    pending = null
    find('Confirm').hidden = true
    find('Bottom').hidden = false
    matches = filterLibrary(index, { query, kind, sort, format })
    const count = matches.length
    page = Math.max(0, Math.min(page, Math.ceil(count / pageSize) - 1))
    const start = page * pageSize
    let last = '',
      html = ''
    for (let i = start; i < Math.min(count, start + pageSize); i++) {
      const item = matches[i]
      if (sort === 'group' && item.group !== last) {
        last = item.group
        html += '<h3>' + esc(last) + '</h3>'
      }
      html += row(item, i)
    }
    find('Rows').innerHTML =
      html ||
      (index.length
        ? '<div class="libEmpty"><b>No matching files</b><button data-lib="reset">Show all files</button></div>'
        : `<div class="libEmpty">${icon('FolderOpen')}<b>Drop a folder or a plug-in here</b>
        <span>Find CURE8, Ableton, FL Studio, Logic and LMMS projects,<br>audio, MIDI and VST candidates in the folders you choose.</span>
        <button data-lib="pick" class="primary">Choose a folder</button></div>`)
    find('Rows').scrollTop = 0
    find('Count').textContent =
      count > pageSize
        ? start + 1 + '–' + Math.min(start + pageSize, count) + ' of ' + count
        : count + (count === 1 ? ' result' : ' results')
    find('Paging').hidden = count <= pageSize
    find('Previous').disabled = page === 0
    find('Next').disabled = start + pageSize >= count
    find('Organize').disabled = !matches.some(copyable)
    find('Clear').disabled = !index.length && !limited && !skipped
    const pluginInfo = browser
      ? 'Browser Studio can list native VSTs. Use a compatible desktop host to run them.'
      : getConfig().windows
        ? 'Review a trusted .dll or .vst3 to render it.'
        : getConfig().mac
          ? 'Review a trusted VST3 bundle to render it.'
          : 'Native VSTs are listed for use in a compatible host.'
    find('Hint').textContent =
      matches.some((item) => item.kind === 'plugin') || kind === 'plugin'
        ? 'A question mark means unverified. ' + pluginInfo
        : browser && matches.some((item) => item.format === 'Logic')
          ? 'Logic projects are indexed here. Open them in CURE8 desktop.'
          : 'Only selected locations are indexed. Clear removes the list and leaves your files intact.'
  }
  function preview() {
    const items = matches.filter(copyable)
    const summary = new Map()
    let total = 0
    for (const item of items) {
      summary.set(item.group, (summary.get(item.group) || 0) + 1)
      total += item.size || 0
    }
    const excluded = matches.length - items.length
    pending = items.map((item) => item.id)
    find('Confirm').hidden = false
    find('Bottom').hidden = true
    const tooBig = browser ? items.length > 512 || total > 256 * 1024 ** 2 : total > 4 * 1024 ** 3
    find('Confirm').innerHTML =
      `<b>${items.length} files · ${bytes(total)} · ${Array.from(summary, ([key, n]) => esc(key) + ' (' + n + ')').join(' / ')}</b>
      <p>${excluded ? excluded + ' ineligible items excluded. ' : ''}${
        tooBig
          ? 'Narrow the results to ' + (browser ? '512 files and 256 MiB.' : '4 GiB.')
          : 'Copy all matching files across pages ' +
            (browser ? 'into a grouped ZIP.' : 'into a new folder at a destination you choose.') +
            ' Original files stay in place. Linked samples are not collected automatically.'
      }</p>
      <div><button data-lib="cancel">Cancel</button> <button data-lib="copy" class="primary" ${tooBig ? 'disabled' : ''}>${browser ? 'Download ZIP' : 'Choose destination'}</button></div>`
  }
  async function perform(op, arg) {
    if (busy) return
    const current = root
    busy = true
    const stage = find('Stage')
    stage.inert = true
    const prevent = (e) => e.preventDefault()
    dialog.addEventListener('cancel', prevent)
    const close = dialog.querySelector('[data-do="dismiss"]')
    if (close) close.disabled = true
    notice(
      op === 'organize'
        ? 'Preparing copies…'
        : op === 'open' || op === 'review'
          ? 'Reading file…'
          : 'Checking local files…',
    )
    try {
      if (op === 'open' || op === 'review') {
        if (op === 'open') await openFile(arg)
        else await review(arg)
        if (visible()) notice('')
        return
      }
      const result = await api.library(op, arg)
      notice('')
      if (op === 'reveal' || !result) return
      if (op === 'organize') {
        render()
        notice(
          (browser ? 'Packed ' : 'Copied ') +
            result.copied +
            ' files · ' +
            result.skipped +
            ' skipped · ' +
            result.failed +
            ' failed',
          !!result.failed,
        )
        return
      }
      index = indexLibrary(result.items)
      limited = result.limited
      skipped = result.skipped
      if (op !== 'list') reset()
      if (op === 'vsts') kind = 'plugin'
      if (!visible()) return
      controls()
      render()
      if (op === 'drop' || op === 'pick' || op === 'files' || op === 'vsts') {
        if (!index.length) notice('No supported files found. Try another folder.')
        else if (op === 'drop' && arg.length === 1 && classifyFile(arg[0].name)?.kind === 'plugin') {
          kind = 'plugin'
          query = arg[0].name
          controls()
          render()
        }
      }
    } catch (error) {
      notice(
        String(error.message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''),
        true,
      )
    } finally {
      busy = false
      stage.inert = false
      dialog.removeEventListener('cancel', prevent)
      if (close) close.disabled = false
      if (current === root && visible() && !root.contains(document.activeElement)) find('Query').focus()
    }
  }
  function open(selection) {
    if (busy) return
    if (selection) {
      reset()
      query = selection.title
    }
    modal(
      'File library',
      `<section id="libPanel">
      <div id="libStage">
        <div class="libTools"><button data-lib="pick">${icon('FolderOpen')} Add folder</button>
        <button data-lib="files">${icon('Plus')} Add files</button>
        ${browser ? '' : '<button data-lib="vsts" title="Search standard local VST locations">' + icon('Plug2') + ' Scan VST folders</button>'}
        <span class="push"></span><small id="libScope"></small><button id="libClear" data-lib="clear" title="Forget indexed files for this session">Clear</button></div>
        <div class="libFilter"><input type="search" id="libQuery" maxlength="128" spellcheck="false" aria-label="Search library" placeholder="Search names, folders or formats…" autocomplete="off">
        <select id="libFormat" aria-label="File format"></select>
        <select id="libSort" aria-label="Sort files"><option value="group">By type</option><option value="name">Name</option><option value="date">Most recent</option><option value="size">Largest</option></select></div>
        <div id="libKinds"></div><div id="libRows" tabindex="0" aria-label="Library results"></div>
        <div id="libBottom"><small id="libCount" role="status"></small><span id="libPaging"><button id="libPrevious" data-lib="prev">Previous</button> <button id="libNext" data-lib="next">Next</button></span>
        <span class="push"></span><button id="libOrganize" class="primary" data-lib="preview">Organize copies…</button></div>
        <div id="libConfirm" hidden></div>
        <small id="libHint"></small>
      </div>
      <div id="libStatus" role="status"></div>
    </section>`,
    )
    root = dialog.querySelector('#libPanel')
    controls()
    render()
    const input = find('Query')
    input.focus()
    input.select()
    input.oninput = () => {
      query = input.value
      page = 0
      render()
    }
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !busy) find('Rows').querySelector('[data-item]:not(:disabled)')?.focus()
    }
    find('Format').onchange = (e) => {
      format = e.target.value
      page = 0
      render()
    }
    find('Sort').onchange = (e) => {
      sort = e.target.value
      page = 0
      render()
    }
    root.onclick = (e) => {
      const button = e.target.closest('button')
      if (!button || button.disabled || busy) return
      const { lib, kind: category, item, reveal } = button.dataset
      notice('')
      if (item !== undefined || reveal !== undefined) {
        const hit = matches[Number(item ?? reveal)]
        const action = item === undefined ? 'reveal' : libraryAction(hit, getConfig(), browser)
        if (action !== 'catalog') return perform(action, hit.id)
        return
      }
      if (category) {
        kind = category === 'all' ? '' : category
        page = 0
        format = ''
        controls()
      } else if (lib === 'next') page++
      else if (lib === 'prev') page--
      else if (lib === 'reset') {
        reset()
        controls()
      } else if (lib === 'preview') return preview()
      else if (lib === 'copy' && pending) return perform('organize', pending)
      else if (['pick', 'files', 'vsts', 'clear'].includes(lib)) return perform(lib)
      render()
    }
  }
  function drop(data, ready) {
    const { files, entries } = source(data)
    const inLibrary = visible()
    const pluginPicker = dialog.open && dialog.querySelector('[data-do="scan"], #circuitShelf:not([inert])')
    if (!inLibrary && !ready && !pluginPicker) return false
    if (
      !inLibrary &&
      !entries.some(
        (entry) =>
          entry.isDirectory ||
          classifyFile(entry.name)?.kind === 'plugin' ||
          (entry.webkitRelativePath && entry.webkitRelativePath.includes('/')),
      )
    )
      return false
    if (!inLibrary) open()
    if (!busy) perform('drop', browser ? entries : files)
    return true
  }
  function search() {
    return index.map(({ name, relative, format, group }) => ({
      kind: 'File',
      title: name,
      detail: format + ' · ' + relative,
      keywords: group + ' ' + format + ' library',
      action: 'library',
    }))
  }
  return { open, drop, search }
}
