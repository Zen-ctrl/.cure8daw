// Snapshot just the envelope, once per faded clip. Every voice in that clip
// shares this object, including notes with a release extending past the edge.
export function clipFade(c, secondsPerBeat) {
  const span = (v) => (Number.isFinite(v) && v > 0 ? Math.min(c.duration, v) * secondsPerBeat : 0)
  return {
    start: c.start * secondsPerBeat,
    duration: c.duration * secondsPerBeat,
    fadeIn: span(c.fadeIn),
    fadeOut: span(c.fadeOut),
    curveIn: c.curveIn,
    curveOut: c.curveOut,
  }
}

function edge(x, shape) {
  if (x <= 0) return 0
  if (x >= 1) return 1
  return shape === 'linear' ? x : Math.sin(x * Math.PI * 0.5)
}

export function fadeGain(fade, position) {
  const left = fade.fadeIn ? edge(position / fade.fadeIn, fade.curveIn) : 1
  const right = fade.fadeOut ? edge((fade.duration - position) / fade.fadeOut, fade.curveOut) : 1
  return left * right
}

// Split at both knees so a short edge and a long edge each get sufficient
// resolution. Piecewise ramps can abut on the audio clock without overlapping
// automation events. A linear fade gets a single exact ramp, sine fades up to
// 64 segments per edge. No timers run on the UI thread.
function schedule(param, fade, origin, at) {
  const endIn = fade.fadeIn,
    beginOut = fade.duration - fade.fadeOut
  let from = Math.max(0, at - origin)
  param.setValueAtTime(fadeGain(fade, from), at)
  for (const to of [Math.min(endIn, beginOut), Math.max(endIn, beginOut), fade.duration]) {
    if (to <= from) continue
    const rising = from < endIn
    const falling = to > beginOut
    if (!rising && !falling) {
      if (fade.fadeOut) param.setValueAtTime(1, origin + to)
    } else {
      const inRate = rising && (falling || fade.curveIn !== 'linear') ? 1 / fade.fadeIn : 0
      const outRate = falling && (rising || fade.curveOut !== 'linear') ? 1 / fade.fadeOut : 0
      const count = Math.max(1, Math.min(128, Math.ceil(64 * (to - from) * (inRate + outRate))))
      for (let i = 1; i <= count; i++) {
        const pos = i === count ? to : from + ((to - from) * i) / count
        param.linearRampToValueAtTime(fadeGain(fade, pos), origin + pos)
      }
    }
    from = to
  }
}

// Group voices before the mixer, without touching the source buffer, velocity,
// instrument ADSR, short anti-click ramps or the channel's existing effect tails.
// Each loop pass owns its own buses, so the next downbeat can be queued early.
export function fadeBus(ctx, pass, fade, dest, at, offline) {
  const buses = (pass.fadeBuses ??= new Map())
  let bus = buses.get(fade)
  if (!bus) {
    const node = ctx.createGain()
    const origin = pass.anchor + fade.start
    // Offline notes may be in arbitrary order. Live events arrive in time
    // order, and a seek or late scheduler tick must resume partway through.
    schedule(node.gain, fade, origin, offline ? Math.max(0, origin) : at)
    node.connect(dest)
    bus = {
      node,
      voices: 0,
      release() {
        if (--this.voices === 0) {
          node.disconnect()
          buses.delete(fade)
        }
      },
    }
    buses.set(fade, bus)
  }
  bus.voices++
  return bus
}
