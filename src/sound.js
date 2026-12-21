import { clamp, bars } from './music.js'
import { sidechainSources } from './dynamics.js'
import { disposeProcessor, dynamicsReady, makeProcessor, needsDynamics, prepareDynamics } from './dynamics-node.js'
import { playbackSource } from './reverse-clip.js'
import { clipFade, fadeBus } from './fade-audio.js'
import { BackwardMix, backwardBeat, reverseRange, startBackward } from './backplay.js'
export const db = (x) => (x <= -60 ? 0 : 10 ** (x / 20))
export const media = new Map()
const TAU = Math.PI * 2
const waves = new Map(),
  impulses = new Map()
function noise(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0
    return seed / 2147483648
  }
}
// One shared 64K cycle with linear interpolation. The interpolation error for a
// normalized sine is below 1.2e-9. Keep phase in table indices to avoid repeated
// trig calls on the audio scheduling thread.
const cycle = new Float64Array(65537)
for (let i = 0; i < cycle.length; i++) cycle[i] = Math.sin((TAU * i) / 65536)
function sin(at) {
  const whole = Math.floor(at),
    index = whole & 65535
  return cycle[index] + (cycle[index + 1] - cycle[index]) * (at - whole)
}
function loopBounds(rate, hz) {
  return [Math.floor((Math.floor(hz * 0.5) * rate) / hz), Math.floor((Math.floor(hz * 1.9) * rate) / hz)]
}
function pitched(a, kind, rate, hz) {
  const step = (65536 * hz) / rate
  if (kind === 'piano') {
    const vibStep = Math.exp(-6 / rate),
      secondStep = Math.exp(-2 / rate),
      thirdStep = Math.exp(-3 / rate),
      decay = Math.exp(-1.27 / rate)
    let vibrato = (0.32 * 65536) / TAU,
      d2 = 0.24,
      d3 = 0.12,
      d = 1
    for (let i = 0; i < a.length; i++) {
      const p = i * step
      a[i] =
        (0.63 * sin(p + sin(p * 2) * vibrato) +
          d2 * sin(2.002 * p) +
          d3 * sin(3.01 * p) +
          0.1 * sin(0.998 * p)) *
        d
      vibrato *= vibStep
      d2 *= secondStep
      d3 *= thirdStep
      d *= decay
    }
    return
  }
  if (kind === 'pluck') {
    const thirdStep = Math.exp(-5 / rate),
      fifthStep = Math.exp(-8 / rate),
      decay = Math.exp(-2.9 / rate)
    let d3 = 0.29,
      d5 = 0.12,
      d = 1
    for (let i = 0; i < a.length; i++) {
      const p = i * step
      a[i] = (0.72 * sin(p) + d3 * sin(p * 3.001) + d5 * sin(p * 5.39)) * d
      d3 *= thirdStep
      d5 *= fifthStep
      d *= decay
    }
    return
  }
  if (kind === 'bass') {
    for (let i = 0; i < a.length; i++) {
      const p = i * step
      a[i] = 0.75 * sin(p) + 0.14 * sin(p * 2) + 0.09 * sin(p * 3)
    }
  } else if (kind === 'pad') {
    for (let i = 0; i < a.length; i++) {
      const p = i * step
      a[i] =
        0.29 * sin(p) + 0.2 * sin(0.995 * p) + 0.2 * sin(1.005 * p) + 0.12 * sin(p * 2) + 0.06 * sin(p * 3)
    }
  } else {
    for (let i = 0; i < a.length; i++) {
      const p = i * step,
        mod = sin(p * 2)
      a[i] =
        0.56 * sin(p + ((0.52 * 65536) / TAU) * mod) + 0.14 * sin(1.002 * p) + 0.18 * mod + 0.055 * sin(p * 3)
    }
  }
  // Fade detuned partials into the samples just before the loop start.
  const [start, end] = loopBounds(rate, hz),
    fade = Math.min(start, Math.floor(rate * 0.008))
  for (let i = 1; i <= fade; i++) {
    const mix = 0.5 + 0.5 * Math.cos((i * Math.PI) / fade)
    a[end - i] += (a[start - i] - a[end - i]) * mix
  }
}
let cachedSamples = 0
function sourceBuffer(ctx, kind, key) {
  const rate = ctx.sampleRate,
    id = rate + ':' + kind + ':' + key
  const cached = waves.get(id)
  if (cached) return cached
  const drum = kind === 'drums'
  const hz = 440 * 2 ** ((key - 69) / 12),
    dur = drum ? 0.84 : kind === 'piano' ? 4 : kind === 'pluck' ? 2.4 : 2
  const data = ctx.createBuffer(1, Math.ceil(rate * dur), rate),
    a = data.getChannelData(0)
  if (!drum) pitched(a, kind, rate, hz)
  else {
    const rng = noise(key),
      kick = key === 36 || key === 35,
      snare = [38, 39, 40].includes(key),
      hat = [42, 44, 46, 49, 51].includes(key)
    let last = 0
    for (let i = 0; i < a.length; i++) {
      const t = i / rate,
        r = rng(),
        high = r - last
      last = r
      if (kick)
        a[i] =
          (0.92 * Math.sin(298 * t + 31 * (1 - Math.exp(-39 * t))) + 0.24 * r * Math.exp(-490 * t)) *
          Math.exp(-8.6 * t)
      else if (snare)
        a[i] = 0.39 * Math.sin(t * 1160) * Math.exp(-22 * t) + (0.18 * high + 0.4 * r) * Math.exp(-16 * t)
      else if (hat) a[i] = 0.25 * high * Math.exp(-(key === 42 ? 58 : 10) * t)
      else a[i] = (0.46 * Math.sin(TAU * hz * t * 1.8) + 0.19 * r) * Math.exp(-9 * t)
    }
  }
  ctx.commitChannel?.(data, 0, a)
  // Limit sample memory even on 192 kHz interfaces.
  while (waves.size && (waves.size >= 166 || cachedSamples + data.length > 20 * 1024 * 1024)) {
    const oldest = waves.keys().next().value
    cachedSamples -= waves.get(oldest).length
    waves.delete(oldest)
  }
  cachedSamples += data.length
  waves.set(id, data)
  return data
}
function impulse(ctx) {
  if (impulses.has(ctx.sampleRate)) return impulses.get(ctx.sampleRate)
  const ir = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * 2.3), ctx.sampleRate),
    rng = noise(42)
  for (let ch = 0; ch < 2; ch++) {
    const a = ir.getChannelData(ch)
    for (let i = 0; i < a.length; i++) a[i] = i < 0.012 * ctx.sampleRate ? 0 : rng() * (1 - i / a.length) ** 3
    ctx.commitChannel?.(ir, ch, a)
  }
  impulses.set(ctx.sampleRate, ir)
  return ir
}
const level = (ctx, g = 1) => {
  const n = ctx.createGain()
  n.gain.value = g
  return n
}
export function audible(p, t) {
  return !t.mute && (!p.tracks.some((x) => x.solo) || t.solo)
}
function graph(ctx, p, active = null) {
  let solo = p.tracks.some((t) => t.solo)
  let masterGain = p.master
  const master = level(ctx, db(p.master)),
    peak = p.limiter ? makeProcessor(ctx, p, true) : null,
    limiter = peak ?? ctx.createDynamicsCompressor(),
    meter = ctx.createAnalyser()
  meter.fftSize = 256
  // Keep the original safety compressor for projects without peak limiting.
  if (!peak) {
    limiter.threshold.value = -3
    limiter.ratio.value = 16
    limiter.knee.value = 4
    limiter.attack.value = 0.004
    limiter.release.value = 0.15
  }
  master.connect(limiter).connect(meter).connect(ctx.destination)
  const room = ctx.createConvolver()
  room.buffer = impulse(ctx)
  room.connect(master)
  function channel(t, index) {
    if (active && !active.has(index)) return null
    const input = level(ctx),
      filter = ctx.createBiquadFilter(),
      vol = level(ctx),
      pan = ctx.createStereoPanner(),
      delay = ctx.createDelay(3),
      fb = level(ctx),
      wet = level(ctx),
      send = level(ctx),
      drive = ctx.createWaveShaper(),
      compressor = t.fx.compressor ? makeProcessor(ctx, t.fx) : null,
      meter = ctx.createAnalyser()
    meter.fftSize = 128
    filter.type = 'lowpass'
    delay.delayTime.value = Math.min(3, 45 / p.bpm)
    input.connect(filter).connect(drive)
    // Pan before entering a stereo processor. Expanding mono first changes
    // the pan law and raises even the dry signal by up to 6 dB.
    if (compressor) drive.connect(pan).connect(compressor).connect(vol).connect(meter)
    else drive.connect(vol).connect(pan).connect(meter)
    meter.connect(master)
    meter.connect(send).connect(room)
    meter.connect(wet).connect(delay).connect(master)
    delay.connect(fb).connect(delay)
    // A new waveshaper already passes input through. Some offline engines
    // cannot accept an explicit null curve on initialization.
    let prev = 0,
      lastVolume,
      gain,
      initial = true
    const values = new Float64Array(7)
    // Scheduling the same automation point repeatedly on every AudioParam
    // can saturate the audio thread during long fader drags.
    const at = (slot, a, x) => {
      if (initial) a.value = x
      else if (values[slot] !== x) a.setTargetAtTime(x, ctx.currentTime, 0.012)
      values[slot] = x
    }
    const apply = () => {
      const f = t.fx,
        volume = !t.mute && (!solo || t.solo) ? t.volume : -60
      if (volume !== lastVolume) {
        lastVolume = volume
        gain = db(volume)
      }
      at(0, filter.frequency, Math.min(ctx.sampleRate * 0.48, f.cutoff))
      at(1, filter.Q, f.resonance)
      at(2, vol.gain, gain)
      at(3, pan.pan, t.pan)
      at(4, wet.gain, f.delay)
      at(5, fb.gain, f.feedback)
      at(6, send.gain, f.reverb)
      initial = false
      if (prev !== f.drive) {
        prev = f.drive
        drive.curve = prev
          ? Float32Array.from({ length: 512 }, (_, i) => Math.tanh((i / 255.5 - 1) * (1 + prev * 12)) * 0.82)
          : null
      }
    }
    apply()
    return {
      track: t,
      tap: drive,
      compressor,
      input,
      meter,
      apply,
      disconnect: () => {
        disposeProcessor(compressor)
        ;[input, filter, drive, vol, pan, meter, delay, fb, wet, send].forEach((n) => n.disconnect())
      },
    }
  }
  const nodes = p.tracks.map(channel)
  // Connect after creating all strips so a later lane can key an earlier one.
  // The tap precedes every compressor, preventing cycles even in mutual routing.
  function connectKeys(first) {
    for (let i = first; i < nodes.length; i++) {
      const n = nodes[i]
      if (n?.compressor && n.track.fx.sidechain)
        nodes[n.track.fx.sidechain - 1]?.tap.connect(n.compressor, 0, 1)
    }
  }
  connectKeys(0)
  return {
    peak,
    nodes,
    meter,
    master,
    extend() {
      // Leave existing voices, effect tails and the master compressor connected.
      solo = p.tracks.some((t) => t.solo)
      const first = nodes.length
      while (nodes.length < p.tracks.length) nodes.push(channel(p.tracks[nodes.length], nodes.length))
      connectKeys(first)
      this.update()
    },
    update: () => {
      if (masterGain !== p.master) {
        masterGain = p.master
        master.gain.setTargetAtTime(db(p.master), ctx.currentTime, 0.01)
      }
      solo = p.tracks.some((t) => t.solo)
      nodes.forEach((n) => n?.apply())
    },
    dispose() {
      nodes.forEach((n) => n?.disconnect())
      if (peak) disposeProcessor(peak)
      else limiter.disconnect()
      ;[room, master, meter].forEach((n) => n.disconnect())
    },
  }
}
function collect(p, endBeat = Infinity, active = null, buffers = media) {
  const solo = active && p.tracks.some((t) => t.solo)
  const keys = active && sidechainSources(p)
  const max = active ? 120000 : Infinity
  let count = 0
  if (!active)
    for (const t of p.tracks) for (const c of t.clips) count += c.notes.length + (c.audioId ? 1 : 0)
  const all = new Array(count)
  let cursor = 0
  p.tracks.forEach((t, index) => {
    // A render has fixed mix state. Live playback queues even muted sources,
    // so unmuting or moving a fader can expose already sustained notes.
    if (active && !keys.has(index) && (t.mute || (solo && !t.solo) || t.volume <= -60)) return
    const before = cursor
    t.clips.forEach((c) => {
      if (c.start >= endBeat) return
      const fade = c.fadeIn > 0 || c.fadeOut > 0 ? clipFade(c, 60 / p.bpm) : null
      if (c.audioId && buffers.has(c.audioId)) {
        // Include the rendered release, without extending the visible clip,
        // project bar count or loop range.
        const duration = t.frozen ? (buffers.get(c.audioId).duration * p.bpm) / 60 : c.duration
        all[cursor++] = { index, start: c.start, duration, c }
        if (fade) all[cursor - 1].fade = fade
      }
      for (const n of c.notes) {
        if (n.start < c.duration && n.velocity > 0 && c.start + n.start < endBeat) {
          all[cursor++] = {
            index,
            start: c.start + n.start,
            duration: Math.min(n.duration, c.duration - n.start),
            n,
          }
          if (fade) all[cursor - 1].fade = fade
          if (cursor > max) break
        }
      }
      if (cursor > max) throw Error('Render up to 120,000 audible events at once.')
    })
    if (active && cursor > before) active.add(index)
  })
  all.length = cursor
  return all
}
export function events(p) {
  return collect(p).sort((a, b) => a.start - b.start)
}

function mergeEvents(all, added) {
  if (!added.length) return all
  if (!all.length || all.at(-1).start <= added[0].start) return all.concat(added)
  const merged = new Array(all.length + added.length)
  let i = 0,
    j = 0
  for (let k = 0; k < merged.length; k++) {
    if (j === added.length || (i < all.length && all[i].start <= added[j].start)) merged[k] = all[i++]
    else merged[k] = added[j++]
  }
  return merged
}

// A prior note can extend far beyond its start. Each block records its latest
// release so a seek skips expired blocks without dropping held notes or audio.
const block = 128
const timelineCache = new WeakMap()
function timeline(p) {
  const cached = timelineCache.get(p)
  if (cached) return cached
  const all = events(p)
  const result = { all, ends: null, length: 4 * bars(p) }
  // Without explicit invalidation independent API consumers get a fresh snapshot.
  if (timelineCache.has(p)) timelineCache.set(p, result)
  return result
}
function seek(index, from, active) {
  const { all } = index
  let lo = 0,
    hi = all.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (all[mid].start < from) lo = mid + 1
    else hi = mid
  }
  if (!lo) return 0
  // A straight play-through from beat zero never pays to build the seek index.
  if (!index.ends) {
    const ends = (index.ends = new Float64Array(Math.ceil(all.length / block)))
    for (let start = 0; start < all.length; start += block) {
      const stop = Math.min(all.length, start + block)
      let latest = 0
      for (let i = start; i < stop; i++) latest = Math.max(latest, all[i].start + all[i].duration)
      ends[start / block] = latest
    }
  }
  const ends = index.ends
  for (let i = 0; i < lo; i += block) {
    if (ends[i / block] <= from) continue
    const limit = Math.min(lo, i + block)
    for (let j = i; j < limit; j++) {
      const e = all[j]
      if (e.start + e.duration > from) active(e)
    }
  }
  return lo
}
function voice(ctx, dest, t, e, at, duration, elapsed = 0, offline = false, pass = null) {
  if (duration <= 0.001) return
  const src = ctx.createBufferSource(),
    amp = level(ctx),
    f = t.fx
  let offset = 0
  if (e.c) {
    const original = (pass?.buffers ?? media).get(e.c.audioId)
    if (!original) return
    if (e.c.reversed) {
      const source = playbackSource(ctx, original, e.c, duration + elapsed)
      if (!source) return
      const silence = Math.max(0, source.lead - elapsed)
      const played = Math.max(0, elapsed - source.lead)
      at += silence
      // A larger cached region may extend past this trim by many samples.
      duration = Math.min(duration - silence, source.span - played)
      src.buffer = source.buffer
      offset = source.offset + played
    } else {
      src.buffer = original
      offset = (e.c.offset || 0) + elapsed
    }
    if (duration <= 0 || offset >= src.buffer.duration) return
    duration = Math.min(duration, src.buffer.duration - offset)
    // A freeze already carries the instrument's envelopes. A second fade
    // would soften drum transients. Keep the usual short fade on a seek.
    if (!t.frozen || elapsed > 0) {
      amp.gain.setValueAtTime(0, at)
      amp.gain.linearRampToValueAtTime(1, at + Math.min(duration / 3, 0.005))
      amp.gain.setValueAtTime(1, at + duration * 0.7 + Math.max(0, duration * 0.3 - 0.008))
      amp.gain.linearRampToValueAtTime(0, at + duration)
    }
  } else {
    const drum = t.instrument === 'drums',
      kind = t.instrument === 'audio' ? 'piano' : t.instrument
    const key = e.n.pitch
    src.buffer = sourceBuffer(ctx, kind, key)
    src.loop = !['piano', 'pluck', 'drums'].includes(kind)
    if (src.loop) {
      const hz = 440 * 2 ** ((key - 69) / 12)
      const [start, end] = loopBounds(ctx.sampleRate, hz)
      src.loopStart = start / ctx.sampleRate
      src.loopEnd = end / ctx.sampleRate
      // Web Audio clamps offsets past the end of a loop buffer. Seek to the
      // same phase the sustained note had at this point in the arrangement.
      if (elapsed >= src.loopEnd)
        offset = src.loopStart + ((elapsed - src.loopStart) % (src.loopEnd - src.loopStart))
      else offset = elapsed
    }
    if (!src.loop && elapsed >= src.buffer.duration) return
    if (!src.loop) offset = elapsed
    const a = drum ? 0.001 : Math.max(0.002, Math.min(duration * 0.7, f.attack / 1000 - elapsed)),
      r = drum ? 0.36 : f.release / 1000,
      v = e.n.velocity * (drum ? 0.57 : 0.28)
    amp.gain.setValueAtTime(0, at)
    amp.gain.linearRampToValueAtTime(v, at + a)
    amp.gain.setValueAtTime(v, at + Math.max(a, duration))
    amp.gain.exponentialRampToValueAtTime(0.00001, at + Math.max(a, duration) + r)
    duration += r + 0.005
  }
  const bus = e.fade && fadeBus(ctx, pass, e.fade, dest, at, offline)
  src.connect(amp).connect(bus ? bus.node : dest)
  src.start(at, offset)
  src.stop(at + duration)
  if (!offline)
    src.onended = () => {
      src.disconnect()
      amp.disconnect()
      bus?.release()
    }
  return src
}
function stopSources(sources) {
  for (const src of sources) {
    try {
      src.stop()
    } catch {}
  }
  sources.clear()
}

function queueEvent(player, pass, e) {
  const ctx = player.ctx
  const original = pass.anchor + e.start * player.sec
  const at = Math.max(ctx.currentTime + 0.001, pass.anchor + pass.begin * player.sec, original)
  const elapsed = at - original
  const remaining = e.duration * player.sec - elapsed
  if (remaining <= 0.001) return
  const t = player.project.tracks[e.index]
  const src = voice(ctx, player.graph.nodes[e.index].input, t, e, at, remaining, elapsed, false, pass)
  if (!src) return
  player.voices.add(src)
  if (pass !== player) pass.sources.add(src)
  src.addEventListener('ended', () => player.voices.delete(src))
}

function scheduleWindow(player, pass, until) {
  const ctx = player.ctx
  if (pass.carry) {
    for (const e of pass.carry) queueEvent(player, pass, e)
    pass.carry = null
  }
  while (pass.cursor < player.all.length && player.all[pass.cursor].start < until)
    queueEvent(player, pass, player.all[pass.cursor++])
  pass.until = until
  if (!player.metro) return
  // On a delayed scheduler tick, do not stack clicks from missed beats.
  pass.click = Math.max(pass.click, Math.ceil((ctx.currentTime - pass.anchor - 0.02) / player.sec))
  while (pass.click < until) {
    const beat = pass.click++
    const o = ctx.createOscillator(),
      a = level(ctx, 0.07)
    const when = Math.max(ctx.currentTime, pass.anchor + beat * player.sec)
    o.frequency.value = beat % 4 ? 860 : 1360
    a.gain.setValueAtTime(0.07, when)
    a.gain.exponentialRampToValueAtTime(0.0001, when + 0.06)
    o.connect(a).connect(player.graph.master)
    player.clicks.add(o)
    if (pass !== player) pass.sources.add(o)
    o.onended = () => {
      o.disconnect()
      a.disconnect()
      player.clicks.delete(o)
    }
    o.start(when)
    o.stop(when + 0.065)
  }
}
function warm(ctx, p, e) {
  if (!e.n) return
  const kind = p.tracks[e.index].instrument
  sourceBuffer(ctx, kind === 'audio' ? 'piano' : kind, e.n.pitch)
}
const backwardMix = new BackwardMix()
export const audio = {
  ctx: null,
  playing: false,
  beat: 0,
  backward: false,
  preparing: false,
  looping: false,
  get loop() {
    return this.looping
  },
  set loop(value) {
    if (this.backwardSource && this.looping !== !!value) {
      // Rebase the cursor when leaving a loop after one or more passes.
      this.begin = this.now()
      this.anchor = Math.max(this.anchor, this.ctx.currentTime)
      this.backwardSource.loop = !!value
    }
    this.looping = !!value
  },
  metro: false,
  voices: new Set(),
  clicks: new Set(),
  invalidateBackward() {
    if (this.backward) this.stop()
    backwardMix.invalidate()
  },
  invalidate(p) {
    this.invalidateBackward()
    timelineCache.set(p, null)
  },
  // Only for edits that append whole tracks. Existing material and timing
  // must remain unchanged. Return false to use the normal edit/reseek path.
  appendTracks(p, first) {
    if (
      !this.playing ||
      this.backward ||
      this.recording ||
      p !== this.project ||
      60 / p.bpm !== this.sec ||
      first !== this.graph.nodes.length ||
      first >= p.tracks.length ||
      (!dynamicsReady(this.ctx) && needsDynamics(p)) ||
      this.graph.nodes.some((node, i) => node.track !== p.tracks[i])
    )
      return false
    // Advance an already-crossed loop boundary before changing its length.
    this.schedule()
    if (!this.playing) return false
    const added = events({ tracks: p.tracks.slice(first), bpm: p.bpm })
    for (const e of added) e.index += first
    const length = 4 * bars(p)
    if (this.next && this.end !== length) {
      // A longer song invalidates the queued downbeat at the old loop end.
      stopSources(this.next.sources)
      this.next = null
    }
    this.end = length
    this.graph.extend()
    this.all = mergeEvents(this.all, added)
    if (timelineCache.has(p)) timelineCache.set(p, { all: this.all, ends: null, length })
    // Fill only the new lanes in the previously scheduled windows. queueEvent
    // skips expired notes and resumes overlapping audio at the correct sample.
    for (const pass of [this, this.next]) {
      if (!pass) continue
      for (const e of added) {
        if (e.start >= pass.until) break
        queueEvent(this, pass, e)
        pass.cursor++
      }
    }
    this.schedule()
    return true
  },
  forEachInRange(p, from, to, callback) {
    if (!(to > from)) return
    const index = timeline(p),
      all = index.all
    const midi = (e) => {
      if (e.n) callback(e)
    }
    let cursor = seek(index, from, midi)
    while (cursor < all.length && all[cursor].start < to) midi(all[cursor++])
  },
  ensure() {
    return (this.ctx ??= new AudioContext({ latencyHint: 'interactive' }))
  },
  prepare(p) {
    if (needsDynamics(p)) return prepareDynamics(this.ensure())
  },
  async listen(t, pitches, velocity = 0.72, duration = 0.58) {
    const ctx = this.ensure()
    await ctx.resume()
    // Generate cold samples before picking the timestamp so a chord's notes
    // all sound together, including the first time a preset is auditioned.
    for (const pitch of pitches) sourceBuffer(ctx, t.instrument === 'audio' ? 'piano' : t.instrument, pitch)
    const at = ctx.currentTime + 0.006
    for (const pitch of pitches)
      voice(ctx, ctx.destination, t, { n: { pitch, velocity: velocity * 0.6 } }, at, duration)
  },
  now() {
    if (!this.playing) return this.beat
    if (this.backward) return backwardBeat(this)
    const beat = Math.max(this.begin, (this.ctx.currentTime - this.anchor) / this.sec)
    return this.loop && !this.recording && beat >= this.end ? beat % this.end : beat
  },
  stop(reset = false) {
    this.beat = reset ? 0 : this.now()
    this.playing = this.preparing = this.backward = false
    this.pendingPlay = null
    this.backwardSource = this.backwardRequest = null
    clearInterval(this.timer)
    stopSources(this.voices)
    stopSources(this.clicks)
    this.graph?.dispose()
    this.graph = this.project = this.all = this.carry = this.next = this.fadeBuses = null
  },
  async playBackward(p, from = this.now()) {
    if (this.recording) throw Error('Finish recording before playing backwards.')
    const range = reverseRange(p, media, from)
    this.stop()
    const request = (this.backwardRequest = {})
    const current = () => this.backwardRequest === request
    this.backward = this.preparing = true
    this.beat = range.begin
    try {
      await this.ensure().resume()
      if (!current()) return false
      const buffer = await backwardMix.prepare(p, range.end * range.sec, render, current)
      if (!current()) return false
      this.project = p
      this.all = timeline(p).all
      Object.assign(this, range)
      startBackward(this, buffer)
      this.preparing = false
      this.playing = true
      return true
    } catch (error) {
      if (!current()) return false
      this.stop()
      throw error
    }
  },
  play(p, from = this.beat) {
    this.stop()
    const ctx = this.ensure()
    ctx.resume().catch(console.error)
    // A project edit or undo can introduce a processor mid-playback.
    if (needsDynamics(p) && !dynamicsReady(ctx)) {
      const request = (this.pendingPlay = {})
      this.preparing = true
      this.beat = from
      return prepareDynamics(ctx)
        .then(() => {
          if (request === this.pendingPlay) this.play(p, from)
        })
        .catch((error) => {
          if (request !== this.pendingPlay) return
          this.stop()
          ;(this.onError ?? console.error)(error)
        })
    }
    const index = timeline(p)
    this.project = p
    this.sec = 60 / p.bpm
    this.end = index.length
    this.begin = from >= this.end ? 0 : Math.max(0, from)
    this.all = index.all
    this.carry = []
    this.cursor = seek(index, this.begin, (e) => this.carry.push(e))
    this.click = Math.ceil(this.begin)
    this.graph = graph(ctx, p)
    for (const e of this.carry) warm(ctx, p, e)
    const attack = this.begin + 0.055 / this.sec
    for (let i = this.cursor; i < this.all.length && this.all[i].start < attack; i++)
      warm(ctx, p, this.all[i])
    this.playing = true
    this.anchor = ctx.currentTime + 0.055 - this.begin * this.sec
    this.schedule()
    this.timer = setInterval(() => this.schedule(), 38)
  },
  schedule() {
    if (!this.playing || this.backward) return
    const ctx = this.ctx,
      canLoop = this.loop && !this.recording
    if (!this.metro && this.clicks.size) stopSources(this.clicks)
    if (!canLoop && this.next) {
      stopSources(this.next.sources)
      this.next = null
    }
    let now = Math.max(this.begin, (ctx.currentTime - this.anchor) / this.sec)
    if (now >= this.end && !this.recording) {
      if (!canLoop) {
        this.stop(true)
        return
      }
      const cycles = Math.floor(now / this.end)
      const ready = cycles === 1 && this.next
      this.anchor += cycles * this.end * this.sec
      this.begin = 0
      this.cursor = ready ? ready.cursor : 0
      this.click = ready ? ready.click : 0
      this.fadeBuses = ready ? ready.fadeBuses : null
      this.next = null
      now = Math.max(0, (ctx.currentTime - this.anchor) / this.sec)
    }
    const until = now + 0.24 / this.sec
    scheduleWindow(this, this, this.recording ? until : Math.min(until, this.end))
    if (canLoop && until > this.end) {
      // Start the next pass on the audio clock before the current one ends.
      // Delay and reverb tails survive the wrap, with no new startup delay.
      this.next ??= {
        anchor: this.anchor + this.end * this.sec,
        begin: 0,
        cursor: 0,
        click: 0,
        sources: new Set(),
      }
      scheduleWindow(this, this.next, until - this.end)
    }
  },
}
// Route MIDI voices straight to a mono recording. All channel processing
// (including pan, effects sends and master dynamics) stays in the live graph.
export async function renderInstrument(
  t,
  bpm,
  rate,
  start,
  frames,
  OfflineContext = globalThis.OfflineAudioContext,
) {
  const source = { ...t, mute: false, solo: false, volume: 0 }
  const sec = 60 / bpm
  const list = collect({ tracks: [source], bpm }, start + frames / (rate * sec), new Set())
  if (!list.some((e) => e.duration * sec > 0.001)) throw Error('Choose a track with audible MIDI notes.')
  const ctx = new OfflineContext(1, frames, rate)
  const pass = { anchor: -start * sec }
  for (const e of list)
    voice(ctx, ctx.destination, source, e, (e.start - start) * sec, e.duration * sec, 0, true, pass)
  return ctx.startRendering()
}
export async function render(
  p,
  rate = 44100,
  seconds = (bars(p) * 240) / p.bpm + 2.5,
  { OfflineContext = globalThis.OfflineAudioContext, buffers = media } = {},
) {
  if (seconds > 1800 || !Number.isFinite(seconds) || seconds <= 0)
    throw Error('Render a selection up to 30 minutes.')
  const sec = 60 / p.bpm,
    active = new Set()
  // Offline Web Audio schedules by timestamp. No timeline sort is required.
  const list = collect(p, seconds / sec, active, buffers)
  const ctx = new OfflineContext(2, Math.ceil(rate * seconds), rate)
  if (needsDynamics(p)) await prepareDynamics(ctx)
  const g = graph(ctx, p, active)
  const pass = { anchor: 0, buffers }
  try {
    for (const e of list) {
      const at = e.start * sec
      voice(ctx, g.nodes[e.index].input, p.tracks[e.index], e, at, e.duration * sec, 0, true, pass)
    }
    return await ctx.startRendering()
  } finally {
    g.dispose()
  }
}
function waveHeader(buf) {
  const frames = buf.length,
    bytes = new ArrayBuffer(44 + frames * 4),
    v = new DataView(bytes)
  const tag = (at, str) => [...str].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  tag(0, 'RIFF')
  v.setUint32(4, bytes.byteLength - 8, true)
  tag(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 2, true)
  v.setUint32(24, buf.sampleRate, true)
  v.setUint32(28, buf.sampleRate * 4, true)
  v.setUint16(32, 4, true)
  v.setUint16(34, 16, true)
  tag(36, 'data')
  v.setUint32(40, 4 * frames, true)
  return new Uint8Array(bytes)
}

// Shift the clamped sample into the nonnegative range before truncating.
// AudioBuffer samples are Float32, so this preserves the old round-to-nearest
// result including negative half ties. NaN and infinite input become silence.
function pcm16(x) {
  if (!Number.isFinite(x)) return 0
  if (x >= 1) return 32767
  if (x <= -1) return -32767
  return ((x * 32767 + 32767.5) | 0) - 32767
}
function* encode(buf) {
  const out = waveHeader(buf)
  const pcm = new DataView(out.buffer, 44)
  const left = buf.getChannelData(0)
  const right = buf.numberOfChannels === 1 ? left : buf.getChannelData(1)
  for (let offset = 0; offset < buf.length; offset += 65536) {
    const end = Math.min(offset + 65536, buf.length)
    for (let i = offset; i < end; i++) {
      const sample = pcm16(left[i])
      pcm.setInt16(4 * i, sample, true)
      pcm.setInt16(4 * i + 2, right === left ? sample : pcm16(right[i]), true)
    }
    if (end < buf.length) yield
  }
  return out
}

export function wav(buf) {
  const iterator = encode(buf)
  let part
  do part = iterator.next()
  while (!part.done)
  return part.value
}

// Give the UI and transport time between blocks on long mixdowns. A single
// output allocation avoids copying both channels through a worker.
export async function encodeMix(buf, pause = () =>
  globalThis.scheduler?.yield?.() ?? new Promise((resolve) => setTimeout(resolve, 0))) {
  const iterator = encode(buf)
  let deadline = performance.now() + 7
  for (;;) {
    const part = iterator.next()
    if (part.done) return part.value
    if (performance.now() >= deadline) {
      await pause()
      deadline = performance.now() + 7
    }
  }
}
