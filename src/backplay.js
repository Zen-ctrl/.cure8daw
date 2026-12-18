// Backwards listening uses the actual post-effects mix. Play back to beat
// zero from the last audible clip boundary, excluding export padding.
export function reverseRange(p, media, from) {
  const sec = 60 / p.bpm,
    solo = p.tracks.some((t) => t.solo)
  let end = 0
  for (const t of p.tracks) {
    if (t.mute || t.volume <= -60 || (solo && !t.solo)) continue
    for (const c of t.clips) {
      if (c.start + c.duration <= end) continue
      if (media.has(c.audioId) || c.notes.some((n) => n.velocity > 0 && n.start < c.duration))
        end = c.start + c.duration
    }
  }
  if (!end) throw Error('Add or unmute a clip to play backwards.')
  if (!(sec > 0) || !Number.isFinite(end * sec) || end * sec > 600)
    throw Error('Backwards playback supports mixes up to 10 minutes. You can also reverse individual clips.')
  if (!Number.isFinite(from)) throw Error('Choose a position on the timeline.')
  return { sec, end, begin: from > 0 ? Math.min(from, end) : end }
}

// One stereo mix at 44.1 kHz, at most 202 MiB. An OfflineAudioContext that
// has started cannot be aborted. Serialize renders and drop superseded
// requests before starting any new work, even on rapid seeks across tabs.
export class BackwardMix {
  ready = new WeakMap()
  idle = Promise.resolve()
  invalidate() {
    this.ready = new WeakMap()
  }
  prepare(p, seconds, render, current) {
    const cached = this.ready.get(p)
    if (cached?.seconds === seconds) {
      // A new seek while the same mix is rendering can share that render.
      // Each caller checks its own token again before starting playback.
      if (!cached.buffer) cached.current = current
      return cached.buffer || cached.job
    }
    this.invalidate()
    const generation = this.ready
    const entry = { seconds, current }
    generation.set(p, entry)
    const wanted = () => this.ready === generation && entry.current()
    entry.job = this.idle.then(async () => {
      try {
        if (!wanted()) return null
        const buffer = await render(p, 44100, seconds)
        if (!wanted()) return null
        // Only reverse the freshly rendered mix, never the original recordings.
        for (let ch = 0; ch < buffer.numberOfChannels; ch++) buffer.getChannelData(ch).reverse()
        entry.buffer = buffer
        return buffer
      } finally {
        if (!entry.buffer) generation.delete(p)
        entry.job = entry.current = null
      }
    })
    // The next render may proceed even if an earlier request failed.
    this.idle = entry.job.then(
      () => {},
      () => {},
    )
    return entry.job
  }
}

export function backwardBeat(player) {
  const remaining = player.begin - Math.max(0, player.ctx.currentTime - player.anchor) / player.sec
  if (!player.loop || remaining > 0) return Math.max(0, remaining)
  return player.end + (remaining % player.end)
}

export function startBackward(player, buffer) {
  const { ctx, end, begin, sec } = player
  const source = ctx.createBufferSource(),
    master = ctx.createGain(),
    meter = ctx.createAnalyser()
  player.graph = {
    master,
    meter,
    nodes: [],
    update: () => player.invalidateBackward(),
    dispose() {
      source.onended = null
      source.disconnect()
      master.disconnect()
      meter.disconnect()
    },
  }
  meter.fftSize = 256
  source.buffer = buffer
  // render() rounds up to a whole frame. Keep the cursor on musical time
  // rather than accumulating a fractional timing error on every wrap.
  source.loopStart = Math.max(0, buffer.duration - end * sec)
  source.loopEnd = buffer.duration
  source.loop = player.loop
  player.backwardSource = source
  player.voices.add(source)
  source.onended = () => {
    if (player.backwardSource === source) player.stop(true)
  }
  source.connect(master).connect(meter).connect(ctx.destination)
  player.anchor = Math.ceil((ctx.currentTime + 0.012) * ctx.sampleRate) / ctx.sampleRate
  master.gain.setValueAtTime(0, player.anchor)
  master.gain.linearRampToValueAtTime(1, player.anchor + Math.min(0.003, (begin * sec) / 3))
  source.start(player.anchor, Math.max(0, buffer.duration - begin * sec))
}
