import { bars, fxRanges, scales } from './music.js'

// Match whole, single-intent requests only. No fragment of an unfamiliar
// instruction should become a shortcut. All results still go through stage().
const norm = (s) => s.toLowerCase().trim().replace(/\s+/g, ' ')
function address(p, words, required = false) {
  if (!words || /^(?:the )?(?:current|selected) track$/.test(words)) return required ? null : {}
  const target = words.replace(/^the /, '')
  const id = /^track ?#?(\d+)$/.exec(target)
  if (id) return p.tracks[Number(id[1]) - 1] ? { track: Number(id[1]) } : null
  const alias = target.replace(/^track /, '').replace(/ track$/, '')
  // Preserve track names like "Click Track" before trying a shorter alias.
  for (const [field, name] of [
    ['name', target],
    ['name', alias],
    ['instrument', alias],
  ]) {
    const matches = []
    p.tracks.forEach((t, i) => {
      if (norm(t[field] ?? '') === name) matches.push(i + 1)
    })
    if (matches.length) return matches.length === 1 ? { track: matches[0] } : null
  }
  return null
}
const views = new Map([
  ['mixer', 'Mix'],
  ['mix', 'Mix'],
  ['mix view', 'Mix'],
  ['devices', 'Device'],
  ['device', 'Device'],
  ['device rack', 'Device'],
  ['piano roll', 'Clip'],
  ['midi editor', 'Clip'],
  ['clip editor', 'Clip'],
  ['stacked', 'Stacked'],
  ['stacked view', 'Stacked'],
])
const notation = [
  ['auto', /^(?:auto|automatic)$/],
  ['piano', /^(?:piano|grand staff|piano grand staff)$/],
  ['guitar', /^(?:guitar|guitar tabs?|tabs?|guitar tablature|tablature|(?:tabs?|tablature) for guitar)$/],
  [
    'bassTab',
    /^(?:bass(?: guitar)? (?:tabs?|tablature)|bass guitar|(?:tabs?|tablature) for bass(?: guitar)?)$/,
  ],
  ['kit', /^(?:drums?|drum kit|percussion)$/],
  ['altoSax', /^(?:alto )?sax(?:ophone)?$/],
  ['tenorSax', /^tenor sax(?:ophone)?$/],
  ['sopranoSax', /^soprano sax(?:ophone)?$/],
  ['bariSax', /^bari(?:tone)? sax(?:ophone)?$/],
  ['treble', /^treble(?: clef)?$/],
  ['bass', /^bass(?: clef)?$/],
  ['viola', /^(?:viola|alto clef)$/],
]
function openView(s) {
  const text = s.replace(/^(?:show(?: me)?|open|view|switch to|go to|bring up) (?:the )?/, '')
  const tab = text.replace(/ tab$/, '')
  if (/^(?:3d )?(?:world|landscape)(?: flight| flythrough| visuali[sz]er)?$/.test(tab))
    return { action: 'visuals', layout: 'scene', scene: 'world' }
  if (/^(?:live |animated )?(?:visuals|visuali[sz]er|visuali[sz]ations?)$/.test(tab))
    return { action: 'visuals' }
  if (/^(?:live |animated )(?:circle of fifths|fifths|harmony wheel)$/.test(tab))
    return { action: 'visuals', layout: 'fifths' }
  if (views.has(tab)) return { action: 'view', tab: views.get(tab) }
  if (/^(?:music )?theory (?:aids?|properties|guide)$/.test(tab)) return { action: 'theory', op: 'aids' }
  if (/^(?:next )?chord ideas$/.test(tab)) return { action: 'theory', op: 'chordIdeas' }
  if (/^next (?:note )?outside (?:the )?(?:key|scale)$/.test(tab))
    return { action: 'theory', op: 'nextOutside' }
  if (/^(?:music theory|theory|circle of fifths|chord progression|harmony)$/.test(tab))
    return { action: 'theory' }
  const scope = / for (?:the |this |the whole )?(track|clip)$/.exec(text)
  const name = scope ? text.slice(0, -scope[0].length) : text
  const score = { action: 'score', ...(scope ? { scope: scope[1] } : {}) }
  if (/^(?:sheet music|score|notation|score view|notation view|score tab)$/.test(name)) return score
  if (!/\b(?:score|notation|sheet|sheet music|staff|tabs?|tablature|clef)\b/.test(name)) return null
  const style = name
    .replace(/^(?:score|sheet music|notation) (?:for|as|in) (?:the )?/, '')
    .replace(/ (?:score|notation|sheet(?: music)?)$/, '')
  const part = notation.find(([, test]) => test.test(style))?.[0]
  return part ? { ...score, part } : null
}

function keyCommand(s) {
  const m = /^(?:set|change|switch) (?:the )?(?:(?:song|project) )?(key|scale|root|mode)(?: to)? (.+)$/.exec(
    s,
  )
  if (!m) return null
  const target = m[2].replace(/ scale$/, '').replace(/\bnatural minor$/, 'minor')
  const key = /^([a-g])(?: ?([♯#♭b]|sharp|flat))?(?: (.+))?$/.exec(target)
  const mode = key ? key[3] : target
  const scale = Object.keys(scales).find((k) => norm(k) === mode)
  if (
    (mode && !scale) ||
    (!key && m[1] === 'root') ||
    (scale && m[1] === 'root') ||
    (!scale && ['mode', 'scale'].includes(m[1]))
  )
    return null
  const fields = { action: 'setProject' }
  if (key) {
    const pitch = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[key[1]]
    const accidental = key[2] ? (['#', '♯', 'sharp'].includes(key[2]) ? 1 : -1) : 0
    fields.root = (12 + pitch + accidental) % 12
  }
  if (scale) fields.scale = scale
  return fields
}
function panValue(text) {
  if (/^(?:dead )?cent(?:er|re)$/.test(text)) return 0
  if (/^hard (?:left|right)$/.test(text)) return text.endsWith('left') ? -1 : 1
  const dir = /^(left|right) (.+)$/.exec(text)
  if (dir) text = dir[2] + ' ' + dir[1]
  const value = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(%|percent)?(?: (left|right))?$/.exec(text)
  if (!value || (value[3] && /^[+-]/.test(value[1]))) return null
  const n = Number(value[1]) / (value[2] || (value[3] && Number(value[1]) > 1) ? 100 : 1)
  if (Math.abs(n) > 1) return null
  return n && value[3] === 'left' ? -n : n
}

function effectValue(key, text) {
  const m = /^(\d+(?:\.\d+)?|\.\d+) *(%|percent|ms|s|hz|khz)?$/.exec(text)
  if (!m) return null
  let n = Number(m[1])
  const unit = m[2]
  if (unit) {
    if ((key === 'attack' || key === 'release') && (unit === 'ms' || unit === 's'))
      n *= unit === 's' ? 1000 : 1
    else if (key === 'cutoff' && (unit === 'hz' || unit === 'khz')) n *= unit === 'khz' ? 1000 : 1
    else if (['delay', 'feedback', 'drive', 'reverb'].includes(key) && (unit === '%' || unit === 'percent'))
      n /= 100
    else return null
  }
  const [lo, hi] = fxRanges[key]
  return n >= lo && n <= hi ? n : null
}
function mixCommand(s, p) {
  const un = /^(unmute|unsolo|un-solo|un-mute)(?: (.+))?$/.exec(s)
  if (un) {
    const target = address(p, un[2])
    return target
      ? { action: 'setTrack', ...target, [un[1].endsWith('mute') ? 'mute' : 'solo']: false }
      : null
  }
  const pan = /^pan (.+)$/.exec(s)
  if (pan) {
    // Work from the right so numbers in track names cannot become pan values.
    const parts = pan[1].replace(/ to (?:the )?(left|right)$/, ' $1').split(' ')
    for (let i = Math.max(0, parts.length - 3); i < parts.length; i++) {
      const value = panValue(parts.slice(i).join(' '))
      if (value === null) continue
      const target = address(p, parts.slice(0, i).join(' ').replace(/ to$/, ''))
      if (target) return { action: 'setTrack', ...target, pan: value }
    }
    return null
  }
  const set = /^(?:set|change) (?:the )?(.+?) to (.+)$/.exec(s)
  if (!set) return null
  const control = set[1]
    .replace(/\b(?:low[- ]pass )?filter (cutoff|resonance)\b/, '$1')
    .replace(/\bdelay feedback\b/, 'feedback')
  const effect =
    /^(?:(.+?) )?(pan|attack|release|cutoff|resonance|delay|feedback|drive|reverb)(?: (?:on|for|of) (.+))?$/.exec(
      control,
    )
  if (!effect || (effect[1] && effect[3])) return null
  const [, before, key, after] = effect
  const [, amount, tail] = /^(.+?)(?: (?:on|for) (.+))?$/.exec(set[2])
  if (tail && (before || after)) return null
  const target = address(p, before || after || tail)
  if (!target) return null
  if (key === 'pan') {
    const pan = panValue(amount)
    return pan === null ? null : { action: 'setTrack', ...target, pan }
  }
  if (key === 'reverb' && amount.endsWith('%')) return null // handled by plans.exact
  const value = effectValue(key, amount)
  return value === null ? null : { action: 'setTrack', ...target, fx: { [key]: value } }
}

const explicitMusic = /\b(?:\d+(?:\.\d+)?\s*bpm|[a-g][#b♯♭]?\s*(?:minor|major|min|maj))\b/
function onlineSample(s) {
  return (
    /^(?:find|look for|search|google|web search|browser search)\b/.test(s) &&
    /\b(?:samples?|loops?|one[- ]shots?)\b/.test(s) &&
    /\b(?:free|royalty[- ]free|cc0|freesound|google|web|online|downloadable)\b/.test(s) &&
    !/\b(?:local|offline|on disk|in (?:this|my|the) (?:library|downloads|project|session))\b/.test(s) &&
    !/\b(?:then|also|never|not|don't|don’t|and (?:open|play|stop|import|download|delete|add|send|click|follow|mute|save|set|change))\b/.test(
      s,
    )
  )
}
// "BPM and key" describes one search criterion. Preserve explicit values
// when the user supplied a different tempo or key.
export function projectSampleSearch(text) {
  if (typeof text !== 'string' || /[;\r\n]/.test(text)) return false
  const s = norm(text).replace(/^(?:(?:can|could|would) you )?(?:please )?/, '')
  return (
    onlineSample(s) &&
    /\b(?:match(?:es|ing)?|fits?|project|session|song|same)\b/.test(s) &&
    !explicitMusic.test(s)
  )
}

export function browserItemRequest(text) {
  if (typeof text !== 'string' || /[\r\n]/.test(text)) return null
  const s = norm(text)
    .replace(/^please /, '')
    .replace(/[.!]$/, '')
  const cmd = /^(open|follow|download|import) (?:browser )?(link|result|download) #?(\d+)$/.exec(s)
  if (!cmd || (cmd[1] === 'import') !== (cmd[2] === 'download')) return null
  const op = cmd[1] === 'open' ? 'follow' : cmd[1],
    index = Number(cmd[3])
  return index > 0 && index <= (op === 'import' ? 100 : 20) ? { action: 'browser', op, index } : null
}
function browserShortcut(text) {
  const input = text.trim().replace(/^please\s+/i, '')
  // Keep case, URL fragments and query parameters intact. stage() still
  // enforces the address policy and requires approval for every operation.
  const url = /^(?:open|visit|go to|navigate to)\s+(https:\/\/\S+)$/i.exec(input)
  if (url) return { action: 'browser', op: 'navigate', url: url[1] }
  const sample = input.replace(/^(?:(?:can|could|would) you )?(?:please )?/i, '').replace(/[.!?]$/, '')
  const words = norm(sample)
  // Catch explicit BPM searches before the numeric tempo shortcut.
  if (
    !/[;]/.test(sample) &&
    onlineSample(words) &&
    explicitMusic.test(words) &&
    /^(?:find|look for|search (?:for|freesound))\b/.test(words)
  ) {
    const query = sample
      .replace(/^(?:find|look for|search (?:freesound )?for)\s+/i, '')
      .replace(/\s+on freesound(?:\.org)?\b/i, '')
      .trim()
    return {
      action: 'browser',
      op: 'search',
      query,
      ...(/\bfreesound\b/.test(words) ? { provider: 'freesound' } : {}),
    }
  }
  const search =
    /^(?:google(?: search)?|search (?:google|(?:the )?web)|(?:web|browser) search)(?: for)? (.+)$/i.exec(
      input.replace(/\s+/g, ' ').replace(/[.!]$/, ''),
    )
  if (
    search &&
    !/^(search|search for|for)$/i.test(search[1]) &&
    !/[;]|\b(?:then|also|afterwards|and (?:open|play|stop|import|download|delete|add|send|click|follow|mute|save|set|change))\b/i.test(
      search[1],
    )
  )
    return { action: 'browser', op: 'search', query: search[1] }
  const s = norm(input).replace(/[.!]$/, '')
  if (/^(?:open|show|launch|hide|close) (?:the )?(?:web )?browser(?: tab)?$/.test(s))
    return { action: 'browser', op: /^(hide|close)/.test(s) ? 'hide' : 'show' }
  if (/^(?:open|show|launch) google(?: search)?$/.test(s))
    return { action: 'browser', op: 'navigate', url: 'https://www.google.com/' }
  const nav = /^browser (show|hide|back|forward|reload|stop)$/.exec(s)
  if (nav) return { action: 'browser', op: nav[1] }
  if (/^(?:reload|refresh) (?:the )?(?:web ?page|browser|page)$/.test(s))
    return { action: 'browser', op: 'reload' }
  if (/^stop loading (?:the )?(?:web ?page|page)$/.test(s)) return { action: 'browser', op: 'stop' }
  const scroll =
    /^(?:browser )?scroll (?:the )?(?:web ?page |browser |page )?(down|up)(?: ([1-5]) pages?)?$/.exec(s)
  if (scroll && (s.includes('browser') || s.includes('page')))
    return { action: 'browser', op: 'scroll', pages: (scroll[1] === 'up' ? -1 : 1) * Number(scroll[2] || 1) }
  return browserItemRequest(s)
}

export function shortcut(text, p) {
  if (typeof text !== 'string' || text.length > 2100 || /[\r\n]/.test(text)) return null
  const browser = browserShortcut(text)
  if (browser) return browser
  if (text.length > 320 || /[,;?]/.test(text)) return null
  const s = norm(text)
    .replace(/^please /, '')
    .replace(/[.!]$/, '')
  const tab =
    /^(switch to|focus|split with|copy (?:the )?(?:selected )?(?:clip|track) to) (?:project|tab) (\d+)$/.exec(
      s,
    )
  if (tab && +tab[2] > 0)
    return {
      action: 'workspace',
      op: tab[1].includes('track')
        ? 'copyTrackTo'
        : tab[1].includes('clip')
          ? 'copyClipTo'
          : tab[1] === 'split with'
            ? 'split'
            : 'focus',
      project: +tab[2],
    }
  if (/^(leave split view|single view|exit split view)$/.test(s)) return { action: 'workspace', op: 'single' }
  if (/^open (?:a |the )?(?:logic(?: pro)? |project )?(?:folder|package)$/.test(s))
    return { action: 'file', op: 'folder' }
  const freeze = /^(freeze|unfreeze|thaw)(?: the)?(?: selected)?(?: midi)?(?: track)?$/.exec(s)
  if (freeze) return { action: 'freezeMidi', op: freeze[1] === 'freeze' ? 'freeze' : 'unfreeze' }
  const conversion =
    /^(?:transcribe|convert)(?: the)?(?: selected)?(?: audio)?(?: clip)?(?: to midi)?(?: (?:as|for))? (melody|harmony|drums)(?: to midi)?$/.exec(
      s,
    )
  if (/^(?:open |show )?(?:mic|microphone)(?: recording| setup| audio and midi)?$/.test(s))
    return { action: 'record', op: 'setup' }
  if (/^(?:open |show |review )(?:the )?(?:selected )?(?:mic |microphone )?take(?: review)?$/.test(s))
    return { action: 'record', op: 'review' }
  if (conversion) return { action: 'transcribe', mode: conversion[1] }
  if (/^(open stems(?: (?:and|&) midi)?|separate stems)$/.test(s)) return { action: 'separate' }

  if (!s || /\b(?:and|then|or|after|before|also|but|except|not|never|don't|don’t)\b/.test(s)) return null
  const transport = (op) => ({ action: 'transport', op })
  if (/^play (?:the )?(?:(?:song|mix|project) )?(?:backwards?|in reverse)$/.test(s))
    return transport('backward')
  if (/^reverse (?:the )?(?:selected )?(?:audio )?clip$/.test(s)) return { action: 'setClip', reversed: true }
  if (/^restore (?:the )?(?:selected )?(?:audio )?clip (?:to )?forward$/.test(s))
    return { action: 'setClip', reversed: false }
  if (/^turn (?:on|off) scale lock$/.test(s)) return { action: 'view', snap: s.startsWith('turn on') }
  if (/^(?:play|start playback|resume(?: playback)?|play (?:the )?(?:song|project|arrangement))$/.test(s))
    return transport('play')
  if (/^(?:pause|stop)(?: playback)?$/.test(s)) return transport(s.split(' ')[0])
  if (/^(?:rewind|home|(?:go|jump|return|rewind) to (?:the )?(?:start|beginning))$/.test(s))
    return transport('home')
  const seek =
    /^(?:seek(?: to)?|go to|jump to|move (?:the )?playhead to) (?:bar|measure) (\d+)(?: beat ([1-4]))?$/.exec(
      s,
    )
  if (seek) {
    const bar = Number(seek[1])
    return bar >= 1 && bar <= bars(p)
      ? { ...transport('seek'), beat: 4 * (bar - 1) + Number(seek[2] ?? 1) - 1 }
      : null
  }
  const toggle =
    /^(enable|disable|turn on|turn off) (?:the )?(loop(?:ing)?|metronome|click(?: track)?)$/.exec(s)
  const suffix =
    /^(?:(?:set|turn|switch) (?:the )?)?(loop(?:ing)?|metronome|click(?: track)?)(?: to)? (on|off)$/.exec(s)
  if (toggle || suffix || /^loop(?: (?:this|the) (?:song|project))?$/.test(s)) {
    const which = toggle?.[2] ?? suffix?.[1] ?? 'loop'
    return {
      ...transport(which.startsWith('loop') ? 'loop' : 'metronome'),
      enabled: toggle ? !['disable', 'turn off'].includes(toggle[1]) : suffix ? suffix[2] === 'on' : true,
    }
  }
  const history =
    /^(undo|redo)(?: (?:the )?(?:last |previous )?(?:(\d+)(?: (?:steps?|edits?|changes?|times))?|step|edit|change))?$/.exec(
      s,
    )
  if (history) {
    const count = Number(history[2] ?? 1)
    return count >= 1 && count <= 40 ? { action: 'history', op: history[1], count } : null
  }
  const selection = /^(?:select|focus(?: on)?) (.+?)(?: clip (\d+))?(?: note (\d+))?$/.exec(s)
  if (selection) {
    const target = address(p, selection[1], true)
    if (!target) return null
    const clip = Number(selection[2]),
      n = Number(selection[3]),
      c = p.tracks[target.track - 1].clips[clip - 1]
    if ((selection[2] && !c) || (selection[3] && !c?.notes[n - 1])) return null
    return { action: 'select', ...target, ...(clip ? { clip } : {}), ...(n ? { note: n } : {}) }
  }
  if (/^(?:play|preview) (?:the |this )?scale$/.test(s)) return { action: 'theory', op: 'scale' }
  if (/^(?:play|preview) (?:the |this )?(?:chord )?progression$/.test(s))
    return { action: 'theory', op: 'preview' }
  return openView(s) ?? keyCommand(s) ?? mixCommand(s, p)
}
