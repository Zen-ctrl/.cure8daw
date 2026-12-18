// Offline draft MIDI. Only copies of the selected samples cross into the
// worker. Passing the original channel buffers would detach live playback.
export async function transcribe(buffer, options = {}) {
  const { bpm, mode = 'melody', offset = 0, grid = 0, signal, onProgress } = options
  const { sampleRate, length, numberOfChannels } = buffer ?? {}
  if (
    !Number.isInteger(numberOfChannels) ||
    numberOfChannels < 1 ||
    !Number.isSafeInteger(length) ||
    !Number.isFinite(sampleRate) ||
    sampleRate < 8000 ||
    sampleRate > 192000
  )
    throw Error('Select a decoded audio clip between 8 and 192 kHz.')
  if (!['melody', 'harmony', 'drums'].includes(mode)) throw Error('Choose melody, harmony or drums.')
  if (!Number.isFinite(bpm) || bpm < 20 || bpm > 999) throw Error('Check the project tempo.')
  if (!Number.isFinite(grid) || grid < 0 || grid > 4) throw Error('Check the MIDI grid.')
  if (!Number.isFinite(offset) || offset < 0) throw Error('Check the clip offset.')
  // Clip offset is measured in source seconds. Clip length and all note
  // positions returned to the editor are measured in quarter-note beats.
  const start = Math.round(offset * sampleRate)
  const duration = options.duration ?? ((length - start) * bpm) / (60 * sampleRate)
  const frames = Math.min(length - start, Math.round((duration * 60 * sampleRate) / bpm))
  if (!Number.isFinite(duration) || duration < 0.01 || frames < sampleRate * 0.025)
    throw Error('Select a clip with at least 25 ms of audio.')
  if (frames > 600 * sampleRate || duration > 10 * bpm)
    throw Error('Split the clip into sections of 10 minutes or less.')
  signal?.throwIfAborted()
  const plan = { sampleRate, frames, duration, bpm, mode, grid }
  const worker = new Worker(new URL('./transcribe-worker.js', import.meta.url), { type: 'module' })
  let cancel, timer
  try {
    return await new Promise((resolve, reject) => {
      let pos = 0
      cancel = () => reject(signal.reason ?? new DOMException('Cancelled', 'AbortError'))
      signal?.addEventListener('abort', cancel, { once: true })
      timer = setTimeout(() => reject(Error('Transcription timed out. Try a shorter clip.')), 120000)
      worker.onerror = (e) => {
        e.preventDefault()
        reject(Error(e.message || 'Could not start the MIDI analysis worker.'))
      }
      worker.onmessageerror = () => reject(Error('Could not read the transcription.'))
      worker.onmessage = ({ data }) => {
        try {
          if (data.error) return reject(Error(data.error))
          if (data.result) {
            onProgress?.(1)
            return resolve(data.result)
          }
          if (data.progress != null) onProgress?.(data.progress)
          if (!data.more) return
          signal?.throwIfAborted()
          // One chunk in flight. At most 2 MiB of stereo PCM per message.
          const count = Math.min(262144, frames - pos)
          const channels = Array.from({ length: Math.min(2, numberOfChannels) }, (_, i) => {
            const chunk = new Float32Array(count)
            buffer.copyFromChannel(chunk, i, start + pos)
            return chunk
          })
          worker.postMessage(
            { channels },
            channels.map((c) => c.buffer),
          )
          pos += count
        } catch (err) {
          reject(err)
        }
      }
      worker.postMessage({ plan })
    })
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
    worker.terminate()
  }
}
