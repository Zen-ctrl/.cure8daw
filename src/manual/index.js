import { studioGuides } from './studio.js'
import { musicGuides } from './music.js'
import { extraGuides } from './workflows.js'

export function platform(config, browser = false, firefox = false) {
  const mac = config.system === 'macOS',
    windows = config.system === 'Windows',
    linux = !mac && !windows
  const os = mac ? 'mac' : windows ? 'windows' : 'linux'
  const arch = config.arch === 'arm64' ? 'arm64' : 'x64'
  const system = mac ? 'macOS' : windows ? 'Windows' : 'Linux'
  const edition = config.lite ? 'Lite' : 'Full'
  const id = browser
    ? (firefox ? 'firefox' : 'chromium') + '-' + os
    : (mac ? 'mac-' + arch : os) + '-' + edition.toLowerCase()
  const label = browser
    ? (firefox ? 'Firefox' : 'Chromium') + ' · ' + system
    : system + (mac ? (arch === 'arm64' ? ' Apple silicon' : ' Intel') : ' x64') + ' · ' + edition
  return {
    id,
    label,
    mac,
    linux,
    windows,
    browser,
    firefox,
    arch,
    lite: !browser && !!config.lite,
    full: !browser && !config.lite,
    mod: mac ? 'Cmd' : 'Ctrl',
    alt: mac ? 'Option' : 'Alt',
    shift: 'Shift',
  }
}
export function editions() {
  const result = []
  for (const system of ['Windows', 'macOS', 'Linux']) {
    for (const arch of system === 'macOS' ? ['arm64', 'x64'] : ['x64']) {
      for (const lite of [false, true]) result.push(platform({ system, arch, lite }))
    }
    for (const firefox of [false, true]) result.push(platform({ system }, true, firefox))
  }
  return result
}
const cache = new Map()
export function book(profile) {
  if (!cache.has(profile.id)) {
    const all = [...extraGuides(profile), ...studioGuides(profile), ...musicGuides(profile)]
    cache.set(profile.id, { id: profile.id, label: profile.label, guides: all })
  }
  return cache.get(profile.id)
}
const norm = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
const ignored = new Set(
  'why how where can will should do does did about the an it me my in into to use i is or and show help please on a this you manual cure8'.split(
    ' ',
  ),
)
const index = new WeakMap()
function fields(g) {
  if (!index.has(g))
    index.set(g, [
      norm(g.title + ' ' + g.id),
      norm(g.keywords + ' ' + g.section),
      norm([...g.steps, ...g.tips].join(' ')),
    ])
  return index.get(g)
}
export function findGuides(manual, query) {
  const q = norm(String(query).slice(0, 240))
  if (!q) return manual.guides
  const tokens = Array.from(new Set(q.split(' ').filter((x) => !ignored.has(x))))
  if (!tokens.length) return []
  const matches = []
  for (const guide of manual.guides) {
    const [title, keywords, info] = fields(guide)
    let hit = 0,
      weight = 0
    for (const t of tokens) {
      const w = title.includes(t) ? 10 : keywords.includes(t) ? 6 : info.includes(t) ? 1 : 0
      if (w) {
        hit++
        weight += w
      }
    }
    if (hit && hit >= Math.ceil(tokens.length * 0.4))
      matches.push({ guide, score: weight + hit * 5 + (title.includes(q) ? 32 : 0) })
  }
  return matches.sort((a, b) => b.score - a.score).map((x) => x.guide)
}
export function reference(manual, query, count = 2) {
  const exact = manual.guides.find((g) => g.id === query)
  return {
    edition: manual.label,
    topics: (exact ? [exact] : findGuides(manual, query))
      .slice(0, count)
      .map(({ id, title, steps, tips }) => ({ id, title, steps, tips })),
  }
}
export function wantsHelp(text) {
  return /^(?:\/?help\b|manual\b|where (?:is|are|can|do)|how (?:can|do|would|to)|show me how|walk me through|explain how|teach me|what (?:key|shortcut|button|menu))/i.test(
    text,
  )
}
export const safeActions = new Set([
  'tabClip',
  'tabDevice',
  'tabMix',
  'tabStacked',
  'tabTheory',
  'tabScore',
  'tabVisuals',
  'mic',
  'settings',
  'renderOptions',
  'atelier',
  'circuit',
  'plugins',
  'library',
  'writing',
  'completion:settings',
  'completion:genres',
  'lessons',
  'historySettings',
  'themes',
  'connections',
  'extensions',
  'extensions:create',
  'extensions:developer',
  'extensions:discover',
  'pickMenu',
  'separate',
  'catalog',
  'help',
  'updates',
  'proteus',
  'sampler',
  'critique',
  'mascot',
  'drumMachine',
  'dynamics',
])
