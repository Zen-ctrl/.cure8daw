// The source offset always describes the lower boundary in the original
// recording. Direction and the timeline envelope are independent properties.
// Round the two boundaries separately so halves of a split meet on one frame.
export function clipWindow(buf, c, seconds) {
  const frame = (at) => Math.round(at * buf.sampleRate + 1e-7)
  const offset = c.offset || 0
  const start = frame(offset)
  const end = Math.max(start, seconds > 0 ? frame(offset + seconds) : buf.length)
  return { start, end, frames: end - start, reversed: c.reversed === true }
}

// Dragging a reversed right edge changes the lower source boundary. Keep the
// first sound where it was. Refuse to extend before the source recording.
export function trimAudioTail(c, oldDuration, newDuration, bpm, oldOffset = c.offset || 0) {
  if (!c.reversed || oldDuration === newDuration) return
  const offset = oldOffset + ((oldDuration - newDuration) * 60) / bpm
  if (offset < -1e-8) throw Error('The reversed clip already reaches the start of the recording.')
  if (offset > 1e6) throw Error('The resulting audio offset is too large.')
  c.offset = Math.max(0, offset)
}

// Never modify the decoded recording. Keep a bounded set of recent regions
// warm across seeks, loops, undo and duplicate clips. Large regions can also
// reuse the AudioBuffer already held by a live voice without retaining a
// second copy of a whole session after playback.
const regions = new WeakMap()
const recent = new Map()
const maxBytes = 64 * 1024 * 1024
let bytes = 0
function remember(buffer) {
  const size = buffer.numberOfChannels * buffer.length * Float32Array.BYTES_PER_ELEMENT
  if (size > maxBytes) return
  if (!recent.delete(buffer)) bytes += size
  recent.set(buffer, size)
  while (bytes > maxBytes || recent.size > 128) {
    const oldest = recent.keys().next().value
    bytes -= recent.get(oldest)
    recent.delete(oldest)
  }
}

export function playbackSource(ctx, buf, c, seconds) {
  if (!c.reversed) return { buffer: buf, offset: c.offset || 0, lead: 0 }
  const { start, end } = clipWindow(buf, c, seconds)
  const stop = Math.min(end, buf.length)
  if (stop <= start) return null
  // Silence at the original end belongs at the beginning in reverse. Don't
  // allocate an unbounded buffer of zeros for a clip extended beyond the file.
  const lead = (end - stop) / buf.sampleRate
  const span = (stop - start) / buf.sampleRate
  let entries = regions.get(buf)
  if (!entries) regions.set(buf, (entries = []))
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]
    const buffer = entry.ref.deref()
    if (!buffer) entries.splice(i, 1)
    else if (entry.from <= start && stop <= entry.to) {
      remember(buffer)
      return { buffer, offset: (entry.to - stop) / buf.sampleRate, lead, span }
    }
  }
  const buffer = ctx.createBuffer(buf.numberOfChannels, stop - start, buf.sampleRate)
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch)
    buf.copyFromChannel(data, ch, start)
    data.reverse()
    ctx.commitChannel?.(buffer, ch, data)
  }
  if (entries.length >= 64) entries.shift()
  entries.push({ ref: new WeakRef(buffer), from: start, to: stop })
  remember(buffer)
  return { buffer, offset: 0, lead, span }
}

// The transcription worker already pulls one chunk per channel at a time.
// Give it the same sample order as playback without copying the entire clip.
export function transcriptionSource(buf, c, seconds) {
  if (!c.reversed) return { buffer: buf, offset: c.offset || 0 }
  const { start, end, frames } = clipWindow(buf, c, seconds)
  return {
    offset: 0,
    buffer: {
      length: frames,
      sampleRate: buf.sampleRate,
      numberOfChannels: buf.numberOfChannels,
      copyFromChannel(target, channel, position = 0) {
        const high = end - position
        const low = Math.max(start, high - target.length)
        const stop = Math.min(buf.length, high)
        target.fill(0)
        if (stop <= low) return
        const region = target.subarray(high - stop, high - low)
        buf.copyFromChannel(region, channel, low)
        region.reverse()
      },
    },
  }
}
