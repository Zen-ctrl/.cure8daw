// The preview uses the measured window, never the pre-roll. Its source is
// independent of the transport, so closing it cannot stop a producer's take.
export function listenAlong({ getAudio, occupied, changed }) {
  let current,
    generation = 0
  function stop() {
    generation++
    const old = current
    current = null
    if (!old) return
    old.source.onended = null
    try {
      old.source.stop()
    } finally {
      old.source.disconnect()
      old.volume.disconnect()
      changed(false)
    }
  }
  async function arm() {
    stop()
    const token = generation
    if (occupied()) return null
    const ctx = getAudio()
    await ctx.resume()
    return (buffer, skip, peak) => {
      if (token !== generation || occupied() || ctx.state !== 'running') return false
      const duration = (buffer.length - skip) / buffer.sampleRate
      if (!(duration > 0) || peak == null || !Number.isFinite(peak)) return false
      const source = ctx.createBufferSource()
      const volume = ctx.createGain()
      const t = ctx.currentTime + 0.01
      const fade = Math.min(0.012, duration / 3)
      const level = Math.min(1, 10 ** ((-3 - peak) / 20))
      volume.gain.setValueAtTime(0, t)
      volume.gain.linearRampToValueAtTime(level, t + fade)
      volume.gain.setValueAtTime(level, t + duration - fade)
      volume.gain.linearRampToValueAtTime(0, t + duration)
      source.buffer = buffer
      source.connect(volume).connect(ctx.destination)
      current = { source, volume }
      source.onended = () => {
        if (current?.source === source) stop()
      }
      try {
        source.start(t, skip / buffer.sampleRate, duration)
        changed(true)
        return true
      } catch (e) {
        stop()
        throw e
      }
    }
  }
  return { arm, stop, playing: () => !!current }
}
