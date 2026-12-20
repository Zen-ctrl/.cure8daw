// Pure metadata only. A suffix identifies a candidate, never trust or compatibility.
const types = new Map()
function register(kind, suffixes, format) {
  for (const suffix of suffixes.split(' '))
    types.set(suffix, { kind, format: format || suffix.toUpperCase() })
}
register('project', 'als alc', 'Ableton')
register('project', 'flp fsc', 'FL Studio')
register('project', 'logic logicx lso', 'Logic')
register('project', 'mmp mmpz mpt', 'LMMS')
register('project', 'cure8', 'CURE8')
register('audio', 'wav mp3 flac ogg opus webm m4a aac aif aiff aifc caf')
register('midi', 'mid midi kar rmi', 'MIDI')
register('plugin', 'vst3', 'VST3')
register('plugin', 'vst vst2 so dll', 'VST2')
const bundles = new Set(['vst3', 'vst2', 'vst', 'logic', 'logicx'])
export function classifyFile(name, folder = false) {
  if (typeof name !== 'string' || /[\/\\\0]/.test(name)) return null
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return null
  const suffix = name.slice(dot + 1).toLowerCase()
  if (folder && !bundles.has(suffix)) return null
  return types.get(suffix) ?? null
}
const formats = new Set(['Ableton', 'FL Studio', 'Logic', 'CURE8', 'LMMS'])
export function libraryGroup(item) {
  if (item.kind === 'project' && formats.has(item.format)) return item.format
  if (item.kind === 'midi') return 'MIDI'
  if (item.kind === 'audio') return 'Audio'
  if (item.kind === 'plugin') return 'Plug-ins'
  throw Error('Unknown library format.')
}
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const fold = (value) =>
  value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
export function indexLibrary(items) {
  return items.map((item) => ({
    ...item,
    group: libraryGroup(item),
    text: fold(
      [
        item.name,
        item.relative,
        item.format,
        item.kind,
        libraryGroup(item),
        item.kind === 'plugin' ? 'VST plug in' : '',
      ].join(' '),
    ),
  }))
}
export function filterLibrary(index, { query = '', kind = '', sort = 'group', format = '' } = {}) {
  const terms = fold(query).split(' ').filter(Boolean)
  return index
    .filter(
      (item) =>
        (!kind || item.kind === kind) &&
        (!format || item.format === format) &&
        terms.every((t) => item.text.includes(t)),
    )
    .sort(
      (a, b) =>
        (sort === 'group' && collator.compare(a.group, b.group)) ||
        (sort === 'date' && (b.modified || 0) - (a.modified || 0)) ||
        (sort === 'size' && (b.size || 0) - (a.size || 0)) ||
        collator.compare(a.name, b.name) ||
        collator.compare(a.relative, b.relative),
    )
}
export function libraryAction(item, config, browser) {
  if (item.kind !== 'plugin') return browser && (item.folder || item.format === 'Logic') ? 'catalog' : 'open'
  if (browser) return 'catalog'
  if (
    (config.windows && /\.(dll|vst3)$/i.test(item.name)) ||
    (config.mac && item.format === 'VST3' && item.folder)
  )
    return 'review'
  return 'catalog'
}
