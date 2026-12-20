import { languages, dictionary } from './locale-data.js'

const preference = 'cure8.language'
let current = 'en'
let words = new Map()
let observer
let installed = false
const original = new WeakMap()

function phrase(part) {
  return part.replace(/^(\s*)(.*?)(…|\.\.\.)?(\s*)$/u, (_, before, label, dots, after) => {
    if (words.has(label)) return before + words.get(label) + (dots || '') + after
    const count =
      /^(\d+(?:\.\d+)?) (undo|redo|projects|notes|bars?|beats?|seconds?|audio in|out|MIDI in)$/.exec(label)
    if (count) {
      const term = count[2]
      const unit = words.get(term) || words.get(term[0].toUpperCase() + term.slice(1)) || term
      return before + count[1] + ' ' + unit + (dots || '') + after
    }
    const scale =
      /^([A-G][♯♭]?) (major|minor|harmonic minor|harmonic major|melodic minor|major pentatonic|minor pentatonic|phrygian|dorian|lydian|mixolydian|locrian)$/i.exec(
        label,
      )
    if (scale) {
      const key = scale[2][0].toUpperCase() + scale[2].slice(1)
      return before + scale[1] + ' ' + (words.get(key) || scale[2]) + (dots || '') + after
    }
    const unit = /^(.+) (\(MB\)|\u2212[13] dBFS)$/.exec(label)
    if (unit && words.has(unit[1])) return before + words.get(unit[1]) + ' ' + unit[2] + after
    return before + label + (dots || '') + after
  })
}

export function translate(source) {
  if (current === 'en' || typeof source !== 'string' || !source || source.length > 500) return source
  const full = phrase(source)
  if (full !== source || source.includes('\n')) return full
  // Keep accelerator keys, note spelling and units unchanged.
  return source
    .split(/( · | {3,}|　|(?<=\.) (?=[A-Z]))/u)
    .map(phrase)
    .join('')
}

export function languageControl() {
  return (
    '<label for="studioLanguage">Language</label><select id="studioLanguage">' +
    Object.entries(languages)
      .map(
        ([code, name]) =>
          '<option value="' + code + '"' + (current === code ? ' selected' : '') + '>' + name + '</option>',
      )
      .join('') +
    '</select>'
  )
}

// The renderer remounts controls after edits and when tabs change. Keep the
// source labels only as long as the DOM nodes live. Never rewrite model data.
const skip = [
  '[translate="no"]',
  '[contenteditable]',
  'svg',
  'canvas',
  'script',
  'style',
  'code',
  'pre',
  'kbd',
  'textarea',
  'option:not([value])',
  '#studioLanguage',
  '#projectName',
  '#projectStrip [role="tab"]',
  '#focusName',
  '#peerName',
  '#context',
  '#thread p b',
  '.reply',
  '.bubble',
  '.pending p',
  '#tabs .cut',
  '.name',
  '.block',
  '.strip .cut',
  '.libPath',
  '.findNames',
  '#model',
  '#input option:not([value=""])',
  '#output option:not([value=""])',
  '#micSource option:not([value=""])',
  '#midiInput option:not([value="all"])',
  '#voiceOutput',
  '#ctTrack',
  '#ctProgram',
  '#midiOutputList div',
  '#thPreset',
  '#scoreHint ~ .cut',
  '#thread .row.card',
  '#pasteProject',
  '#program',
  '#ctSourceSelect',
  '.ctFile',
  '.ctCurrent b',
  '.ctCaption',
  '#dialog .list .cut',
  '#notes',
  '#stemLayer',
  '.rulerNumbers',
  '#rollLayer',
  '#beat',
  '#voices',
  '#rate',
  '#fmDb',
  '#fmTime',
  '#timingGuide',
  '#timingTip',
  '#micTime',
  '#webPanel [dir="auto"]',
  '[data-do^="inspect:"]',
].join(',')

function render(node, attr) {
  const value = attr ? node.getAttribute(attr) : node.data
  if (!value) return
  const prior = original.get(node)?.get(attr)
  if (!prior && !/[a-z]/i.test(value)) return
  const source = prior?.rendered === value ? prior.source : value
  // The selected track label shares one option with the user-supplied name.
  const rendered =
    !attr && node.parentElement?.matches('#mixSource option[value="stem"]')
      ? source.replace(/^Selected track · /, translate('Selected track') + ' · ')
      : translate(source)
  if (value === rendered) return
  if (!original.has(node)) original.set(node, new Map())
  original.get(node).set(attr, { source, rendered })
  if (attr) node.setAttribute(attr, rendered)
  else node.data = rendered
}

const labels = ['title', 'placeholder', 'aria-label']
function walk(node) {
  if (node.nodeType === 3) {
    // Keep text in forms, including textarea defaults, intact. Only the
    // placeholder is localized, never the current value.
    if (node.parentElement?.tagName !== 'TEXTAREA') render(node)
    return
  }
  if (node.nodeType !== 1) return
  if (node.matches(skip) && node.tagName !== 'TEXTAREA') return
  for (const attr of labels) if (node.hasAttribute(attr)) render(node, attr)
  for (const child of node.childNodes) walk(child)
}

function onChange(records) {
  for (const change of records) {
    if (!change.target.isConnected || (change.target.tagName !== 'TEXTAREA' && change.target.closest(skip)))
      continue
    if (change.type === 'attributes') render(change.target, change.attributeName)
    else for (const child of change.addedNodes) if (child.isConnected) walk(child)
  }
}

export function setLocale(code) {
  if (typeof code !== 'string' || !Object.hasOwn(languages, code)) code = 'en'
  const previous = current
  current = code
  const column = Object.keys(languages).indexOf(code)
  words = new Map()
  if (column)
    for (const row of dictionary.trim().split('\n')) {
      const columns = row.split('|')
      words.set(columns[0], columns[column])
    }
  if (!installed) return
  observer.disconnect()
  try {
    localStorage.setItem(preference, code)
  } catch {}
  document.documentElement.lang = code
  const selector = document.getElementById('studioLanguage')
  if (selector) selector.value = code
  if (previous !== current) walk(document.body)
  if (column)
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: labels,
    })
}

export function installLocale() {
  if (installed) return
  observer = new MutationObserver(onChange)
  document.addEventListener('change', (e) => {
    if (e.target.id === 'studioLanguage') setLocale(e.target.value)
  })
  installed = true
  let code
  try {
    code = localStorage.getItem(preference)
  } catch {}
  setLocale(code)
}
