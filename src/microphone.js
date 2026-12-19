const modules = new WeakMap()
function wav(parts, size, rate) {
  if (size === 0) throw Error('No signal arrived from the recording input.')
  const bytes = new Uint8Array(44 + size),
    view = new DataView(bytes.buffer)
  const tag = (i, s) => bytes.set(new TextEncoder().encode(s), i)
  tag(0, 'RIFF')
  view.setUint32(4, 36 + size, true)
  tag(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 2, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 4, true)
  view.setUint16(32, 4, true)
  view.setUint16(34, 16, true)
  tag(36, 'data')
  view.setUint32(40, size, true)
  let at = 44
  for (const block of parts) {
    bytes.set(block, at)
    at += block.length
  }
  return bytes
}
export async function captureMicrophone(ctx, inputId, stop, sourceStream, { audition = false, signal } = {}) {
  let stream = sourceStream,
    source,
    node,
    bytes = 0,
    stopping = false,
    released = false,
    interrupted = false,
    failure,
    timer,
    finish,
    result
  const parts = []
  const done = new Promise((resolve) => {
    finish = resolve
  })
  function requestStop() {
    if (stopping) return
    stopping = true
    // Also bound device lifetime on unplug, even if the project is busy
    // and the UI cannot call finish() immediately.
    if (!released)
      timer = setTimeout(() => {
        interrupted = true
        release()
      }, 2200)
    try {
      node?.port.postMessage('stop')
    } catch (error) {
      failure ??= error
      release()
    }
  }
  function release() {
    if (released) return
    released = true
    requestStop()
    clearTimeout(timer)
    finish()
    for (const t of stream?.getTracks() || []) {
      t.removeEventListener?.('ended', interrupt)
      t.stop()
    }
    source?.disconnect()
    node?.disconnect()
    node?.port.close()
  }
  function interrupt() {
    if (stopping) return
    interrupted = true
    requestStop()
    stop()
  }
  function fail(error) {
    if (released) return
    const notify = !stopping
    failure = error
    // A broken processor cannot flush. Release the device even if the UI
    // is busy and keep all the complete blocks for a later finish().
    release()
    if (notify) stop()
  }
  async function finalize() {
    if (audition) {
      release()
      throw Error('Preview audio is not recorded.')
    }
    requestStop()
    await done
    if (failure && !bytes) throw failure
    return wav(parts, bytes, ctx.sampleRate)
  }
  try {
    signal?.throwIfAborted()
    await ctx.resume()
    if (!modules.has(ctx))
      modules.set(
        ctx,
        ctx.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url)).catch((e) => {
          modules.delete(ctx)
          throw e
        }),
      )
    await modules.get(ctx)
    signal?.throwIfAborted()
    stream ??= await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(inputId ? { deviceId: { exact: inputId } } : {}),
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    })
    signal?.throwIfAborted()
    source = ctx.createMediaStreamSource(stream)
    node = new AudioWorkletNode(ctx, 'cure8-mic-tap', { numberOfOutputs: 1, outputChannelCount: [1] })
    const tap = {
      peak: 0,
      maximum: 0,
      get interrupted() {
        return interrupted || !!failure
      },
      get seconds() {
        return bytes / (4 * ctx.sampleRate)
      },
      start(when, live = false) {
        if (stopping) throw Error('Recording input stopped.')
        try {
          const start = Math.round(when * ctx.sampleRate)
          if (!Number.isSafeInteger(start)) throw Error('Invalid recording start time.')
          node.port.postMessage({ start, live })
        } catch (error) {
          release()
          throw error
        }
      },
      release,
      finish() {
        return (result ??= finalize())
      },
    }
    node.onprocessorerror = () => fail(Error('Recording input stopped.'))
    node.port.onmessageerror = () => fail(Error('Could not read recording input.'))
    node.port.onmessage = ({ data }) => {
      if (released) return
      if (data.done) return data.error ? fail(Error(data.error)) : release()
      if (bytes >= 250000000) return
      const block = new Uint8Array(data.buffer, 0, data.used * 2)
      if (!audition) parts.push(block)
      bytes += block.byteLength
      tap.peak = data.peak
      tap.maximum = Math.max(tap.maximum, tap.peak)
      // Analysis runs on a worker. Keep recording even if it disconnects.
      if (tap.onPcm)
        try {
          tap.onPcm(new Int16Array(data.buffer, 0, data.used))
        } catch {
          tap.onPcm = null
        }
      if (bytes >= 250000000) interrupt()
    }
    for (const tr of stream.getAudioTracks()) tr.addEventListener('ended', interrupt, { once: true })
    source.connect(node)
    node.connect(ctx.destination)
    return tap
  } catch (e) {
    release()
    throw e
  }
}
