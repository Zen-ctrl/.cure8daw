// Capture owns the original PCM. Analysis runs on private, transferable
// copies and may fail or be cancelled without interrupting the recording.
const liveBlock = 2048
const offlineBlock = liveBlock * 64
const abort = () => new DOMException('Take analysis cancelled.', 'AbortError')

function start(plan, receive) {
  let worker,
    timer,
    resolve,
    reject,
    draining = false,
    closed = false
  const result = new Promise((ok, no) => {
    resolve = ok
    reject = no
  })
  // A live worker can fail minutes before the caller asks for finish().
  // Mark the rejection handled now while keeping the error for that caller.
  result.catch(() => {})

  function close(error, value) {
    if (closed) return
    closed = true
    clearTimeout(timer)
    worker?.terminate()
    if (error) reject(error)
    else resolve(value)
  }
  const fail = (error) => close(error || Error('Take analysis failed.'))
  function watchdog(ms = plan.mode === 'live' ? 15000 : 120000) {
    if (closed) return
    clearTimeout(timer)
    timer = setTimeout(() => fail(Error('Take analysis timed out. Retry using the original audio.')), ms)
  }
  function post(data, transfers) {
    if (closed) return false
    try {
      if (data.finish) {
        // Earlier frames can still arrive. They should not postpone the
        // final deadline once the user has stopped recording.
        draining = true
        watchdog(8000)
      }
      worker.postMessage(data, transfers)
      return true
    } catch (error) {
      fail(error)
      return false
    }
  }
  try {
    if (!Number.isFinite(plan.rate) || plan.rate < 8000 || plan.rate > 192000)
      throw Error('Choose audio between 8 and 192 kHz.')
    if (plan.mode !== 'clean' && !(Number.isFinite(plan.bpm) && plan.bpm >= 20 && plan.bpm <= 999))
      throw Error('Check the project tempo.')
    worker = new Worker(new URL('./take-worker.js', import.meta.url), { type: 'module' })
    worker.onerror = (event) => {
      event.preventDefault?.()
      fail(Error(event.message || 'Could not start take analysis.'))
    }
    worker.onmessageerror = () => fail(Error('Could not read take analysis.'))
    worker.onmessage = ({ data }) => {
      if (closed) return
      try {
        if (data.error) return fail(Error(data.error))
        if (data.result) return close(null, data.result)
        if (!draining) watchdog()
        receive(data, post)?.catch?.(fail)
      } catch (error) {
        fail(error)
      }
    }
    watchdog()
    post({ plan })
  } catch (error) {
    fail(error)
  }
  return {
    result,
    post,
    fail,
    get draining() {
      return draining
    },
    get closed() {
      return closed
    },
  }
}

export function liveAnalysis(rate, bpm, onFrame, pitch) {
  let pending = 0
  const job = start({ mode: 'live', rate, bpm, pitch }, ({ frame }) => {
    pending--
    return onFrame?.(frame)
  })
  // Let the monitor switch to its post-recording fallback immediately.
  // It may itself have already closed or caused the original failure.
  if (onFrame)
    job.result.catch(async (error) => {
      if (error.name === 'AbortError') return
      try {
        await onFrame({ error: error.message || 'Live pitch unavailable.' })
      } catch {}
    })
  return {
    push(samples) {
      if (job.closed || job.draining) return false
      try {
        if (!(samples instanceof Int16Array) || samples.length % 2 || samples.length > liveBlock * 2)
          throw Error('Invalid stereo microphone block.')
        if (!samples.length) return true
        // Stop the optional preview instead of dropping samples and shifting
        // all subsequent note times. The recorded WAV is still complete.
        if (pending >= 64)
          throw Error('Live pitch could not keep up. Analyze the original take after recording.')
        const copy = new Int16Array(samples)
        pending++
        return job.post({ samples: copy }, [copy.buffer])
      } catch (error) {
        job.fail(error)
        return false
      }
    },
    finish() {
      if (!job.closed && !job.draining) job.post({ finish: true })
      return job.result
    },
    cancel() {
      job.fail(abort())
    },
  }
}

async function offline(buffer, mode, bpm, { signal, onProgress, pitch, sketch } = {}) {
  signal?.throwIfAborted()
  const { sampleRate: rate, length, numberOfChannels: count } = buffer ?? {}
  if (![1, 2].includes(count) || !Number.isSafeInteger(length) || length < 1)
    throw Error('Choose a mono or stereo recording.')
  // The tap stores up to 250 MB of stereo 16-bit PCM, plus its last block.
  if (length > 64000000) throw Error('Split the recording into smaller sections first.')
  let position = 0
  const job = start({ mode, rate, bpm, length, count, pitch, sketch }, async ({ more, progress }, post) => {
    if (mode === 'sketch' && progress != null) return onProgress?.(0.1 + 0.9 * progress)
    if (!more || position >= length) throw Error('Unexpected take analysis request.')
    await onProgress?.((position / length) * (mode === 'clean' ? 0.6 : mode === 'sketch' ? 0.1 : 1))
    signal?.throwIfAborted()
    if (job.closed) return
    // The worker requests the next slice only after consuming this one.
    const size = Math.min(offlineBlock, length - position)
    const channels = Array.from({ length: count }, (_, index) => {
      const copy = new Float32Array(size)
      buffer.copyFromChannel(copy, index, position)
      return copy
    })
    position += size
    post(
      { channels },
      channels.map((c) => c.buffer),
    )
  })
  const cancel = () => job.fail(signal.reason ?? abort())
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    const result = await job.result
    signal?.throwIfAborted()
    await onProgress?.(1)
    signal?.throwIfAborted()
    return result
  } finally {
    signal?.removeEventListener('abort', cancel)
  }
}

export const analyzeTake = (buffer, bpm, options) => offline(buffer, 'pitch', bpm, options)
// At 60 bpm the detector's beat offsets are seconds, independent of the project.
export const traceTake = (buffer, options) => offline(buffer, 'trace', 60, options)
export const cleanTake = (buffer, options) => offline(buffer, 'clean', undefined, options)
export const sketchTake = (buffer, bpm, options) => offline(buffer, 'sketch', bpm, options)
