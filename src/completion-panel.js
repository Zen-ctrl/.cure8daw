import {
  completionContext,
  checkedSuggestion,
  commitSuggestion,
  learnStyle,
  readStyle,
  propose,
} from './completion.js'
import { starterProject, starters } from './completion-starters.js'
import { keys } from './music.js'

let mounted
export function mountSuggestions(s, grid) {
  mounted?.(s, grid)
}
const key = 'cure8.suggestions.v1'
const safe = (text) => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const clipOf = (s) => s.p.tracks[s.t]?.clips[s.c]
const modes = ['auto', 'melody', 'harmony']
const cmd = (op, label, title = label) =>
  `<button type="button" data-do="completion:${op}" title="${title}" aria-label="${label.length === 1 ? title : label}">${label}</button>`
const dialog = () => document.querySelector('#dialog')
function defaults() {
  return { enabled: true, style: null, mode: 'auto' }
}
function read() {
  const options = defaults()
  try {
    const raw = JSON.parse(localStorage.getItem(key))
    if (raw) {
      options.enabled = raw.enabled !== false
      options.style = readStyle(raw.style)
      if (modes.includes(raw.mode)) options.mode = raw.mode
    }
  } catch {}
  return options
}

export function setupCompletion({
  state,
  workspace,
  edit,
  redraw,
  modal,
  toast,
  fail,
  ready,
  open,
  create,
  ask,
}) {
  let options = read(),
    pending,
    waiting,
    bar,
    grid,
    timer,
    variant = 0,
    epoch = 0
  const initial = new WeakMap(),
    tickets = new WeakMap(),
    sessions = new WeakMap()
  function save() {
    clearTimeout(timer)
    epoch++
    pending = null
    try {
      localStorage.setItem(key, JSON.stringify(options))
    } catch {
      toast('Suggestions will only be remembered for this session.')
    }
    paint()
  }
  function reset() {
    options = defaults()
    save()
  }
  function context(required = false) {
    const s = state(),
      c = clipOf(s)
    try {
      const ctx = completionContext(s, options.style, options.mode)
      // Retain only local identity checks. A suggestion response can never
      // choose a target clip, synthesize actions or replace a different phrase.
      tickets.set(ctx, {
        s,
        c,
        revision: s.revision,
        notes: c.notes,
        grid: s.grid,
        snap: s.snap,
        epoch,
        window: { start: ctx.start, end: ctx.end },
      })
      return ctx
    } catch (err) {
      if (required) throw err
      return null
    }
  }
  const fresh = (ctx) => {
    const tag = tickets.get(ctx),
      s = state()
    return (
      tag &&
      s === tag.s &&
      tag.epoch === epoch &&
      tag.revision === s.revision &&
      tag.c === clipOf(s) &&
      tag.notes === tag.c.notes &&
      s.grid === tag.grid &&
      s.snap === tag.snap &&
      !s.record
    )
  }
  function paint(reveal = false) {
    if (!bar?.isConnected || !grid?.isConnected) return
    const s = state(),
      c = clipOf(s)
    if (pending && !fresh(pending.ctx)) pending = null
    grid.querySelector('.suggestLayer')?.remove()
    grid.style.width = grid.dataset.noteWidth
    if (!pending) {
      bar.innerHTML =
        cmd('suggest', waiting ? 'Working…' : 'Suggest', 'Suggest the next phrase') +
        cmd('settings', '⌄', 'Note suggestions')
      if (waiting) bar.firstElementChild.disabled = true
      return
    }
    const { notes, source } = pending
    bar.innerHTML =
      `<span role="status" title="${source}">${source === 'Model suggestion' ? 'Model suggestion' : 'Add notes?'}</span>` +
      cmd('accept', 'Accept', 'Add these notes as one edit') +
      cmd('another', '↻', 'Another') +
      cmd('dismiss', '×', 'Dismiss') +
      cmd('settings', '⌄', 'Note suggestions')
    const layer = document.createElement('div')
    layer.className = 'suggestLayer'
    layer.setAttribute('aria-hidden', 'true')
    const px = s.rpx,
      h = s.nh
    const end = Math.max(...notes.map((n) => n.start + n.duration))
    if (end > c.duration)
      grid.style.width = Math.max(parseFloat(grid.dataset.noteWidth), 47 + px * end) + 'px'
    layer.innerHTML = notes
      .map(
        (n) =>
          `<i style="left:${47 + n.start * px}px;top:${(127 - n.pitch) * h + 1}px;width:${Math.max(3, n.duration * px - 1)}px;height:${h - 2}px"></i>`,
      )
      .join('')
    grid.append(layer)
    const box = grid.parentElement
    const x = 47 + notes[0].start * px,
      y = (127 - notes[0].pitch) * h
    if (reveal) {
      if (x < box.scrollLeft + 47 || x + 36 > box.scrollLeft + box.clientWidth)
        box.scrollLeft = x - box.clientWidth * 0.35
      if (y < box.scrollTop || y + h > box.scrollTop + box.clientHeight)
        box.scrollTop = y - box.clientHeight * 0.5
      bar.parentElement.scrollLeft = 0
    }
  }
  function offer(notes, ctx, source = 'Model suggestion', reveal = true) {
    if (!fresh(ctx)) throw Error('The clip changed. Ask for another phrase.')
    const s = state()
    const clean = checkedSuggestion(s, tickets.get(ctx).window, notes)
    clearTimeout(timer)
    pending = { ctx, notes: clean, source: source === 'Model suggestion' ? source : 'Local suggestion' }
    if (reveal && (!grid?.isConnected || document.body.classList.contains('fold'))) {
      s.tab = 'Clip'
      document.body.classList.remove('fold')
      redraw(true)
    }
    paint(reveal)
    return clean.length
  }
  function suggest(reveal = true) {
    const ctx = context(true)
    const s = state()
    // Recompute at most once per revision, after the idle delay. These
    // project statistics are never persisted or included in model requests.
    if (!ctx.style && sessions.get(s)?.revision !== s.revision) {
      let style
      try {
        style = learnStyle([s.p])
      } catch {}
      sessions.set(s, { revision: s.revision, style })
    }
    const local = { ...ctx, style: ctx.style || sessions.get(s)?.style }
    return offer(propose(local, variant), ctx, 'Local suggestion', reveal)
  }
  mounted = (s, area) => {
    if (state() !== s || s.tab === 'Score' || s.record) return
    const c = clipOf(s)
    if (!c || s.p.tracks[s.t].instrument === 'audio') return
    clearTimeout(timer)
    grid = area
    grid.dataset.noteWidth = area.style.width
    bar = document.createElement('div')
    bar.id = 'suggestBar'
    document.querySelector('#roll .toolrow [data-do="quantize"]').before(bar)
    paint()
    const old = initial.get(c)
    if (old?.revision === s.revision) return
    initial.set(c, { revision: s.revision, notes: c.notes })
    if (
      !options.enabled ||
      !old ||
      old.notes === c.notes ||
      pending ||
      waiting ||
      c.notes.length < 2 ||
      c.notes.length > 65536
    )
      return
    timer = setTimeout(() => {
      if (!ready() || !area.isConnected || state() !== s || clipOf(s) !== c || s.record || pending || waiting)
        return
      variant = 0
      try {
        suggest(false)
      } catch {} // A full clip or a collision is a normal stopping point.
    }, 550)
  }
  function settings() {
    const style = options.style
    const tabs = workspace.tabs.slice()
    modal(
      'Note suggestions',
      `<section class="sgPanel" id="suggestSettings">
  <div class="sgLine"><label><input id="sgAuto" type="checkbox" ${options.enabled ? 'checked' : ''}> Suggest as I write</label>
   <select id="sgMode" aria-label="Suggestion mode">${modes.map((v) => `<option value="${v}" ${v === options.mode ? 'selected' : ''}>${v[0].toUpperCase() + v.slice(1)}</option>`).join('')}</select></div>
  <p>Faded notes follow your phrasing. Accept adds them in one undoable edit. Drum tracks always use the kit.</p>
  <div class="sgLine">${cmd('suggest', 'Suggest') + cmd('genres', 'Genre starters') + (ask ? cmd('ai', 'Ask model') : '')}</div>
  ${ask ? '<p>' + (window.studio?.browser ? 'Ask model prepares a request you can copy. Nothing is sent automatically.' : 'Ask model shares recent notes, timing and saved style statistics with your connected model.') + '</p>' : ''}
  <h3>Learn my style</h3>
  <p>Open a project in a tab, then select it here. Only statistics about notes, timing and drums are saved locally. Learning again replaces your saved style.</p>
  <div id="sgTabs">${tabs.map(({ state: tab }, i) => `<label><input type="checkbox" value="${i}" ${tab === state() ? 'checked' : ''}><span class="cut" translate="no">${safe(tab.p.name)}</span><span class="push"></span>${tab.p.bpm} BPM</label>`).join('')}</div>
  <div class="sgLine">${cmd('open', 'Open project')}<button class="primary" id="sgLearn">Learn from selected tabs</button></div>
  ${style ? `<div class="sgLine"><span>${style.projects} ${style.projects === 1 ? 'project' : 'projects'} · ${style.notes} ${style.notes === 1 ? 'note' : 'notes'}</span><button id="sgForget">Forget style</button></div>` : ''}
  <p id="sgError" role="status"></p></section>`,
    )
    const root = dialog().querySelector('#suggestSettings')
    root.querySelector('#sgAuto').onchange = (e) => {
      options.enabled = e.target.checked
      save()
    }
    root.querySelector('#sgMode').onchange = (e) => {
      options.mode = e.target.value
      save()
    }
    root.querySelector('#sgLearn').onclick = () => {
      try {
        const projects = Array.from(
          root.querySelectorAll('#sgTabs input:checked'),
          (input) => tabs[+input.value].state.p,
        )
        options.style = learnStyle(projects)
        save()
        settings()
        toast('Style updated')
      } catch (e) {
        root.querySelector('#sgError').textContent = e.message
      }
    }
    const forget = root.querySelector('#sgForget')
    if (forget)
      forget.onclick = () => {
        options.style = null
        save()
        settings()
      }
  }
  function genres() {
    modal(
      'Genre starters',
      `<section class="sgPanel" id="sgGenres">
    <p>Choose a starting point. Your current project stays open.</p>
    <div id="sgList">${starters.map((item, i) => `<button data-starter="${i}"><b>${item.name}</b><span>${item.bpm} BPM</span></button>`).join('')}</div>
    <div class="sgLine"><label for="sgBpm">Tempo</label><input id="sgBpm" type="number" min="20" max="999" step="0.1">
    <span id="sgKey"></span><span class="push"></span><label><input id="sgBacking" type="checkbox" checked> Include a backing loop</label></div>
    <p id="sgTip"></p>
    <div class="sgLine">${cmd('settings', 'Note suggestions')}<button class="primary" id="sgCreate">Start in a new tab</button></div>
    </section>`,
    )
    const root = dialog().querySelector('#sgGenres'),
      bpm = root.querySelector('#sgBpm')
    let index
    const all = root.querySelectorAll('[data-starter]')
    for (const b of all)
      b.onclick = () => {
        index = +b.dataset.starter
        for (const other of all) other.setAttribute('aria-pressed', String(other === b))
        const item = starters[index]
        bpm.value = item.bpm
        root.querySelector('#sgKey').textContent = keys[item.root] + ' ' + item.scale
        root.querySelector('#sgTip').textContent = item.tip
      }
    all[0].click()
    root.querySelector('#sgCreate').onclick = async () => {
      try {
        const p = starterProject(index, +bpm.value, root.querySelector('#sgBacking').checked)
        dialog().close()
        await create(p)
      } catch (e) {
        fail(e)
      }
    }
  }
  async function action(op) {
    if (op === 'settings' || !op) return settings()
    if (op === 'genres') return genres()
    if (op === 'open') return open()
    if (op === 'dismiss') {
      pending = null
      paint()
      return
    }
    if (op === 'accept') {
      if (!ready() || !pending || !fresh(pending.ctx)) throw Error('Select a fresh suggestion first.')
      const s = state(),
        c = clipOf(s),
        list = pending.notes
      pending = null
      initial.delete(c)
      edit('Accept suggestion', () => commitSuggestion(s, list))
      document.querySelector('#rollGrid')?.revealNote(s.n)
      return
    }
    if (op === 'ai') {
      if (!ask || waiting) throw Error('Connect a model or wait for the current suggestion.')
      const ctx = context(true)
      clearTimeout(timer)
      pending = null
      waiting = ctx
      paint()
      try {
        const notes = await ask(ctx)
        if (notes) offer(notes, ctx)
      } finally {
        waiting = null
        paint()
      }
      return
    }
    if (op === 'suggest' || op === 'another') {
      variant = op === 'another' ? variant + 1 : 0
      suggest()
    }
  }
  return { action, context: () => context(), offer, reset }
}
