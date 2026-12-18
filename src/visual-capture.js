// Only the stage canvas and the already playing master bus enter the capture.
// No screen capture, input device, project content or provider access is needed.
const formats = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
export const videoFormat = () =>
  globalThis.MediaRecorder && formats.find((s) => MediaRecorder.isTypeSupported(s))
export async function still(canvas) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw Error('Could not take a snapshot.')
  return new Uint8Array(await blob.arrayBuffer())
}
export function recordVisual(canvas, audio, compact = false) {
  const mimeType = videoFormat()
  const graph = audio.graph
  if (!audio.playing || !graph) throw Error('Start playback before recording the animation.')
  if (!mimeType || !canvas.captureStream) throw Error('Video capture is unavailable on this device.')
  const bus = graph.meter
  const destination = bus.context.createMediaStreamDestination()
  let recorder,
    stream,
    clock,
    timeout,
    resolve,
    reject,
    ended = false
  const result = new Promise((a, b) => {
    resolve = a
    reject = b
  })
  const parts = []
  let bytes = 0
  function cleanup() {
    clearInterval(clock)
    clearTimeout(timeout)
    try {
      bus.disconnect(destination)
    } catch {}
    for (const item of [...(stream?.getTracks() || []), ...destination.stream.getTracks()]) item.stop()
  }
  function stop() {
    if (ended) return
    ended = true
    if (recorder.state !== 'inactive') recorder.stop()
    cleanup()
  }
  try {
    stream = canvas.captureStream(30)
    stream.addTrack(destination.stream.getAudioTracks()[0])
    bus.connect(destination)
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: compact ? 2000000 : 5300000,
      audioBitsPerSecond: compact ? 160000 : 192000,
    })
    recorder.ondataavailable = ({ data }) => {
      if (data.size) {
        parts.push(data)
        bytes += data.size
        if (bytes >= 72 * 1024 * 1024) stop()
      }
    }
    recorder.onerror = (e) => {
      reject(e.error || Error('WebM encoding failed.'))
      stop()
    }
    recorder.onstop = async () => {
      cleanup()
      try {
        if (!bytes) throw Error('No frames recorded. Try a longer take.')
        resolve(new Uint8Array(await new Blob(parts, { type: mimeType }).arrayBuffer()))
      } catch (e) {
        reject(e)
      }
    }
    recorder.start(500)
    timeout = setTimeout(stop, compact ? 240000 : 60000)
    clock = setInterval(() => {
      if (audio.graph !== graph || !audio.playing) stop()
    }, 80)
  } catch (e) {
    cleanup()
    throw e
  }
  return { graph, stop, result, start: performance.now() }
}
