import { parts, autoPart, scoreSource, writtenKey } from './notation.js'
import { clamp, spell } from './music.js'
import { audio } from './sound.js'
import { $, btn, opts, escape as esc } from './views.js'
import { bindStaff, editorTools, updateLength } from './score-editor.js'
import { nearestHead } from './score-entry.js'
export { connectScoreEditor } from './score-editor.js'
let request = 0,
  layout = null
const voices = new WeakMap()
const scrollPositions = new WeakMap()
export const scoreSettings = () => ({
  scope: 'clip',
  grid: 16,
  size: 4,
  page: 0,
  tuning: 'standard',
  capo: 0,
  zoom: 1,
  split: true,
  follow: true,
  groupRests: true,
  write: false,
  length: 1,
  accidental: 'key',
})
export function copyScoreParts(src, dest) {
  src.tracks.forEach((t, i) => {
    if (voices.has(t)) voices.set(dest.tracks[i], voices.get(t))
  })
}
export function setPart(s, value) {
  const t = s.p.tracks[s.t]
  if (t && Object.hasOwn(parts, value)) voices.set(t, value)
}
export function getPart(s) {
  const t = s.p.tracks[s.t],
    part = voices.get(t) || 'auto'
  return part === 'auto' ? autoPart(t) : part
}
const tabs = (part) => part === 'guitar' || part === 'bassTab'
export function invalidateScore() {
  request++
  if (layout?.svg.isConnected) {
    const { cfg, paper, view, svg } = layout
    scrollPositions.set(cfg, {
      view,
      left: paper.scrollLeft,
      top: paper.scrollTop,
      focused: document.activeElement === svg,
    })
  }
  layout = null
}
function previewHit(s, e) {
  const l = layout
  if (!l || s.liveTake) return
  const box = l.svg.getBoundingClientRect()
  const x = (e.clientX - box.left) / l.scale,
    y = (e.clientY - box.top) / l.scale
  const head = nearestHead(l, { x, y })
  let closest = head?.hit,
    dist = Infinity
  for (const h of head ? [] : l.hits) {
    const d = Math.abs(h.x - x) + 0.17 * Math.abs(y - h.y)
    if (d < dist) {
      dist = d
      closest = h
    }
  }
  if (!closest || (!head && Math.abs(closest.x - x) > 32)) return
  const at = closest.beat + l.source.start
  if (audio.backward) {
    if (at <= 0) audio.stop(true)
    else
      audio.playBackward(s.p, at).catch((e) => {
        audio.stop()
        console.warn(e.message)
      })
  } else if (audio.playing) audio.play(s.p, at)
  else {
    audio.beat = at
    audio.listen(
      s.p.tracks[s.t],
      closest.notes.map((n) => n.pitch),
      0.65,
      0.38,
    )
  }
  if (s.score.scope === 'clip') {
    s.n = head?.index ?? closest.notes[0].index
    for (const h of l.heads) h.node?.classList.toggle('picked', h.index === s.n)
    document.querySelectorAll('.note.sel').forEach((n) => n.classList.remove('sel'))
    $('#rollGrid')?.revealNote?.(s.n)
    const n = $(`.note[data-n="${s.n}"]:not(.ghost)`)
    if (n) {
      n.classList.add('sel')
      n.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }
  syncScore(s, at)
}
export async function paintScore(s) {
  const target = $('#notation'),
    id = ++request
  if (!target || s.tab !== 'Score') return
  const cfg = s.score,
    source = scoreSource(s),
    part = getPart(s)
  const paper = target.querySelector('.musicPaper')
  if (!paper || !source) return
  const total = Math.max(1, Math.ceil(source.duration / 4))
  cfg.page = clamp(cfg.page, 0, Math.floor((total - 1) / cfg.size))
  const first = cfg.page * cfg.size,
    count = Math.min(cfg.size, total - first)
  const page = $('#pageCount')
  page.textContent = first + 1 + (count > 1 ? ' – ' + (first + count) : '') + ' / ' + total
  $('#scorePrev').disabled = !first
  $('#scoreNext').disabled = first + count >= total
  const staff = document.createElement('div')
  staff.className = 'musicSystem'
  try {
    const renderer = await import('./engrave.js')
    await renderer.fonts
    if (request !== id || !target.isConnected) return
    const chart = renderer.drawSheet(
      staff,
      s,
      source,
      part,
      first,
      count,
      Math.max(300, paper.clientWidth - 4),
      Math.max(108, paper.clientHeight - 2),
    )
    const svg = staff.querySelector('svg')
    const view = [s.t, s.c, cfg.scope, cfg.page, cfg.size, part].join('/')
    layout = { ...chart, svg, source, first, count, cfg, paper, view }
    const cursor = document.createElement('div')
    cursor.className = 'scoreCursor'
    cursor.hidden = true
    staff.append(cursor)
    bindStaff(s, layout, (e) => previewHit(s, e))
    paper.replaceChildren(staff)
    const old = scrollPositions.get(cfg)
    scrollPositions.delete(cfg)
    if (old?.view === view) {
      paper.scrollTo(old.left, old.top)
      if (cfg.write && old.focused) svg.focus({ preventScroll: true })
    }
    const warn = $('#scoreWarnings')
    if (warn) {
      warn.hidden = !chart.warnings.length
      warn.title = chart.warnings.join('\n')
      warn.textContent = chart.warnings.length === 1 ? '1 tip' : chart.warnings.length + ' tips'
      warn.onclick = () => {
        const d = $('#dialog')
        d.innerHTML =
          '<div class="row"><h2>Part notes</h2><div class="push"></div>' +
          btn('dismiss', 'X', 'Close') +
          '</div>' +
          chart.warnings.map((w) => '<p>' + esc(w) + '</p>').join('')
        d.showModal()
      }
    }
    syncScore(s, audio.now())
  } catch (e) {
    if (id !== request) return
    layout = null
    paper.textContent = 'Unable to engrave these measures. ' + e.message
    console.error('Engraving error', e.stack)
  }
}
export function mountScore(s, holder) {
  const t = s.p.tracks[s.t],
    cfg = s.score,
    part = getPart(s),
    key = writtenKey(s.p, part)
  const midi = !!t && t.clips.some((c) => !c.offline && !c.audioId)
  const hasClip = t?.clips[s.c] && !t.clips[s.c].audioId && !t.clips[s.c].offline
  const available = !!s.liveTake || (midi && (cfg.scope === 'track' || hasClip))
  const identity =
    part === 'kit'
      ? 'GM · × hats / cymbals · C5 snare · F4 kick'
      : tabs(part)
        ? (part === 'guitar' ? (cfg.tuning === 'dropD' ? 'D A D G B E' : 'E A D G B E') : 'E A D G') +
          ' · sounds one octave lower'
        : spell(key, key.root) +
          ' ' +
          key.scale.toLowerCase() +
          (key.shift ? ' · written +' + key.shift + ' st' : ' · concert')
  holder.id = 'notation'
  holder.innerHTML = `<div class="row scoretools">
 <select id="scorePart" title="Instrument notation">${opts({ ...parts, auto: 'Auto · ' + parts[autoPart(t)].split(' · ')[0] }, voices.get(t) || 'auto')}</select>
 <select id="scoreScope" title="Show selected clip or every clip on this track">${opts({ clip: 'Clip', track: 'Track' }, cfg.scope)}</select>
 ${editorTools(s, part)}
 ${part === 'guitar' ? `<select id="scoreTuning" title="String tuning">${opts({ standard: 'Standard', dropD: 'Drop D' }, cfg.tuning)}</select>` : ''}
 ${
   tabs(part)
     ? `<select id="scoreCapo" title="Capo">${opts(
         Array.from({ length: 13 }, (_, i) => (i ? 'Capo ' + i : 'No capo')),
         cfg.capo,
       )}</select>`
     : ''
 }
 <select id="scoreGrid" title="Display and writing grid. Existing MIDI timing stays intact.">${opts({ 8: '1/8', 16: '1/16', 32: '1/32' }, cfg.grid)}</select>
 ${btn('scoreGroup', null, 'Join short gate gaps for easier reading. Switch off to show every quantized rest. MIDI stays intact.', 'Group rests', cfg.groupRests ? 'on' : '')}
 <span class="push"></span>
 ${btn('scoreSplit', 'Piano', 'Show piano roll below the score', 'Roll', cfg.split ? 'on' : '')}
 ${btn('scoreFollow', null, 'Turn pages during playback', 'Follow', cfg.follow ? 'on' : '')}
 <select id="scoreSize" title="Measures per page">${opts({ 1: '1 bar', 2: '2 bars', 4: '4 bars', 8: '8 bars' }, cfg.size)}</select>
 <button data-do="scorePrev" id="scorePrev" title="Previous measures">‹</button><span id="pageCount"></span><button data-do="scoreNext" id="scoreNext" title="Next measures">›</button>
 </div>${available ? `<div class="musicPaper"></div>` : `<div class="empty">${midi ? 'Select a MIDI clip or choose Track to see every measure.' : 'Select a MIDI track or draw a new phrase to see notation.'}${btn('newclip', 'Plus', '', 'New MIDI clip')}</div>`}
 <div class="row scorefoot"><strong>${s.liveTake ? 'Recording' : esc(parts[part].split(' · ')[0])}</strong><span class="muted cut">${esc(identity)}</span>
 <span class="push"></span><span id="scoreHint" class="cut"></span><button hidden id="scoreWarnings"></button><span class="muted cut">${s.liveTake ? 'Live MIDI' : esc(cfg.scope === 'clip' && hasClip ? t.clips[s.c].name : t?.name || '')}</span>
 ${btn('scoreSmaller', 'Minus', 'Smaller notation') + btn('scoreLarger', 'Plus', 'Larger notation')}</div>`
  if (available) paintScore(s)
}
export function syncScore(s, at) {
  if (s.tab !== 'Score' || !layout) return
  const { source, svg, first, count, position } = layout
  const beat = at - source.start,
    elapsed = beat >= 0 && beat < source.duration
  const visible = elapsed && beat >= first * 4 && beat < (first + count) * 4
  const cursor = svg.nextElementSibling
  if (!cursor || !svg.isConnected) return
  if (cursor.hidden === visible) cursor.hidden = !visible
  if (!visible) {
    if (elapsed && audio.playing && s.score.follow) {
      const page = Math.floor(beat / (4 * s.score.size))
      if (page !== s.score.page) {
        s.score.page = page
        paintScore(s)
      }
    }
    return
  }
  const x = position(beat)
  const paper = svg.parentElement.parentElement
  if (
    audio.playing &&
    s.score.follow &&
    (x > paper.scrollLeft + paper.clientWidth - 28 || x < paper.scrollLeft)
  )
    paper.scrollLeft = Math.max(0, x - 62)
  cursor.style.transform = 'translateX(' + x + 'px)'
}
export function scoreAction(s, a) {
  const o = s.score
  if (a === 'scorePrev' || a === 'scoreNext') {
    o.page += a === 'scorePrev' ? -1 : 1
    o.follow = false
  } else if (a === 'scoreSplit') o.split = !o.split
  else if (a === 'scoreWrite') o.write = !o.write
  else if (a === 'scoreGroup') o.groupRests = !o.groupRests
  else if (a === 'scoreFollow') {
    o.follow = !o.follow
    if (o.follow) o.page = Math.floor(Math.max(0, audio.now() - (scoreSource(s)?.start || 0)) / (4 * o.size))
  } else if (a === 'scoreSmaller' || a === 'scoreLarger')
    o.zoom = clamp(o.zoom * (a === 'scoreSmaller' ? 0.86 : 1 / 0.86), 0.58, 2.4)
}
export function scoreChange(s, el) {
  const o = s.score,
    v = el.value
  if (el.id === 'scorePart') setPart(s, v)
  if (el.id === 'scoreScope') {
    o.scope = v
    o.page = 0
  }
  if (el.id === 'scoreGrid') {
    o.grid = +v
    const tick = 4 / o.grid
    if (!Number.isInteger(o.length / tick)) o.length = tick
  }
  if (el.id === 'scoreLength') updateLength(o, +v)
  if (el.id === 'scoreAccidental') o.accidental = v
  if (el.id === 'scoreSize') {
    o.page = Math.floor((o.page * o.size) / +v)
    o.size = +v
  }
  if (el.id === 'scoreTuning') o.tuning = v
  if (el.id === 'scoreCapo') o.capo = +v
}
