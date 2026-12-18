// The trusted editor owns all UI chrome. A remote document lives in a
// separate sandboxed WebContentsView. No preload, IPC or browser profile.
import { WebContentsView, session, shell, clipboard, Menu } from 'electron'
import { randomUUID } from 'node:crypto'
import { address, boundedRect, cleanTitle, webSearch, safeAgentUrl } from './policy.js'
import { readFreesound, sampleLinks, sourcePage } from './freesound.js'
import { createDownloads } from './downloads.js'
import { createWebConnect } from './connect.js'

function valid(raw) {
  try {
    return safeAgentUrl(raw)
  } catch {
    return ''
  }
}
function allowRequest({ url, resourceType }) {
  if (resourceType === 'mainFrame') return !!valid(url)
  if (url === 'about:blank' || url === 'about:srcdoc' || url.startsWith('data:')) return true
  try {
    const u = new URL(url)
    if (u.username || u.password || !['https:', 'blob:', 'wss:'].includes(u.protocol)) return false
    return !!valid(u.origin.replace(/^wss:/, 'https:') + '/')
  } catch {
    return false
  }
}
function secure(ses) {
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)
  ses.setDevicePermissionHandler(() => false)
  ses.setDisplayMediaRequestHandler((_req, cb) => cb({}))
  ses.webRequest.onBeforeRequest((req, cb) => cb({ cancel: !allowRequest(req) }))
}

// Fixed read-only extraction in a separate JavaScript world. Never send page
// HTML, form contents, raw hrefs, cookies, images or page scripts to an agent.
const readLinks = `(()=>{
 const out=[],seen=new Set(),anchors=document.links
 for(let i=0;i<Math.min(anchors.length,1800)&&out.length<20;i++){
   const a=anchors[i]
   if(a.tagName!=="A"||a.closest('[hidden],[inert],[aria-hidden=true],[contenteditable]')||a.href.length>2048||seen.has(a.href))continue
   const r=a.getBoundingClientRect()
   if(r.height<3||r.width<3||r.bottom<1||r.right<1||r.top>=innerHeight||r.left>=innerWidth)continue
   const visible=document.elementFromPoint((Math.max(0,r.left)+Math.min(innerWidth,r.right))/2,(Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2)
   if(!visible||!a.contains(visible)||!a.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))continue
   const text=a.innerText.trim().slice(0,128)
   if(!text)continue
   seen.add(a.href);out.push({text,url:a.href})
 }
 return out
})()`
async function isolated(wc, code) {
  let timer
  try {
    return await Promise.race([
      wc.executeJavaScriptInIsolatedWorld(1003, [{ code }]),
      new Promise((_, fail) => {
        timer = setTimeout(() => fail(Error('Web page did not respond.')), 2300)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

export function createBrowserHost({
  window: win,
  send,
  documents,
  downloadRoot,
  extension,
  parse,
  audioExt,
  fixture,
}) {
  const entries = new Map()
  let active,
    incoming,
    closed = false
  const connection = createWebConnect({
    receive(url) {
      if (closed || win.isDestroyed() || incoming) throw Error('Review the pending tab in cure8daw first.')
      incoming = { url: safeAgentUrl(url), key: randomUUID() }
      send('web', { incoming })
    },
  })
  function current(w) {
    return !closed && entries.get(w.id) === w
  }
  function live(w) {
    return w?.view?.webContents && !w.view.webContents.isDestroyed() ? w.view.webContents : null
  }
  function state(w) {
    const wc = live(w)
    return {
      id: w.id,
      url: w.url,
      address: w.pending || w.url,
      title: w.title,
      busy: w.busy,
      error: w.error,
      back: !!wc?.navigationHistory.canGoBack(),
      forward: !!wc?.navigationHistory.canGoForward(),
      audible: w.audible,
      sharing: w.sharing,
      page: w.page,
      popup: w.popup,
      links: w.sharing ? w.links.map(({ key, text, host, kind }) => ({ key, text, host, kind })) : [],
      files: w.files.list(w.id),
    }
  }
  function emit(w, message) {
    if (current(w)) send('web', { state: state(w), message })
  }
  function focusEditor() {
    if (!win.isDestroyed()) win.webContents.focus()
  }
  function position(w, rect) {
    const view = w?.view,
      wc = live(w)
    if (!wc) return
    const bounds =
      rect && active === w && !w.error && !win.isDestroyed() ? boundedRect(rect, win.getContentSize()) : null
    if (bounds) {
      view.setBounds(bounds)
      view.setVisible(true)
    } else {
      if (wc.isFocused()) focusEditor()
      view.setVisible(false)
    }
    wc.setAudioMuted(!bounds || !w.audible)
  }
  function resetPage(w) {
    clearTimeout(w.snap)
    w.page = randomUUID()
    w.links = []
    w.popup = null
    w.readVersion++
  }
  async function visibleLinks(w) {
    const wc = live(w),
      page = w.page
    if (!wc || !w.sharing || w.busy || w.error || active !== w || !w.url) return []
    const source = sourcePage(w.url)
    const rows = await isolated(wc, source ? readFreesound : readLinks)
    if (
      !current(w) ||
      !w.sharing ||
      !Array.isArray(rows) ||
      page !== w.page ||
      active !== w ||
      wc !== live(w)
    )
      return []
    if (source) return sampleLinks(w.url, rows)
    return rows.flatMap(({ url, text }) => {
      const target = valid(url),
        name = cleanTitle(text, 100)
      return target && name ? [{ text: name, host: new URL(target).hostname, url: target }] : []
    })
  }
  function refresh(w, delay = 150) {
    clearTimeout(w.snap)
    if (!w.sharing || !current(w) || w.busy || w.error || active !== w) return
    const version = ++w.readVersion
    w.snap = setTimeout(async () => {
      const found = await visibleLinks(w).catch(() => [])
      if (version !== w.readVersion || !w.sharing || !current(w)) return
      w.links = found.map((link) => {
        const prev = w.links.find((e) => e.url === link.url && e.text === link.text)
        return { ...link, key: prev?.key || randomUUID() }
      })
      emit(w)
    }, delay)
  }
  function dropView(w) {
    clearTimeout(w.timer)
    clearTimeout(w.titleTimer)
    w.titleTimer = null
    resetPage(w)
    const wc = live(w)
    if (w.view && !win.isDestroyed()) win.contentView.removeChildView(w.view)
    w.view = null
    if (wc) wc.close({ waitForBeforeUnload: false })
  }
  function suspended(w, message) {
    w.error = message
    w.busy = false
    w.pending = ''
    dropView(w)
    emit(w)
  }
  function create(id) {
    const ses = session.fromPartition('cure8-web-' + randomUUID(), { cache: false })
    secure(ses)
    fixture?.install(ses)
    const w = {
      id,
      ses,
      links: [],
      page: randomUUID(),
      title: '',
      url: '',
      pending: '',
      error: '',
      busy: false,
      sharing: false,
      audible: false,
      readVersion: 0,
    }
    w.files = createDownloads({
      session: ses,
      owner: (wc) => (wc && active === w && wc === live(w) ? w.id : undefined),
      root: downloadRoot,
      notify: (_id, message) => emit(w, message),
      documents,
      parse,
      audioExt,
    })
    entries.set(id, w)
    return w
  }
  function ensureView(w) {
    if (live(w)) return live(w)
    // Bound the number of renderer processes. Discarded pages require an
    // explicit reload and never replace a DAW tab or interrupt a download.
    const views = [...entries.values()].filter(live).sort((a, b) => a.used - b.used)
    if (views.length >= 4) {
      const idle = views.find(
        (i) => i !== active && !i.files.list(i.id).some((d) => d.status === 'downloading'),
      )
      if (!idle) throw Error('Wait for another web download to finish first.')
      suspended(idle, 'This inactive page was suspended to save memory. Reload to resume.')
    }
    const view = new WebContentsView({
      webPreferences: {
        session: w.ses,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInWorker: false,
        nodeIntegrationInSubFrames: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        navigateOnDragDrop: false,
        devTools: false,
        plugins: false,
        backgroundThrottling: !fixture,
        disableDialogs: true,
        safeDialogs: true,
        autoplayPolicy: 'user-gesture-required',
        spellcheck: false,
        disableBlinkFeatures: 'FileSystemAccess',
      },
    })
    w.view = view
    const wc = view.webContents
    win.contentView.addChildView(view)
    view.setVisible(false)
    view.setBackgroundColor('#171816')
    wc.setAudioMuted(true)
    wc.setVisualZoomLevelLimits(1, 1).catch(() => {})
    const validView = () => current(w) && wc === live(w)
    wc.setWindowOpenHandler(({ url }) => {
      if (validView() && active === w) {
        const target = valid(url)
        if (target) w.popup = { key: randomUUID(), url: target }
        emit(w, target ? undefined : 'This type of pop-up is blocked.')
      }
      return { action: 'deny' }
    })
    wc.on('will-attach-webview', (event) => event.preventDefault())
    // Allow explicit downloads from sites with inline media players. This goes
    // through the same project-scoped will-download checks as a regular click.
    wc.on('context-menu', (event, params) => {
      event.preventDefault()
      if (!validView() || active !== w || !view.getVisible()) return
      const page = w.page,
        link = valid(params.linkURL),
        media = params.mediaType === 'audio' ? valid(params.srcURL) : ''
      const url = media || link
      const stillHere = () => validView() && w === active && page === w.page && view.getVisible()
      const items = []
      if (link)
        items.push({
          label: 'Open link here',
          click: () => {
            if (stillHere()) navigate(w, link)
          },
        })
      if (url)
        items.push({
          label: 'Download audio or MIDI',
          click: () => {
            if (stillHere()) wc.downloadURL(url)
          },
        })
      if (params.selectionText)
        items.push({
          label: 'Copy',
          click: () => {
            if (stillHere()) wc.copy()
          },
        })
      if (params.isEditable)
        items.push({
          label: 'Paste',
          click: () => {
            if (stillHere()) wc.paste()
          },
        })
      if (items.length) Menu.buildFromTemplate(items).popup({ window: win })
    })
    wc.on('will-prevent-unload', (event) => event.preventDefault())
    wc.on('login', (event, _details, _auth, callback) => {
      event.preventDefault()
      callback()
    })
    wc.on('select-bluetooth-device', (e, _list, cb) => {
      e.preventDefault()
      cb('')
    })
    const guard = (e) => {
      if (!validView() || !(e.isMainFrame ? valid(e.url) : allowRequest({ url: e.url }))) {
        e.preventDefault()
        if (validView() && e.isMainFrame) emit(w, 'Only public HTTPS links can open here.')
      }
    }
    wc.on('will-frame-navigate', guard)
    wc.on('will-redirect', guard)
    wc.on('before-input-event', (e, input) => {
      if (input.type !== 'keyDown' || !validView() || active !== w) return
      const key = input.key.toLowerCase()
      const op = input.control
        ? { k: 'find', l: 'address', w: 'hide', tab: input.shift ? 'prev' : 'next', r: 'reload' }[key]
        : key === 'escape'
          ? 'return'
          : null
      if (op) {
        e.preventDefault()
        if (!input.isAutoRepeat) {
          focusEditor()
          send('web', { shortcut: op, id: w.id })
        }
      }
    })
    wc.on('did-start-navigation', (e) => {
      if (!validView() || !e.isMainFrame) return
      resetPage(w)
      w.error = ''
      w.pending = valid(e.url)
      if (!e.isSameDocument) {
        w.busy = true
        clearTimeout(w.timer)
        w.timer = setTimeout(() => {
          if (!validView() || !w.busy) return
          wc.stop()
          w.busy = false
          w.error = 'This page took too long to respond. Try reloading.'
          position(w, null)
          emit(w)
        }, 30000)
      }
      emit(w)
    })
    function committed(url) {
      if (!validView()) return
      const next = valid(url)
      if (!next) return
      w.url = next
      w.title = cleanTitle(wc.getTitle())
      w.error = ''
      w.pending = ''
      position(w, w.rect)
      emit(w)
      refresh(w)
    }
    wc.on('did-navigate', (_e, url) => committed(url))
    wc.on('did-navigate-in-page', (_e, url, main) => {
      if (main) committed(url)
    })
    wc.on('did-stop-loading', () => {
      if (!validView()) return
      clearTimeout(w.timer)
      w.busy = false
      if (!w.error) w.pending = ''
      emit(w)
      refresh(w)
    })
    wc.on('page-title-updated', (_e, title) => {
      if (!validView()) return
      w.title = cleanTitle(title)
      if (!w.titleTimer)
        w.titleTimer = setTimeout(() => {
          w.titleTimer = null
          if (validView()) emit(w)
        }, 150)
    })
    wc.on('did-fail-load', (_e, code, _reason, url, main) => {
      if (!main || !validView() || code === -3) return
      clearTimeout(w.timer)
      w.error = 'This site could not load (' + code + '). Check the address or try again.'
      w.pending = valid(url)
      w.busy = false
      position(w, null)
      emit(w)
    })
    wc.on('render-process-gone', () => {
      if (validView()) suspended(w, 'The page stopped responding. Reload it to continue.')
    })
    wc.on('unresponsive', () => {
      if (validView()) suspended(w, 'This web page stopped responding. Reload to try again.')
    })
    return wc
  }
  function navigate(w, url) {
    const dest = safeAgentUrl(url)
    const wc = ensureView(w)
    w.error = ''
    w.pending = dest
    w.busy = true
    resetPage(w)
    emit(w)
    wc.loadURL(dest).catch((err) => {
      if (
        live(w) !== wc ||
        !current(w) ||
        w.pending !== dest ||
        err.errno === -3 ||
        err.code === 'ERR_ABORTED'
      )
        return
      w.error = 'Unable to open this page. Check the address and your connection.'
      w.busy = false
      position(w, null)
      emit(w)
    })
  }
  function activate(w) {
    if (active === w) return
    if (active) {
      active.rect = null
      position(active, null)
      clearTimeout(active.snap)
      active.readVersion++
    }
    active = w
    if (w) {
      w.used = Date.now()
      refresh(w)
    }
  }
  function closeTab(id) {
    const w = entries.get(id)
    if (!w) return
    if (active === w) activate(null)
    entries.delete(id)
    w.files.closeTab(id)
    dropView(w)
    w.files.dispose()
    w.ses.clearStorageData().catch(() => {})
    w.ses.closeAllConnections().catch(() => {})
  }
  async function handle(op, id, x = {}) {
    if (closed) throw Error('Browser is closed.')
    // Delayed geometry and blur notifications are harmless after tab close.
    if (op !== 'layout' && op !== 'hide') documents.get(id)
    if (op === 'show') {
      const w = entries.get(id) || create(id)
      activate(w)
      return state(w)
    }
    if (op === 'hide') {
      if (active?.id === id) activate(null)
      return
    }
    if (op === 'layout') {
      if (active?.id === id) {
        active.rect = x.rect
        position(active, x.rect)
      }
      return
    }
    if (op === 'decline') {
      if (incoming?.key === x.key) incoming = null
      return
    }
    const w = entries.get(id)
    if (!w || w !== active) throw Error('Open this project’s web panel first.')
    const wc = live(w)
    if (x.page != null && x.page !== w.page) throw Error('Browser state changed. Request this action again.')
    if (op === 'connection') return connection.status()
    if (op === 'folder') return shell.openPath(extension)
    if (op === 'pair') {
      const { token } = await connection.start()
      clipboard.writeText(token)
      return connection.status()
    }
    if (op === 'unpair') {
      incoming = null
      await connection.stop()
      return connection.status()
    }
    if (op === 'incoming') {
      if (!incoming || incoming.key !== x.key) throw Error('This handoff has expired.')
      const url = incoming.url
      incoming = null
      navigate(w, url)
    } else if (op === 'share') {
      w.sharing = x.on === true
      w.readVersion++
      w.links = []
      refresh(w, 0)
    } else if (op === 'reset') {
      dropView(w)
      Object.assign(w, {
        url: '',
        pending: '',
        busy: false,
        title: '',
        error: '',
        audible: false,
        sharing: false,
      })
    } else if (op === 'sound') {
      w.audible = x.on === true
      position(w, w.rect)
    } else if (op === 'external') {
      const url = safeAgentUrl(w.pending || w.url)
      if (x.url !== url) throw Error('This page changed. Try again.')
      await shell.openExternal(url)
    } else if (op === 'popup') {
      if (!w.popup || w.popup.key !== x.key) throw Error('Link expired.')
      const url = w.popup.url
      w.popup = null
      if (x.allow) navigate(w, url)
    } else if (op === 'go') navigate(w, address(x.text))
    else if (op === 'search') navigate(w, webSearch(x.query, x.provider))
    else if (op === 'navigate') navigate(w, x.url)
    else if (op === 'refresh') refresh(w, 10)
    else if (op === 'file') return w.files.importFile(w.id, x.id)
    else if (op === 'analyze') return w.files.preview(w.id, x.id)
    else if (op === 'reveal') return w.files.reveal(w.id, x.id)
    else if (op === 'cancel') return w.files.cancel(w.id, x.id)
    else if (op === 'reload') {
      if (w.error || !wc) navigate(w, w.pending || w.url)
      else wc.reload()
    } else if (op === 'stop') {
      wc?.stop()
      w.pending = ''
      w.busy = false
    } else if (op === 'back' || op === 'forward') {
      const nav = wc?.navigationHistory
      if (op === 'back' && nav?.canGoBack()) nav.goBack()
      else if (op === 'forward' && nav?.canGoForward()) nav.goForward()
      else throw Error('No page in that direction.')
    } else if (op === 'scroll') {
      if (!wc || !Number.isInteger(x.pages) || !x.pages || Math.abs(x.pages) > 5)
        throw Error('Choose a page first.')
      await isolated(wc, 'window.scrollBy(0,Math.round(innerHeight*0.84)*(' + x.pages + '));void 0')
      refresh(w, 300)
    } else if (op === 'follow' || op === 'download') {
      const item = w.links.find((link) => link.key === x.key)
      if (!item || !w.sharing) throw Error('Share visible links and refresh the page list first.')
      const visible = await visibleLinks(w)
      if (
        !visible.some((v) => v.url === item.url && v.text === item.text) ||
        active !== w ||
        !w.sharing ||
        w.page !== x.page
      )
        throw Error('The requested link changed. Review the page again.')
      if (item.kind === 'sample' && op !== 'download')
        throw Error('Choose Download to save this CC0 preview.')
      if (item.kind === 'result' && op !== 'follow')
        throw Error('Open the sound first to confirm its license and file.')
      if (op === 'download') {
        if (item.kind === 'sample') w.files.expectSample(item)
        wc.downloadURL(item.url)
      } else navigate(w, item.url)
    } else throw Error('Unknown web action.')
    emit(w)
    return state(w)
  }
  function dispose() {
    if (closed) return
    closed = true
    void connection.stop().catch(() => {})
    for (const id of entries.keys()) closeTab(id)
  }
  return {
    handle,
    closeTab,
    dispose,
    ...(fixture?.testPair
      ? {
          testPair: async (url) =>
            fixture.testPair({ url, token: (await connection.start()).token, extension }),
        }
      : {}),
    inspect: () => active && { wc: live(active), view: active.view, state: state(active) },
  }
}
