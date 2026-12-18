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
export async function captureMicrophone(ctx, inputId, stop, sourceStream) {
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
  const stream =
    sourceStream ||
    (await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(inputId ? { deviceId: { exact: inputId } } : {}),
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    }))
  let source,
    node,
    bytes = 0,
    stopping = false,
    ended = false,
    failure
  const parts = []
  function release() {
    stopping = true
    stream.getTracks().forEach((t) => t.stop())
    source?.disconnect()
    node?.disconnect()
    node?.port.close()
  }
  try {
    source = ctx.createMediaStreamSource(stream)
    node = new AudioWorkletNode(ctx, 'cure8-mic-tap', { numberOfOutputs: 1, outputChannelCount: [1] })
    source.connect(node)
    node.connect(ctx.destination)
    let finish
    const done = new Promise((resolve) => {
      finish = resolve
    })
    function interrupt() {
      if (!stopping && !ended) {
        ended = true
        stop()
      }
    }
    const tap = {
      peak: 0,
      maximum: 0,
      get seconds() {
        return bytes / (4 * ctx.sampleRate)
      },
      start(when) {
        node.port.postMessage({ start: Math.round(when * ctx.sampleRate) })
      },
      release,
      async finish() {
        stopping = true
        let timer
        try {
          node.port.postMessage('stop')
          await Promise.race([
            done,
            new Promise((resolve) => {
              timer = setTimeout(resolve, 2200)
            }),
          ])
          if (failure && !bytes) throw failure
          return wav(parts, bytes, ctx.sampleRate)
        } finally {
          clearTimeout(timer)
          release()
        }
      },
    }
    node.onprocessorerror = () => {
      failure = Error('Recording input stopped.')
      finish()
      interrupt()
    }
    node.port.onmessage = ({ data }) => {
      if (data.done) {
        finish()
        return
      }
      if (bytes >= 250000000) return
      const block = new Uint8Array(data.buffer, 0, data.used * 2)
      parts.push(block)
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
    return tap
  } catch (e) {
    release()
    throw e
  }
}
