import { $, escape as esc, icon } from '../views.js'
import { clamp } from '../music.js'
import { showLanding, snapBeat } from '../snapping.js'
import { timeLabel } from '../arrangement.js'
import { audio } from '../sound.js'
import { safeAgentUrl } from './policy.js'

import { getFit, checkFit, fitted, signed } from './fit.js'
const api = window.studio
const item = (op, image, title, text = '') =>
  `<button data-web="${op}" title="${esc(title)}" aria-label="${esc(title)}">${icon(image)}${esc(text)}</button>`
const empty = () => ({ url: '', address: '', links: [], files: [], sharing: false, audible: false })
const mb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.ceil(n / 1024) + ' KB')
const get = (t) => (t.web ??= { open: false, data: empty(), wide: false, draft: null })
const message = (err) => err.message.replace(/^Error invoking remote method 'web': Error: /, '')
const host = (url) => {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}
const dragType = 'application/x-cure8-download'
export function installWeb({ tab, tabs, modal, toast, ready, insert, cycle, redraw, drag }) {
  const panel = $('#webPanel'),
    toggle = $('#webButton'),
    split = $('#webSplit'),
    dlg = $('#dialog')
  let current = null,
    serial = 0,
    pending,
    lastRect,
    dropItem,
    suspended = false,
    resizeTimer
  const call = (t, op, data) => api.web(op, t.id, data)
  const local = (op, data) => call(tab(), op, data)
  const safe =
    (fn) =>
    async (...args) => {
      try {
        return await fn(...args)
      } catch (e) {
        toast(message(e))
      }
    }
  panel.innerHTML = `<div class="webHead row">
    <span class="webTitle cut"></span><span class="push"></span>
    ${item('connect', 'Link2', 'Connect Chrome or Edge', 'Connect')}
    ${item('share', 'ShieldCheck', 'Agent access · off', 'Agent')}
    ${item('sound', 'VolumeX', 'Unmute this page')}
    ${item('wide', 'Maximize2', 'Expand browser')}
    ${item('hide', 'X', 'Hide browser')}
   </div>
   <form id="webNav" class="row" hidden>
     ${item('back', 'ChevronLeft', 'Back')}${item('forward', 'ChevronRight', 'Forward')}
     ${item('reload', 'RefreshCw', 'Reload')}
     <div class="webBox row">${icon('Globe')}<input id="webAddress" aria-label="Search Google or enter a URL" autocomplete="off" spellcheck="false" placeholder="Search Google or enter a URL" maxlength="2048"><button type="submit" title="Go">${icon('ArrowRight')}</button></div>
     ${item('external', 'ArrowUpRight', 'Open in your default browser')}
   </form>
   <div id="webNotice" hidden></div>
   <div id="webSounds" hidden class="row"></div>
   <div id="webSurface">
     <div id="webHome">
       <div class="webEmblem">${icon('Globe')}</div>
       <h2>Find a sound</h2>
       <form class="webBox row" id="webStart">${icon('Search')}<input id="webSearch" autocomplete="off" spellcheck="false" placeholder="Search Google or enter a URL" aria-label="Search Google or enter a URL" maxlength="2048"><button title="Go" class="go">${icon('ArrowRight')}</button></form>
       <div id="webIdeas"></div>
       <p class="webHint">Searches open on Google. Audio and MIDI downloads appear below.</p>
     </div>
     <div id="webHold" hidden></div>
   </div>
   <div id="webShelf"><div class="row shelfHead">${icon('ArrowDownToLine')} Downloads <span id="webCount"></span><span class="push"></span><span class="muted">This project</span></div>
   <div id="webFiles"></div></div>`
  const button = (op) => panel.querySelector('[data-web="' + op + '"]')
  for (const b of panel.querySelectorAll('button[data-web]')) b.type = 'button'
  const field = () => ($('#webNav').hidden ? $('#webSearch') : $('#webAddress'))
  const focus = () => {
    field().focus()
    field().select()
  }
  function layout() {
    const t = tab(),
      d = get(t)
    if (t !== current || t.closed || !d.open) return
    const r = $('#webSurface').getBoundingClientRect()
    const visible =
      !suspended &&
      !dlg.open &&
      $('#menu').hidden &&
      $('#performance').hidden &&
      !document.querySelector('main').inert &&
      !!d.data.url &&
      !d.data.error &&
      r.width > 0 &&
      r.height > 0
    const rect = visible ? { x: r.x, y: r.y, width: r.width, height: r.height } : null
    const key = JSON.stringify([t.id, rect])
    if (lastRect === key) return
    lastRect = key
    void call(t, 'layout', { rect }).catch(() => {})
  }
  new ResizeObserver(layout).observe($('#webSurface'))
  const observer = new MutationObserver(layout)
  for (const el of [dlg, $('#menu'), $('#performance'), document.querySelector('main')])
    observer.observe(el, { attributes: true, attributeFilter: ['hidden', 'open', 'inert'] })
  window.addEventListener('resize', layout)
  function scheduleRedraw() {
    clearTimeout(resizeTimer)
    resizeTimer = setTimeout(() => {
      if (ready()) redraw(true)
    }, 80)
  }
  function resize() {
    const d = get(tab())
    document.body.classList.toggle('webOpen', d.open)
    document.body.classList.toggle('webWide', d.open && d.wide)
    panel.hidden = split.hidden = !d.open
    scheduleRedraw()
    layout()
  }
  split.onpointerdown = (e) => {
    if (e.button !== 0 || !ready()) return
    suspended = true
    layout()
    drag(
      e,
      (_dx, _dy, f) => {
        document.documentElement.style.setProperty(
          '--webWidth',
          clamp(innerWidth - f.clientX - 9, 320, innerWidth * 0.58) + 'px',
        )
      },
      () => {
        suspended = false
        layout()
        scheduleRedraw()
      },
    )
  }
  function label() {
    const t = tab()
    if (t && current === t && get(t).open) {
      const el = $('.webTitle')
      if (get(t).data.files.some((f) => f.sample && !getFit(t, f.id))) files(get(t).data)
      if (el.textContent !== t.state.p.name)
        el.innerHTML = icon('Globe') + '<b class="cut">' + esc(t.state.p.name) + '</b>'
      if (!$('#webHome').hidden)
        $('#webIdeas button')?.replaceChildren(Math.round(t.state.p.bpm) + ' BPM loops')
    }
  }
  function indicate() {
    const opened = get(tab()).open
    toggle.classList.toggle('on', opened)
    toggle.classList.toggle('incoming', !!pending)
    toggle.setAttribute('aria-expanded', String(opened))
    toggle.innerHTML = icon('Globe') + (pending ? 'Incoming tab' : 'Web')
  }
  function showNotice(w) {
    const el = $('#webNotice')
    const offer = pending || w.popup
    el.hidden = !offer
    if (offer)
      el.innerHTML = `<div class="row"><b class="cut">${pending ? 'From your browser' : 'New window'} · ${esc(host(offer.url))}</b><span class="push"></span>${item('accept', 'ArrowRight', 'Open link', 'Open link')}${item('deny', 'X', 'Dismiss')}</div><div class="cut webUrl" title="${esc(offer.url)}">${esc(offer.url)}</div>`
  }
  let renderedFiles, lastSounds
  function soundLinks(w) {
    const links = w.links.filter((l) => l.kind)
    const el = $('#webSounds')
    el.hidden = !links.length
    const key = JSON.stringify(links)
    if (key === lastSounds) return
    lastSounds = key
    if (!links.length) {
      el.replaceChildren()
      return
    }
    const sample = links[0].kind === 'sample'
    el.innerHTML =
      icon('AudioLines') +
      (sample
        ? '<b class="cut">' +
          esc(links[0].text) +
          '</b><span class="push"></span>' +
          item('soundDownload', 'ArrowDownToLine', 'Download the published CC0 MP3 preview', 'Download')
        : '<select aria-label="CC0 sounds">' +
          links
            .map((l, i) => '<option value="' + esc(l.key) + '">' + (i + 1) + '. ' + esc(l.text) + '</option>')
            .join('') +
          '</select>' +
          item('openSound', 'ArrowRight', 'Open selected sound', 'Open'))
  }
  function files(w) {
    const el = $('#webFiles')
    const t = tab()
    for (const f of w.files)
      checkFit(t, f, () => {
        if (t === tab() && get(t).open) files(get(t).data)
      })
    const signature = JSON.stringify([w.files, w.files.map((f) => getFit(t, f.id))])
    if (signature === renderedFiles || dropItem) return
    renderedFiles = signature
    $('#webCount').textContent = w.files.length || ''
    el.innerHTML =
      w.files
        .map((f) => {
          const done = f.status === 'ready',
            busy = f.status === 'downloading',
            m = f.kind === 'midi'
          const fit = getFit(t, f.id)
          const label = done
            ? fit?.summary || (m ? 'MIDI' : 'Audio') + ' · ' + mb(f.received)
            : busy
              ? mb(f.received) + (f.total ? ' / ' + mb(f.total) : '')
              : f.error || f.status
          return `<div class="webFile row ${f.status}" draggable="${done}" data-download="${esc(f.id)}">
       ${done ? icon('GripVertical') : ''}<div class="fileKind ${m ? 'notes' : ''}">${icon(m ? 'Piano' : 'AudioLines')}</div>
       <div class="webFileTitle"><b class="cut" title="${esc(f.name)}">${esc(f.sample?.title || f.name)}</b><small class="cut" title="${esc(label)}">${esc(label)}</small></div>
       ${fit?.shift ? `<button data-web="correct" title="Transpose this import while preserving its duration. The original stays in Downloads." aria-pressed="${fit.enabled}" class="${fit.enabled ? 'on' : ''}">${fit.enabled ? 'Fitted' : 'Fit'} ${signed(fit.shift)} st</button>` : ''}
       ${done ? item('reveal', 'Folder', 'Show saved file') + item('add', 'Plus', audio.playing ? 'Add on the next bar' : 'Add at playhead', 'Add') : busy ? item('cancel', 'X', 'Cancel download') : ''}
     </div>`
        })
        .join('') ||
      `<div class="webEmpty">${icon('MousePointerClick')}<div><b>Drag a download into the timeline</b><br>Audio up to 128 MB · MIDI up to 16 MB</div></div>`
  }
  function paint(t) {
    if (t !== tab() || !get(t).open || t !== current) return
    const d = get(t),
      w = d.data
    const p = t.state.p
    $('.webTitle').innerHTML = icon('Globe') + '<b class="cut">' + esc(p.name) + '</b>'
    button('share').classList.toggle('on', w.sharing)
    button('share').title = w.sharing
      ? 'Agent access on · ' + w.links.length + ' visible links. Click to manage.'
      : 'Agent access off'
    button('share').setAttribute('aria-pressed', String(!!w.sharing))
    button('sound').innerHTML = icon(w.audible ? 'Volume2' : 'VolumeX')
    button('sound').title = w.audible ? 'Mute page' : 'Unmute page'
    button('wide').innerHTML = icon(d.wide ? 'Minimize' : 'Maximize2')
    button('wide').title = d.wide ? 'Restore split view' : 'Expand browser'
    button('back').disabled = !w.back
    button('forward').disabled = !w.forward
    button('reload').innerHTML = icon(w.busy ? 'X' : 'RefreshCw')
    button('reload').title = w.busy ? 'Stop loading' : 'Reload'
    button('external').disabled = !w.address
    const home = !w.address && !w.error && !w.busy
    $('#webHome').hidden = !home
    $('#webNav').hidden = home
    panel.classList.toggle('isLoading', !!w.busy)
    const box = field()
    if (document.activeElement !== box || d.draft === null) box.value = d.draft ?? w.address ?? ''
    box.title = w.title || w.address || ''
    if (home) {
      const tempo = Math.round(p.bpm)
      $('#webIdeas').innerHTML = [tempo + ' BPM loops', 'Free MIDI chords', 'Drum one-shots']
        .map((v) => `<button data-web="idea">${esc(v)}</button>`)
        .join('')
    }
    const hold = $('#webHold')
    hold.hidden = home || (!!w.url && !w.error)
    if (!hold.hidden)
      hold.innerHTML = w.error
        ? `${icon('TriangleAlert')}<b>Page unavailable</b><p>${esc(w.error)}</p><div class="row">${item('reset', 'Search', 'New search', 'New search')}${item('reload', 'RefreshCw', 'Try again', 'Try again')}</div>`
        : `${icon('Loader')}<b>Opening ${esc(host(w.address))}…</b>`
    files(w)
    showNotice(w)
    soundLinks(w)
    indicate()
    layout()
  }
  function accept(t, data) {
    if (t.closed || !data || t.id !== data.id) return
    const d = get(t)
    if (d.data.address !== data.address && document.activeElement !== field()) d.draft = null
    d.data = data
    paint(t)
  }
  async function activate(t) {
    end()
    const seq = ++serial
    if (current && !current.closed && current !== t && get(current).open) {
      const old = current
      void call(old, 'hide').catch(() => {})
    }
    current = t
    lastRect = undefined
    const d = get(t)
    indicate()
    if (!d.open) {
      if (!panel.hidden) resize()
      return
    }
    const result = await call(t, 'show')
    if (seq !== serial || tab() !== t || !d.open) return
    accept(t, result)
    resize()
    paint(t)
  }
  async function show(focusField = false) {
    const t = tab(),
      d = get(t)
    if (!d.open || current !== t) {
      d.open = true
      try {
        await activate(t)
      } catch (err) {
        d.open = false
        resize()
        indicate()
        throw err
      }
    }
    if (focusField && tab() === t && d.open) focus()
  }
  async function hide() {
    const t = tab(),
      d = get(t)
    d.open = false
    d.wide = false
    serial++
    lastRect = undefined
    await call(t, 'hide')
    if (t === tab()) {
      resize()
      indicate()
      $('#arrange').focus({ preventScroll: true })
    }
  }
  async function navigate(text, search = false) {
    const t = tab()
    get(t).draft = null
    field().blur()
    await call(t, search ? 'search' : 'go', search ? { query: text } : { text })
  }
  for (const form of [$('#webNav'), $('#webStart')]) {
    form.addEventListener(
      'submit',
      safe(async (e) => {
        e.preventDefault()
        await navigate(field().value)
      }),
    )
    const input = form.querySelector('input')
    input.addEventListener('input', () => {
      get(tab()).draft = input.value
    })
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        get(tab()).draft = null
        input.blur()
        paint(tab())
      }
    })
  }
  async function connect(copied = false) {
    const t = tab()
    const status = await call(t, 'connection')
    if (t !== tab()) return
    modal(
      'Connect Chrome or Edge',
      `<div id="webConnect">
   <p>Send a page you choose to this project. Use the extension button on the tab you want, then confirm the address in cure8daw. Sign-ins, cookies and browser history stay in your browser.</p>
   <div class="webStep"><b>1</b><div><strong>Load the extension</strong><p>Open <code>chrome://extensions</code> or <code>edge://extensions</code>. Enable Developer mode, click Load unpacked and choose the browser-extension folder.</p>${item('folder', 'FolderOpen', 'Show extension folder', 'Extension folder')}</div></div>
   <div class="webStep"><b>2</b><div><strong>Pair this session</strong><p>Copy the pairing code. Open the cure8daw extension’s Options and paste the code there. Keep it private. Copying starts a local connection on port 38928.</p>${item('pair', 'Copy', 'Copy pairing code', copied ? 'Code copied' : 'Copy pairing code')}</div></div>
   <div class="row"><span class="muted">${status.active ? 'Listening on this PC' : 'Disconnected'}</span><div class="push"></div>${status.active ? item('unpair', 'Unlink', 'Disconnect', 'Disconnect') : ''}${item('done', 'Check', 'Done', 'Done')}</div></div>`,
    )
  }
  function share() {
    const w = get(tab()).data
    modal(
      'Browser access for agents',
      `<div id="webConnect">
   <p>Allow your current and connected agents to see this project's page title, site name, up to 20 visible link labels and destination sites, listed CC0 Freesound results and public MP3 share links, and the names of finished downloads. Access continues across pages until you turn it off or close the project.</p>
   <p>Agents can propose searches, navigation, scrolling, following links, downloading audio or MIDI and importing files. You approve each action. Page text can contain misleading instructions. Check the destination before approving.</p>
   ${w.sharing ? `<p>Visible links</p><div class="webLinks">${w.links.map((l, i) => `<div>${i + 1}. ${esc(l.text)} · ${esc(l.host)}</div>`).join('') || 'No links in view.'}</div>` : ''}
   <div class="row">${item('done', 'X', 'Close', 'Close')}<div class="push"></div>${w.sharing ? item('refresh', 'RefreshCw', 'Refresh links', 'Refresh links') : ''}${item('allow', 'ShieldCheck', 'Change access', w.sharing ? 'Turn off access' : 'Allow for this project')}</div></div>`,
    )
  }
  function choice(w) {
    return pending || w.popup
  }
  async function action(op, el) {
    const t = tab(),
      d = get(t),
      w = d.data
    const id = el?.closest('[data-download]')?.dataset.download
    switch (op) {
      case 'openSound':
        return local('follow', { key: $('#webSounds select').value, page: w.page })
      case 'soundDownload':
        return local('download', { key: w.links[0]?.key, page: w.page })
      case 'correct': {
        const fit = getFit(t, id)
        if (fit?.shift && ready()) {
          fit.enabled = !fit.enabled
          if (fit.result)
            fit.summary =
              fit.analysis.bars +
              ' bars at ' +
              t.state.p.bpm +
              ' BPM · ' +
              (fit.enabled ? fit.result.targetKey + ' after fit' : 'Likely ' + fit.analysis.detectedKey)
          files(w)
        }
        return
      }
      case 'hide':
        return hide()
      case 'wide':
        d.wide = !d.wide
        resize()
        return paint(t)
      case 'reset':
        d.draft = null
        await local('reset')
        return focus()
      case 'idea':
        return navigate(el.textContent, true)
      case 'external':
        return local('external', { url: w.address })
      case 'connect':
        return connect()
      case 'done':
        return dlg.close()
      case 'folder': {
        const error = await local('folder')
        if (error) throw Error(error)
        return
      }
      case 'pair':
        await local('pair')
        return connect(true)
      case 'unpair':
        await local('unpair')
        pending = null
        indicate()
        paint(t)
        return connect()
      case 'share':
        return share()
      case 'allow':
        await local('share', { on: !w.sharing })
        dlg.close()
        scheduleRedraw()
        return
      case 'refresh':
        await local('refresh')
        return dlg.close()
      case 'cancel':
      case 'reveal':
        return local(op, { id })
      case 'add':
        return add(t, id, null)
      case 'accept':
      case 'deny': {
        const offer = choice(w)
        if (!offer) return
        if (pending) {
          await call(t, op === 'accept' ? 'incoming' : 'decline', { key: offer.key })
          pending = null
          paint(t)
        } else await call(t, 'popup', { key: offer.key, allow: op === 'accept' })
        return
      }
      case 'sound':
        return local('sound', { on: !w.audible })
      case 'reload':
        return local(w.busy ? 'stop' : 'reload')
      case 'back':
      case 'forward':
        return local(op)
    }
  }
  document.addEventListener(
    'click',
    safe(async (e) => {
      const btn = e.target.closest('[data-web]')
      if (!btn) return
      e.preventDefault()
      await action(btn.dataset.web, btn)
    }),
  )
  toggle.addEventListener(
    'click',
    safe(() => (get(tab()).open ? hide() : show(true))),
  )
  document.addEventListener(
    'keydown',
    safe(async (e) => {
      if (!dlg.open && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (!e.repeat) await show(true)
      }
    }),
    true,
  )
  api.on(
    'web',
    safe(async (event) => {
      const t = tab()
      if (event.incoming) {
        pending = event.incoming
        indicate()
        if (get(t).open) paint(t)
        toast('A browser tab is ready. Review the link in Web.')
      }
      if (event.state) {
        const target = tabs().find((t) => t.id === event.state.id)
        if (target) accept(target, event.state)
        if (event.message) toast(event.message)
      }
      if (event.shortcut && event.id === t.id) {
        if (event.shortcut === 'address') focus()
        else if (event.shortcut === 'find') $('#findButton').click()
        else if (event.shortcut === 'hide') await hide()
        else if (event.shortcut === 'return') $('#arrange').focus({ preventScroll: true })
        else if (event.shortcut === 'reload') await local('reload')
        else if (ready()) cycle(event.shortcut === 'next' ? 1 : -1)
      }
    }),
  )
  async function add(t, id, beat, agent = false) {
    if (!agent && !ready()) throw Error('Finish the current operation first.')
    if (t !== tab() || !get(t).open) throw Error('Switch back to the source project.')
    const fit = getFit(t, id)
    const file = get(t).data.files.find((f) => f.id === id)
    if (fit?.pending) throw Error('Checking this loop. Try again in a moment.')
    // A dropped beat has already been snapped and previewed. A null beat
    // still tells the live importer to schedule the next available bar.
    const at = await insert(() => (fit?.enabled ? fitted(t, file, fit) : call(t, 'file', { id })), beat)
    files(get(t).data)
    toast(
      'Added download · ' +
        t.state.p.name +
        (beat == null && audio.playing && Number.isFinite(at) ? ' · Bar ' + (1 + at / 4) : ''),
    )
    return at
  }
  function dropTarget(e, preview = false) {
    const dest = e.target.closest?.('#arrange')
    if (!dest || !dropItem || dropItem.t !== tab() || !ready()) return
    const state = dropItem.t.state,
      lane = e.target.closest('.lane'),
      x = e.clientX - dest.querySelector('#ticks').getBoundingClientRect().left
    const beat = snapBeat(x < 0 ? audio.now() : x / state.px, state, {
      alt: e.altKey,
      edges: state.p.tracks[lane?.dataset.track]?.clips,
    })
    if (preview) showLanding('webLanding', dest, lane, state, beat, { label: timeLabel(beat) })
    return beat
  }
  $('#webFiles').addEventListener('dragstart', (e) => {
    const row = e.target.closest('.webFile.ready')
    if (!row || !ready()) {
      e.preventDefault()
      return
    }
    dropItem = { t: tab(), id: row.dataset.download }
    e.dataTransfer.setData(dragType, dropItem.id)
    e.dataTransfer.effectAllowed = 'copy'
    suspended = true
    layout()
    $('#arrange').classList.add('webTarget')
  })
  function end() {
    if (!dropItem) return
    dropItem = null
    suspended = false
    $('#webLanding')?.remove()
    $('#arrange').classList.remove('webTarget')
    files(get(tab()).data)
    layout()
  }
  window.addEventListener('dragover', (e) => {
    if (!dropItem) return
    if (dropTarget(e, true) != null) {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
    } else $('#webLanding')?.remove()
  })
  window.addEventListener('dragend', end, true)
  window.addEventListener(
    'drop',
    safe(async (e) => {
      if (!dropItem) return
      e.stopImmediatePropagation()
      e.preventDefault()
      const item = dropItem,
        beat = dropTarget(e)
      end()
      if (beat != null && item.id === e.dataTransfer.getData(dragType)) await add(item.t, item.id, beat)
    }),
    true,
  )
  function readyFiles(w) {
    return w.files.filter((f) => f.status === 'ready').slice(0, 100)
  }
  function context() {
    const d = get(tab()),
      w = d.data
    const info = { open: d.open, sharing: !!(d.open && w.sharing) }
    if (info.sharing)
      Object.assign(info, {
        title: w.title,
        host: host(w.url),
        links: w.links.map(({ text, host }, i) => ({ index: i + 1, text, host })),
        downloads: readyFiles(w).map(({ name, kind }, i) => ({ index: i + 1, name, kind })),
      })
    return info
  }
  function describe(c, target) {
    if (c.op === 'search')
      return (
        'Search ' +
        (c.provider === 'freesound' ? 'Freesound · CC0' : 'Google') +
        ' for ' +
        c.query.replaceAll('"', '')
      )
    if (c.op === 'navigate') return 'Open ' + c.url
    const name = {
      follow: 'Open',
      import: 'Add to timeline',
      download: 'Download',
      back: 'Go back',
      forward: 'Go forward',
      show: 'Show Web',
      hide: 'Hide Web',
      reload: 'Reload page',
      stop: 'Stop loading',
      scroll: 'Scroll ' + Math.abs(c.pages) + ' page(s) ' + (c.pages < 0 ? 'up' : 'down'),
    }[c.op]
    return name + (target.description ? ' · ' + target.description : '')
  }
  function prepare(c) {
    const d = get(tab()),
      w = d.data
    const target = { tab: tab().id, page: w.page, open: d.open, description: '' }
    if (['follow', 'download', 'import'].includes(c.op)) {
      if (!d.open || !w.sharing) throw Error('Enable Agent access in this project’s Web panel first.')
      const row = (c.op === 'import' ? readyFiles(w) : w.links)[c.index - 1]
      if (!row) throw Error('Refresh the browser state and choose a listed item.')
      target.key = row.key || row.id
      target.description = row.host ? row.host + ' · ' + row.text : row.sample?.title || row.name
      if (c.op === 'import') {
        const fit = getFit(tab(), row.id)
        if (fit?.pending) throw Error('Wait for the pitch check to finish.')
        target.shift = fit?.enabled ? fit.shift : 0
        if (fit)
          target.description +=
            ' · ' +
            fit.summary +
            (target.shift ? ' · Fit ' + signed(target.shift) + ' st' : ' · Original pitch')
        if (audio.playing) target.description += ' · Next bar'
      }
    }
    if (c.op === 'navigate') target.description = new URL(safeAgentUrl(c.url)).hostname
    target.label = describe(c, target)
    return target
  }
  async function run(c, target) {
    const t = tab(),
      d = get(t),
      w = d.data
    if (target.tab !== t.id || target.open !== d.open || target.page !== w.page)
      throw Error('Browser state changed. Request this action again.')
    if (c.op === 'hide') return hide()
    if (c.op === 'show') return show()
    if (['navigate', 'search'].includes(c.op)) {
      await show()
      if (t !== tab()) throw Error('Project changed.')
      d.draft = null
      return call(t, c.op, { url: c.url, query: c.query, provider: c.provider })
    }
    if (!d.open) throw Error('Open the project browser first.')
    if (['follow', 'download', 'import'].includes(c.op)) {
      const checked = prepare(c)
      if (checked.key !== target.key || checked.shift !== target.shift)
        throw Error('The requested item changed. Check browser state again.')
      if (c.op === 'import') return add(t, target.key, null, true)
    }
    await call(t, c.op, { key: target.key, page: target.page, pages: c.pages })
  }
  $('#arrange').tabIndex = -1
  indicate()
  return { activate: (t) => void safe(activate)(t), show, hide, context, prepare, run, label }
}
