// One encoding contract for project renders and file conversion. Keep this
// module usable in workers, where there is no document or audio device.
export const formatLabels = Object.freeze({
  wav: 'WAV',
  aiff: 'AIFF',
  flac: 'FLAC',
  mp3: 'MP3',
  aac: 'AAC',
  ogg: 'Ogg Vorbis',
  opus: 'Opus',
})
export const formatExtensions = Object.freeze(
  Object.fromEntries(Object.keys(formatLabels).map((format) => [format, format])),
)

const rates = [44100, 48000, 88200, 96000]
const bitrates = {
  mp3: [96, 128, 160, 192, 256, 320],
  aac: [96, 128, 160, 192, 256],
  ogg: [96, 128, 160, 192, 256],
  opus: [64, 96, 128, 160, 192, 256],
}
const peaks = ['off', '-1', '-3']
const isLossy = (format) => Object.hasOwn(bitrates, format)
const sampleRates = (format) => (format === 'opus' ? [48000] : isLossy(format) ? [44100, 48000] : rates)
const depths = (format) => (format === 'wav' ? [16, 24, 32] : isLossy(format) ? [16] : [16, 24])
const kbps = (format, channels) =>
  channels === 1 && format !== 'mp3' ? bitrates[format].filter((n) => n <= 128) : bitrates[format]
const defaultBitrate = (format, channels) => {
  if (format === 'opus') return channels === 1 ? 96 : 160
  return channels === 1 ? 128 : 192
}

export function validateExportFormat(settings) {
  if (!settings || typeof settings.format !== 'string' || !Object.hasOwn(formatLabels, settings.format))
    throw Error('Choose an audio format.')
  const { format, rate, bits, channels, normalization, dither, bitrate, compression } = settings
  if (![1, 2].includes(channels)) throw Error('Choose mono or stereo.')
  if (!sampleRates(format).includes(rate)) throw Error('Choose a supported sample rate.')
  if (!depths(format).includes(bits)) throw Error('Choose a supported bit depth.')
  if (!peaks.includes(normalization)) throw Error('Choose a supported output level.')
  if (typeof dither !== 'boolean' || (dither && (bits === 32 || isLossy(format))))
    throw Error('Dither requires integer PCM.')
  if (isLossy(format) ? !kbps(format, channels).includes(bitrate) : bitrate !== undefined)
    throw Error('Choose a supported bitrate for this format and channel count.')
  if (format === 'flac' ? ![0, 5, 8].includes(compression) : compression !== undefined)
    throw Error('Choose a supported FLAC compression level.')
  return settings
}

// Choices the current encoder cannot use stay out of the file settings.
// Keep the user's last rate and depth when briefly switching to a format
// with a narrower range, e.g. 96 kHz WAV → 48 kHz Opus → 96 kHz WAV.
export function mountExportFormat(container, initial = {}, prefix = 'mix') {
  const doc = container.ownerDocument
  const group = doc.createElement('div')
  group.className = 'exportFormat'
  const grid = doc.createElement('div')
  grid.className = 'formatSettings'
  const hint = doc.createElement('p')
  hint.id = prefix + 'FormatHint'
  hint.setAttribute('aria-live', 'polite')
  group.append(grid, hint)
  container.replaceChildren(group)

  function field(id, title) {
    const label = doc.createElement('label')
    const select = doc.createElement('select')
    select.id = prefix + id
    label.append(title, select)
    grid.append(label)
    return select
  }
  function choices(select, list, selected, caption = String) {
    select.replaceChildren(
      ...list.map((value) => {
        const option = doc.createElement('option')
        option.value = String(value)
        option.textContent = caption(value)
        return option
      }),
    )
    select.value = String(selected)
  }

  const format = field('Format', 'Format')
  const channels = field('Channels', 'Channels')
  const rate = field('Rate', 'Sample rate')
  const bits = field('Depth', 'Bit depth')
  const bitrate = field('Bitrate', 'Target bitrate')
  const peak = field('Peak', 'Output level')
  const dither = field('Dither', 'Dither')
  const compression = field('Compression', 'FLAC compression')
  choices(format, Object.keys(formatLabels), 'wav', (f) => formatLabels[f])
  choices(channels, [2, 1], 2, (n) => (n === 2 ? 'Stereo' : 'Mono'))
  choices(peak, peaks, 'off', (db) =>
    db === 'off' ? 'Keep mix level' : 'Normalize peak to ' + db.replace('-', '−') + ' dBFS',
  )
  choices(dither, ['off', 'tpdf'], 'off', (v) => (v === 'off' ? 'Off' : 'Triangular (TPDF)'))
  choices(compression, [0, 5, 8], 5, (n) => ({ 0: '0 · Fast', 5: '5 · Balanced', 8: '8 · Smallest' })[n])

  let preferredRate,
    preferredBits,
    disabled = false
  const selectedBitrates = new Map()
  const bitrateKey = () => format.value + '/' + channels.value

  function update() {
    const f = format.value
    const lossy = isLossy(f)
    bits.parentElement.hidden = dither.parentElement.hidden = lossy
    bitrate.parentElement.hidden = !lossy
    compression.parentElement.hidden = f !== 'flac'
    if (lossy || bits.value === '32') dither.value = 'off'
    for (const input of grid.children) input.querySelector('select').disabled = disabled || input.hidden
    if (f === 'opus') rate.disabled = true
    if (bits.value === '32') dither.disabled = true
    if (lossy) {
      const containerHint =
        f === 'aac' ? 'AAC saves as .aac (ADTS). ' : f === 'opus' ? 'Opus uses 48 kHz. ' : ''
      hint.textContent = containerHint + 'Higher bitrates preserve more detail and make larger files.'
    } else if (f === 'flac') {
      hint.textContent = 'FLAC is lossless at every setting. Higher compression takes longer to encode.'
    } else {
      hint.textContent =
        bits.value === '32'
          ? 'Floating point keeps extra headroom. Dither is off.'
          : 'Dither adds a little noise to smooth quiet fades. Apply it only once, on final export.'
    }
  }
  function configure() {
    const f = format.value
    const allowed = sampleRates(f)
    const fallback = preferredRate === 88200 && allowed.includes(44100) ? 44100 : 48000
    choices(
      rate,
      allowed,
      allowed.includes(preferredRate) ? preferredRate : fallback,
      (r) => r / 1000 + ' kHz',
    )
    const depth = Math.min(preferredBits, depths(f).at(-1))
    choices(bits, depths(f), depth, (n) => (n === 32 ? '32-bit float' : n + '-bit PCM'))
    if (isLossy(f)) {
      const target = selectedBitrates.get(bitrateKey()) ?? defaultBitrate(f, +channels.value)
      choices(bitrate, kbps(f, +channels.value), target, (n) => n + ' kbps')
    }
    update()
  }
  function reset(settings = {}) {
    const values = validateExportFormat({
      format: 'wav',
      rate: sampleRates(settings.format)[0],
      bits: 16,
      channels: 2,
      dither: false,
      normalization: 'off',
      ...(isLossy(settings.format) ? { bitrate: defaultBitrate(settings.format, settings.channels) } : {}),
      ...(settings.format === 'flac' ? { compression: 5 } : {}),
      ...settings,
    })
    format.value = values.format
    channels.value = String(values.channels)
    peak.value = values.normalization
    dither.value = values.dither ? 'tpdf' : 'off'
    compression.value = String(values.compression ?? 5)
    preferredRate = values.rate
    preferredBits = values.bits
    selectedBitrates.clear()
    if (values.bitrate) selectedBitrates.set(bitrateKey(), values.bitrate)
    configure()
  }
  function read() {
    const f = format.value
    return validateExportFormat({
      format: f,
      rate: +rate.value,
      bits: +bits.value,
      channels: +channels.value,
      dither: dither.value === 'tpdf',
      normalization: peak.value,
      ...(isLossy(f) ? { bitrate: +bitrate.value } : {}),
      ...(f === 'flac' ? { compression: +compression.value } : {}),
    })
  }

  grid.addEventListener('change', ({ target }) => {
    if (target === rate) preferredRate = +rate.value
    if (target === bits) preferredBits = +bits.value
    if (target === bitrate) selectedBitrates.set(bitrateKey(), +bitrate.value)
    if (target === channels || target === format) configure()
    else if (target === bits) update()
  })
  reset(initial)
  return {
    read,
    reset,
    setDisabled(value) {
      disabled = Boolean(value)
      update()
    },
  }
}
