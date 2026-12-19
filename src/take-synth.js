// One normalized wave per monitor and one oscillator per chord tone. Only
// synthesized notes reach the destination. The microphone tap stays silent.
const sounds = {
  lead: { partials: [0, 1, 0.26, 0.38, 0.08, 0.12], rise: 0.006 },
  pad: { partials: [0, 1, 0.2, 0.09, 0.04, 0.02], rise: 0.055 },
  bass: { partials: [0, 1, 0.15, 0.07], rise: 0.004 },
  piano: { partials: [0, 1, 0.44, 0.21, 0.09, 0.03, 0.05], rise: 0.003, decay: 0.55 },
}

export function createTakeSynth(ctx, patch) {
  const { partials, rise, decay } = Object.hasOwn(sounds, patch) ? sounds[patch] : sounds.lead
  const wave = ctx.createPeriodicWave(new Float32Array(partials.length), Float32Array.from(partials))
  let held = null,
    tail = null,
    disposed = false

  // Each attack has a hard stop on the audio clock, even if the worker or
  // UI stalls. Web Audio replaces a pending stop when the next frame extends it.
  function fade(voice, at) {
    if (voice.until !== undefined) voice.level.gain.cancelScheduledValues(voice.until)
    voice.until = at
    voice.level.gain.setTargetAtTime(0, at, 0.005)
    for (const tone of voice.tones) tone.stop(at + 0.04)
  }

  function release() {
    if (!held) return
    const now = ctx.currentTime
    // A backlog can deliver several attacks in one render quantum. Let only
    // the previous chord ring into the new one, regardless of queue depth.
    if (tail && now < tail.until + 0.04) tail.level.gain.setValueAtTime(0, now)
    if (now < held.until) fade(held, now)
    tail = held
    held = null
  }

  function play(notes, attack, bend, gain, now) {
    const envelope = ctx.createGain(),
      level = ctx.createGain()
    envelope.gain.setValueAtTime(0, now)
    envelope.gain.linearRampToValueAtTime(0.11 / Math.sqrt(notes.length), now + rise)
    if (decay) envelope.gain.setTargetAtTime(0, now + rise, decay)
    level.gain.value = gain
    envelope.connect(level)
    const tones = notes.map((pitch) => {
      const tone = ctx.createOscillator()
      tone.setPeriodicWave(wave)
      tone.frequency.value = 440 * 2 ** ((pitch - 69) / 12)
      tone.detune.value = bend
      tone.connect(envelope)
      return tone
    })
    const voice = { tones, notes, level, attack, bend, gain }
    tones[0].onended = () => {
      if (held === voice) held = null
      if (tail === voice) tail = null
      for (const tone of tones) tone.disconnect()
      envelope.disconnect()
      level.disconnect()
    }
    for (const tone of tones) tone.start(now)
    fade(voice, now + 0.25)
    level.connect(ctx.destination)
    return voice
  }

  function update(frame) {
    if (disposed) return
    const { pitches, velocity, cents, attack } = frame ?? {}
    if (!Array.isArray(pitches) || !Number.isFinite(velocity) || velocity <= 0) return release()
    const notes = []
    for (const pitch of pitches) {
      if (Number.isInteger(pitch) && pitch >= 0 && pitch <= 127 && !notes.includes(pitch)) notes.push(pitch)
      if (notes.length === 4) break
    }
    if (!notes.length) return release()
    const now = ctx.currentTime,
      bend = Number.isFinite(cents) ? Math.max(-100, Math.min(100, cents)) : 0,
      gain = Math.min(1, velocity)
    if (
      !held ||
      now >= held.until ||
      attack !== held.attack ||
      notes.length !== held.notes.length ||
      notes.some((pitch) => !held.notes.includes(pitch))
    ) {
      release()
      held = play(notes, attack, bend, gain, now)
      return
    }
    // Refresh the deadline less often than the roughly 11 ms live frames.
    if (held.until - now < 0.18) fade(held, now + 0.25)
    if (gain !== held.gain) {
      held.level.gain.setTargetAtTime(gain, now, 0.012)
      held.gain = gain
    }
    if (bend !== held.bend) {
      for (const tone of held.tones) tone.detune.setTargetAtTime(bend, now, 0.008)
      held.bend = bend
    }
  }

  return {
    update,
    release,
    dispose() {
      disposed = true
      release()
    },
  }
}
