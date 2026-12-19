import { chord, keys, pitchName, scales } from './music.js'
import { lockedPitch } from './scale-lock.js'

// Freeze the musical settings at the start of a take. Devices are deliberately
// kept outside this value so a saved project cannot open a hardware port.
export function performancePlan(project, settings = {}) {
  const mode = ['scale', 'triad', 'bassTriad', 'seventh'].includes(settings.mode) ? settings.mode : 'single'
  return {
    root: Number.isInteger(project.root) && keys[project.root] ? project.root : 0,
    scale: Object.hasOwn(scales, project.scale) ? project.scale : 'Major',
    mode,
    harmony: ['triad', 'bassTriad', 'seventh'].includes(mode),
    patch: ['lead', 'piano', 'bass', 'pad'].includes(settings.patch) ? settings.patch : 'lead',
    octave: [-2, -1, 0, 1, 2].includes(settings.octave) ? settings.octave : 0,
    fixed: settings.fixed === true,
    bend: ['smooth', 'free'].includes(settings.bend) ? settings.bend : 'off',
    range: [1, 2, 12].includes(settings.range) ? settings.range : 2,
    channel:
      Number.isInteger(settings.channel) && settings.channel >= 1 && settings.channel <= 16
        ? settings.channel
        : 1,
    dynamics: settings.dynamics === true,
  }
}

export function voicing(plan, detected) {
  if (!Number.isInteger(detected) || detected < 0 || detected > 127) return null
  const root =
    plan.mode === 'single'
      ? detected
      : lockedPitch({ snap: true, p: plan }, detected, { instrument: plan.patch })
  const pc = (((root - plan.root) % 12) + 12) % 12
  const stack = plan.harmony && chord(plan, scales[plan.scale].indexOf(pc), plan.mode === 'seventh')
  const offsets = stack ? stack.pitches.map((key) => key - stack.pitches[0]) : [0]
  let start = (plan.fixed ? 60 + (root % 12) : root) + 12 * plan.octave
  while (start + offsets.at(-1) > 127) start -= 12
  while (start < 0) start += 12
  const pitches = offsets.map((interval) => start + interval)
  if (plan.mode === 'bassTriad') {
    // Follow the sung register independently of the upper chord, staying
    // below the chord even if it has been shifted down an octave or two.
    const bass = Math.min(root, start) - 12
    if (bass >= 0) pitches.unshift(bass)
  }
  return { pitches, label: stack ? stack.label : pitchName(start) }
}

// Use the same mapping for a committed clip and for the live instrument.
// Keep original timing, attacks and dynamics even if two notes snap together.
export function playedNotes(notes, plan) {
  const mapped = []
  const pitchMap = new Map()
  for (const note of notes) {
    if (!pitchMap.has(note.pitch)) pitchMap.set(note.pitch, voicing(plan, note.pitch)?.pitches || [])
    for (const pitch of pitchMap.get(note.pitch)) {
      if (mapped.length >= 250000) throw Error('This voicing is too large. Your original MIDI is saved.')
      mapped.push({ ...note, pitch })
    }
  }
  return mapped
}

export function liveNote(frame, plan) {
  const n = frame?.notes?.at(-1)
  if (!n || n.pitch !== frame.pitch) return null
  const keys = voicing(plan, n.pitch)
  if (!keys) return null
  const input = Math.max(-100, Math.min(100, frame.cents || 0))
  // Taper the center to suppress tuning jitter while keeping the edges continuous.
  const cents =
    plan.bend === 'free'
      ? input
      : plan.bend === 'smooth'
        ? Math.sign(input) * Math.max(0, (Math.abs(input) - 18) / 82) * 100
        : 0
  return { ...keys, attack: n.start, velocity: n.velocity, cents }
}

// A virtual cable may reappear under All Inputs. Ignore only a single copy
// of each recently sent note on a matching port, leaving other keys alone.
const recent = []
export function voiceEcho(port, [status, pitch, velocity]) {
  if (!recent.length || !port.name) return false
  const now = performance.now()
  while (recent.length && now - recent[0].at > 100) recent.shift()
  const index = recent.findIndex(
    (e) => e.name === port.name && e.status === status && e.pitch === pitch && e.velocity === velocity,
  )
  if (index < 0) return false
  recent.splice(index, 1)
  return true
}

// Pitch bend is channel-wide. Use only an explicitly selected output and
// channel. End only our own notes, including on error, timeout or disconnect.
export function midiVoice(port, plan, warn) {
  const ch = plan.channel - 1
  let active = [],
    attack,
    bend = 8192,
    expression = 127,
    timer,
    closed = false
  function send(status, pitch, velocity) {
    port.send([status | ch, pitch, velocity])
    if (port.name && (status === 144 || status === 128)) {
      if (recent.length === 32) recent.shift()
      recent.push({ at: performance.now(), name: port.name, status: status | ch, pitch, velocity })
    }
  }
  function reset() {
    clearTimeout(timer)
    for (const pitch of active) {
      try {
        send(128, pitch, 0)
      } catch {}
    }
    active = []
    if (bend !== 8192) {
      try {
        send(224, 0, 64)
      } catch {}
      bend = 8192
    }
    if (expression !== 127) {
      try {
        send(176, 11, 127)
      } catch {}
      expression = 127
    }
    attack = undefined
  }
  function dispose() {
    if (closed) return
    closed = true
    port.removeEventListener?.('statechange', check)
    reset()
  }
  function failed() {
    dispose()
    warn?.('MIDI output unavailable. Local tracking continues.')
  }
  function check() {
    if (port.state === 'disconnected') failed()
  }
  port.addEventListener?.('statechange', check)
  check()
  return {
    update(note, peak) {
      if (closed) return
      if (!note) return reset()
      const retrigger =
        attack !== note.attack ||
        note.pitches.length !== active.length ||
        note.pitches.some((pitch, i) => pitch !== active[i])
      if (retrigger) reset()
      try {
        if (plan.bend !== 'off') {
          const value = Math.min(16383, 8192 + Math.round((8192 * note.cents) / (100 * plan.range)))
          if (Math.abs(value - bend) >= 32 || (value === 8192 && bend !== value)) {
            send(224, value & 127, value >> 7)
            bend = value
          }
        }
        if (plan.dynamics && Number.isFinite(peak)) {
          const value = Math.round(127 * Math.sqrt(Math.min(1, Math.max(0, peak))))
          if (Math.abs(value - expression) >= 3) {
            send(176, 11, value)
            expression = value
          }
        }
        if (retrigger) {
          attack = note.attack
          for (const pitch of note.pitches) {
            send(144, pitch, Math.max(1, Math.min(127, Math.round(127 * note.velocity))))
            active.push(pitch)
          }
        }
        clearTimeout(timer)
        timer = setTimeout(reset, 400)
      } catch {
        failed()
      }
    },
    release: reset,
    dispose,
  }
}
