// Shared download names and the narrowly scoped export protocol. Input paths
// never cross this boundary. Only the owner of the native dialogs knows them.
const formats = Object.freeze({
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  aiff: 'audio/aiff',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg; codecs=opus',
})

export function fileName(name, format, limit = 216) {
  if (!/^[a-z0-9]{1,16}$/i.test(format)) throw Error('Invalid export format.')
  const suffix = '.' + format
  const clean = String(name || '')
    .slice(0, 240)
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  let stem =
    (clean.toLowerCase().endsWith(suffix.toLowerCase()) ? clean.slice(0, -suffix.length) : clean).replace(
      /^[ .]+|[ .]+$/g,
      '',
    ) || 'CURE8'
  // Windows also recognizes COM¹ and names with spaces before the dot.
  if (/^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[\d¹²³]) *(?:\.|$)/i.test(stem))
    stem = 'CURE8 ' + stem
  // Leave room for a collision number and extension even with multibyte names.
  const utf8 = new TextEncoder()
  if (utf8.encode(stem).length > limit) {
    const bytes = new Uint8Array(limit)
    stem = stem.slice(0, utf8.encodeInto(stem, bytes).read).replace(/[ .]+$/, '')
  }
  return stem + suffix
}

function matches(bytes, format) {
  const tag = (s, start = 0) => String.fromCharCode(...bytes.subarray(start, start + s.length)) === s
  switch (format) {
    case 'wav':
      return tag('RIFF') && tag('WAVE', 8)
    case 'aiff':
      return tag('FORM') && (tag('AIFF', 8) || tag('AIFC', 8))
    case 'mp3':
      return tag('ID3') || (bytes[0] === 0xff && (bytes[1] & 0xe6) === 0xe2)
    case 'aac':
      return bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0 // ADTS
    case 'flac':
      return tag('fLaC')
    case 'ogg':
    case 'opus':
      // First packet follows the first Ogg page's lacing table.
      return tag('OggS') && tag(format === 'opus' ? 'OpusHead' : '\x01vorbis', 27 + bytes[26])
  }
  return false
}

function audioFile({ name, format, bytes }) {
  if (bytes instanceof ArrayBuffer) bytes = new Uint8Array(bytes)
  if (
    typeof name !== 'string' || typeof format !== 'string' || !Object.hasOwn(formats, format) ||
    !(bytes instanceof Uint8Array) || bytes.length < 12 || bytes.length > 512 * 1024 ** 2 ||
    !matches(bytes, format)
  ) throw Error('Invalid audio export. Check the selected format and output size.')
  return { leaf: fileName(name, format, 196), format, mime: formats[format], bytes }
}

export function numbered(leaf, i) {
  if (i === 1) return leaf
  const dot = leaf.lastIndexOf('.')
  return leaf.slice(0, dot) + ' (' + i + ')' + leaf.slice(dot)
}

// A dialog authorizes only the stated number of outputs. No simultaneous
// pending writes, arbitrary destinations or reusable filesystem handles.
export function audioExporter({ single, begin }) {
  let batch, busy = false
  return async (op, request = {}) => {
    if (busy) throw Error('Wait for the current audio file to finish saving.')
    busy = true
    try {
      if (op === 'single') return await single(audioFile(request))
      if (op === 'begin') {
        if (batch) throw Error('Finish the previous audio batch first.')
        const { count } = request
        if (!Number.isInteger(count) || count < 1 || count > 500) throw Error('Choose 1 to 500 audio files.')
        const sink = await begin(count)
        if (!sink) return null
        const id = crypto.randomUUID()
        batch = { id, sink, remaining: count, saved: 0 }
        return { id, kind: sink.kind }
      }
      if (!batch || batch.id !== request.id) throw Error('Start a new audio batch.')
      if (op === 'add') {
        if (batch.remaining === 0) throw Error('No more files in this audio batch.')
        batch.remaining--
        const name = await batch.sink.add(audioFile(request))
        batch.saved++
        return name
      }
      if (op !== 'finish' && op !== 'discard') throw Error('Unknown audio export operation.')
      const { sink, saved } = batch
      batch = null
      const download = op === 'finish' && saved ? await sink.finish?.() : null
      return { count: saved, download: download ?? null }
    } finally {
      busy = false
    }
  }
}
