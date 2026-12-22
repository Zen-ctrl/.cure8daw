import { validateExportFormat } from './export-format.js'

// Leave the input buffer attached to the project. One small block in flight
// at a time bounds the extra PCM allocation even on long exports.
function job(worker, signal) {
  return (message, transfers = []) =>
    new Promise((resolve, reject) => {
      signal?.throwIfAborted()
      function done(fn, value) {
        signal?.removeEventListener('abort', abort)
        worker.onmessage = worker.onerror = worker.onmessageerror = null
        fn(value)
      }
      const abort = () => done(reject, signal.reason)
      signal?.addEventListener('abort', abort, { once: true })
      worker.onmessage = ({ data }) => (data.error ? done(reject, Error(data.error)) : done(resolve, data))
      worker.onmessageerror = () => done(reject, Error('Audio transfer failed.'))
      worker.onerror = (event) => {
        event.preventDefault()
        done(reject, Error(event.message || 'Audio encoder could not start.'))
      }
      try {
        worker.postMessage(message, transfers)
      } catch (e) {
        done(reject, e)
      }
    })
}

async function gainFor(buffer, settings, signal) {
  if (settings.normalization === 'off') return 1
  const left = buffer.getChannelData(0)
  const right = buffer.numberOfChannels === 1 ? left : buffer.getChannelData(1)
  let peak = 0,
    deadline = performance.now() + 10
  for (let start = 0; start < left.length; start += 65536) {
    signal?.throwIfAborted()
    const end = Math.min(start + 65536, left.length)
    for (let i = start; i < end; i++) {
      const a = Number.isFinite(left[i]) ? left[i] : 0
      const b = Number.isFinite(right[i]) ? right[i] : 0
      peak =
        settings.channels === 1
          ? Math.max(peak, Math.abs(0.5 * (a + b)))
          : Math.max(peak, Math.abs(a), Math.abs(b))
    }
    if (performance.now() > deadline) {
      await (globalThis.scheduler?.yield?.() ?? new Promise((r) => setTimeout(r, 0)))
      deadline = performance.now() + 10
    }
  }
  return peak ? 10 ** (Number(settings.normalization) / 20) / peak : 1
}

function start() {
  return new Worker(new URL('./audio-encode-worker.js', import.meta.url), { type: 'module' })
}

export async function encodeAudio(buffer, settings, { signal, onProgress } = {}) {
  validateExportFormat(settings)
  signal?.throwIfAborted()
  const { numberOfChannels, length, sampleRate } = buffer
  if (
    ![1, 2].includes(numberOfChannels) ||
    sampleRate !== settings.rate ||
    !Number.isInteger(length) ||
    length < 1 ||
    length > Math.min(86400000, 1800 * sampleRate)
  )
    throw Error('Use a mono or stereo buffer at the selected sample rate, up to 30 minutes.')
  const gain = await gainFor(buffer, settings, signal)
  const engine = ['wav', 'aiff'].includes(settings.format) ? null : await window.studio.audioCodec()
  signal?.throwIfAborted()
  const worker = start()
  try {
    const send = job(worker, signal)
    const { block } = await send({ op: 'begin', settings, length, gain, engine })
    if (!(block >= 1 && block <= 65536)) throw Error('Invalid audio block size.')
    for (let i = 0; i < length; i += block) {
      const planes = Array.from({ length: numberOfChannels }, (_, ch) =>
        buffer.getChannelData(ch).slice(i, i + block),
      )
      await send(
        { op: 'write', planes },
        planes.map((v) => v.buffer),
      )
      onProgress?.(Math.min(0.99, (i + block) / length))
    }
    const { bytes } = await send({ op: 'finish' })
    onProgress?.(1)
    return bytes
  } finally {
    worker.terminate()
  }
}

export async function decodeFallback(data, rate, { signal } = {}) {
  signal?.throwIfAborted()
  if (!data.byteLength || data.byteLength > 256 * 1024 ** 2)
    throw Error('This browser needs a smaller compressed input (up to 256 MiB).')
  const engine = await window.studio.audioCodec()
  signal?.throwIfAborted()
  const worker = start()
  try {
    const result = await job(worker, signal)({ op: 'decode', data, rate, engine }, [data])
    const output = new AudioBuffer({
      numberOfChannels: result.channels,
      sampleRate: result.rate,
      length: result.length,
    })
    let offset = 0
    for (const chunk of result.chunks) {
      chunk.forEach((p, i) => output.copyToChannel(p, i, offset))
      offset += chunk[0].length
    }
    return output
  } finally {
    worker.terminate()
  }
}
