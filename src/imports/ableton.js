import { db, instrument, isTrue, label, number, parseXml, session, sliceNotes, track } from './common.js'

// Read the shape of a set, never gate on Creator or MajorVersion. A Live 8
// mixer serializes the starting value as an event at a large negative time.
// When both forms exist a modern Manual wins, even if it appears first.
function mixerSetting(stack, tag, a, source, master, rootDepth) {
  const event = tag !== 'Manual'
  const edge = stack.length - (event ? 3 : 1)
  if (stack[edge - 1] !== 'Mixer') return
  if (event && (stack[edge + 1] !== 'ArrangerAutomation' || stack[edge + 2] !== 'Events')) return
  const chain = stack[edge - 2]
  const owner = edge - (chain === 'DeviceChain' || chain === 'MasterChain' ? 3 : 2)
  const channel = stack[owner]
  const main =
    (channel === 'MainTrack' || channel === 'MasterTrack') &&
    owner === rootDepth + 1 &&
    (stack[owner - 1] === 'LiveSet' || stack[owner - 1] === 'LiveClip')
  if (!main && owner !== source?.depth) return
  const dest = main ? master : source.mix
  const param = stack[edge]
  if (param !== 'Volume' && !(main ? param === 'Tempo' : param === 'Speaker' || param === 'Pan')) return
  const time = event ? number(a.Time, 0) : Infinity
  if ((event && time > 0) || time < (dest[param]?.time ?? -Infinity)) return
  if (param === 'Speaker' && !['true', 'false', '1', '0'].includes(a.Value)) return
  const value = param === 'Speaker' ? isTrue(a.Value) : number(a.Value, NaN)
  if (!Number.isNaN(value)) dest[param] = { value, time }
}

// Numeric ScaleInformation.Name is an index in Live's scale chooser, not
// an index in cure8daw's scale selector. Keep unsupported scales explicit.
const scaleNames = new Map([
  ['0', 'Major'],
  ['1', 'Minor'],
  ['2', 'Dorian'],
  ['3', 'Mixolydian'],
  ['4', 'Lydian'],
  ['5', 'Phrygian'],
  ['6', 'Locrian'],
  ['10', 'Blues'],
  ['11', 'Minor pentatonic'],
  ['12', 'Major pentatonic'],
  ['13', 'Harmonic minor'],
  ['14', 'Harmonic major'],
  ['17', 'Melodic minor'],
])
for (const scale of [...scaleNames.values()]) scaleNames.set(scale.toLowerCase(), scale)
scaleNames.set('minor blues', 'Blues')
scaleNames.set('natural minor', 'Minor')

// Legacy FileRef has RelativePathElement Dir="..." entries plus a separate
// Name. Forward only individual path components. The shared resolver still
// decides which files may be opened and verifies root confinement.
function component(s) {
  return s && s.length <= 255 && !/[\\/:\x00-\x1f]/.test(s) && !/[. ]$/.test(s)
}
function fileReference(ctx, c) {
  if (c.relativePath || !c.fileName) return
  if (!component(c.fileName) || c.unsafeParts) {
    ctx.warn('Some Live sample path components were invalid and ignored.')
    return
  }
  const relative = [...(c.parts || []), c.fileName].join('/')
  if (relative.length <= 2048) c.relativePath = relative
  else ctx.warn('A Live sample path was too long and ignored.')
}

// Arrangement spans are beats. Unwarped audio loop markers and offsets
// are seconds. Do these conversions after reading the master tempo, which
// is normally written after all regular tracks.
function prepare(ctx, c) {
  const rate = c.audio && !c.warped ? ctx.project.bpm / 60 : 1
  c.rate = rate
  if (c.audio) fileReference(ctx, c)
  if (c.stop != null) c.length = c.stop - c.start
  else if (!(c.length > 0)) {
    const end = !c.loop && c.out > c.begin ? c.out : c.end
    c.length = (end - c.begin) * rate
    if (!(c.length > 0)) {
      const tail = c.notes.reduce((n, e) => Math.max(n, e.start + e.duration), 0)
      c.length = Math.max(4, tail - c.begin)
      ctx.warn('Some Live clips lacked end markers. Their lengths were estimated.')
    }
  }
  if (c.slot < 0 && c.start < 0) {
    c.length += c.start
    c.relative -= c.start / rate
    c.start = 0
    ctx.warn('Live clips before beat zero were trimmed at the project start.')
  }
  if (!(c.length > 0 && c.length + (c.slot < 0 ? c.start : 0) <= 262144)) {
    ctx.warn('Some clips had unsupported positions or lengths and were skipped.')
    return false
  }
  return true
}

function audioOffset(c, beat, bpm) {
  if (!c.warped) return beat
  if (c.markers.length < 2) return (beat * 60) / bpm
  let i = 1
  while (i + 1 < c.markers.length && c.markers[i].beat < beat) i++
  const a = c.markers[i - 1],
    b = c.markers[i]
  return a.sec + ((beat - a.beat) * (b.sec - a.sec)) / (b.beat - a.beat || 1)
}

function place(ctx, t, c, start) {
  const notes = []
  const loop = c.loop && c.end - c.begin >= 1 / 960
  let from = c.begin + c.relative
  if (loop && from >= c.end) from = c.begin + ((from - c.begin) % (c.end - c.begin))
  const bpm = ctx.project.bpm
  let elapsed = 0
  if (c.audio) c.markers.sort((a, b) => a.beat - b.beat)
  while (elapsed < c.length - 1e-7) {
    ctx.guard()
    const length = loop ? Math.min(c.length - elapsed, (c.end - from) * c.rate) : c.length - elapsed
    if (!(length > 0)) break
    if (c.audio) {
      // A negative offset is pre-roll silence before the source file begins.
      ctx.guard(c.markers.length)
      const offset = audioOffset(c, from, bpm)
      const silence = Math.max(0, (-offset * bpm) / 60)
      if (length > silence)
        ctx.emit(t, {
          name: c.name,
          start: start + elapsed + silence,
          duration: length - silence,
          notes: [],
          audioPath: c.relativePath || c.absolutePath || 'Missing sample',
          offset: Math.max(0, offset),
          _absolute: c.absolutePath,
          _core: c.core,
        })
    } else sliceNotes(ctx, c.notes, notes, from, length, elapsed)
    elapsed += length
    from = c.begin
    if (!loop) break
  }
  if (!c.audio) ctx.emit(t, { name: c.name, start, duration: c.length, notes })
}

export function live(buffer, name) {
  const ctx = session(name)
  const sources = [],
    groupsById = new Map()
  const master = {}
  let source, clip, key, keyNotes
  let tonic,
    scale,
    inKey = true
  let slot = -1,
    arrange = false,
    scenes = false,
    count = 0,
    rawNotes = 0,
    hasAudio = false
  let rootOk = false
  let rootDepth = -1
  let groups = 0
  function openTrack(depth, tag, id, audio) {
    if (tag === 'GroupTrack' ? ++groups > 512 : sources.length >= 512)
      throw new Error('Too many Live tracks.')
    source = { depth, tag, id, audio, clips: [], mix: {}, group: '-1' }
    slot = -1
  }
  parseXml(
    buffer,
    (tag, a, stack) => {
      const depth = stack.length
      const parent = stack[depth - 1],
        grand = stack[depth - 2]
      const value = a.Value
      if (!depth && tag !== 'Ableton' && tag !== 'LiveSet' && tag !== 'LiveClip')
        throw new Error('Expected Ableton Live project XML.')
      if ((tag === 'LiveSet' || tag === 'LiveClip') && (!depth || parent === 'Ableton')) {
        rootOk = true
        rootDepth = depth
        return
      }
      const top = depth === rootDepth + 1 && (parent === 'LiveSet' || parent === 'LiveClip')
      if (top && tag === 'InKey') inKey = isTrue(value)
      if (
        parent === 'ScaleInformation' &&
        depth === rootDepth + 2 &&
        (grand === 'LiveSet' || grand === 'LiveClip')
      ) {
        if (tag === 'RootNote' || tag === 'Root') tonic = number(value, -1)
        if (tag === 'Name') scale = value
      }
      if (tag === 'Manual' || tag === 'FloatEvent' || tag === 'BoolEvent')
        mixerSetting(stack, tag, a, source, master, rootDepth)
      if (
        !source &&
        (top ||
          (parent === 'Tracks' &&
            depth === rootDepth + 2 &&
            (grand === 'LiveSet' || grand === 'LiveClip'))) &&
        (tag === 'AudioTrack' || tag === 'MidiTrack' || tag === 'GroupTrack')
      ) {
        openTrack(depth, tag, a.Id, tag === 'AudioTrack')
        return
      }
      // A standalone clip fragment can be opened without fabricating a
      // device chain. Only accept direct children of the document wrapper.
      if (
        !source &&
        (top || (parent === 'Ableton' && depth === 1)) &&
        (tag === 'MidiClip' || tag === 'AudioClip')
      ) {
        rootOk = true
        openTrack(depth - 1, 'Standalone', undefined, tag === 'AudioClip')
      }
      if (!source) return
      const level = depth - source.depth
      if (level === 1 && tag === 'TrackGroupId') source.group = value
      if (level === 1 && tag === 'Name' && value) source.name = label(value)
      if (level === 2 && parent === 'Name' && value) {
        if (tag === 'UserName') source.userName = label(value)
        if (tag === 'EffectiveName') source.name = label(value)
      }
      if (
        tag === 'SoloSink' &&
        parent === 'Mixer' &&
        (level === 2 || (level === 3 && grand === 'DeviceChain'))
      )
        source.solo = isTrue(value)
      if (source.tag === 'GroupTrack') return
      if (tag === 'DrumGroupDevice') source.kit = true
      if (
        tag === 'ClipSlot' &&
        (parent === 'ClipSlotList' || parent === 'ClipSlots') &&
        !stack.includes('FreezeSequencer') &&
        !stack.includes('Devices')
      )
        slot++
      if (tag === (source.audio ? 'AudioClip' : 'MidiClip') && !clip) {
        if (stack.includes('TakeLanes') || stack.includes('FreezeSequencer') || stack.includes('Devices'))
          return
        const sessionClip =
          stack.includes('ClipSlotList') || stack.includes('ClipSlot') || stack.includes('ClipSlots')
        if (
          !sessionClip &&
          level !== 1 &&
          !stack.includes('ArrangerAutomation') &&
          !stack.includes('MainSequencer') &&
          !stack.includes('ClipTimeable')
        ) {
          ctx.warn('Some Live clips were in unsupported containers and skipped.')
          return
        }
        if (++count > 40000) throw new Error('Too many Live clips.')
        clip = {
          depth,
          tag,
          audio: source.audio,
          slot: sessionClip ? Math.max(0, slot) : -1,
          start: number(a.Time),
          length: number(a.Duration),
          begin: 0,
          end: 0,
          relative: 0,
          notes: [],
          markers: [],
          warped: true,
        }
        return
      }
      if (
        !clip ||
        stack.includes('Devices') ||
        stack.includes('TakeLanes') ||
        stack.includes('FreezeSequencer')
      )
        return
      if (depth === clip.depth + 1) {
        if (tag === 'Name') clip.name = label(value)
        if (tag === 'CurrentStart') clip.start = number(value, clip.start)
        if (tag === 'CurrentEnd') clip.stop = number(value, null)
        if (tag === 'Disabled') clip.disabled = isTrue(value)
        if (tag === 'IsWarped') clip.warped = isTrue(value)
      }
      if (parent === 'Loop' && depth === clip.depth + 2) {
        if (tag === 'LoopStart') clip.begin = number(value)
        if (tag === 'LoopEnd') clip.end = number(value)
        if (tag === 'OutMarker') clip.out = number(value)
        if (tag === 'StartRelative') clip.relative = number(value)
        if (tag === 'LoopOn') clip.loop = isTrue(value)
      }
      if (clip.audio) {
        if (parent === 'FileRef' && grand === 'SampleRef' && depth === clip.depth + 3) {
          if (tag === 'RelativePath' && value?.length <= 2048) clip.relativePath = value
          if (tag === 'Path' && value?.length <= 2048) clip.absolutePath = value
          if (tag === 'Name') clip.fileName = value?.slice(0, 256)
          if (tag === 'LivePackName' && value === 'Core Library') clip.core = true
          if (tag === 'RelativePathType' && value === '5') clip.core = true
        }
        if (
          tag === 'RelativePathElement' &&
          parent === 'RelativePath' &&
          grand === 'FileRef' &&
          stack[depth - 3] === 'SampleRef' &&
          depth === clip.depth + 4
        ) {
          clip.parts ??= []
          if (!component(a.Dir) || clip.parts.length >= 64) clip.unsafeParts = true
          else clip.parts.push(a.Dir)
        }
        if (parent === 'WarpMarkers' && tag === 'WarpMarker') {
          ctx.guard()
          clip.markers.push({ beat: number(a.BeatTime), sec: number(a.SecTime) })
        }
        return
      }
      if (tag === 'KeyTrack') {
        keyNotes = []
        key = number(a.MidiKey, -1)
      }
      if (tag === 'MidiKey' && parent === 'KeyTrack') key = number(value, -1)
      if (tag === 'MidiNoteEvent' && a.IsEnabled !== 'false' && a.IsEnabled !== '0') {
        const probability = number(a.Probability, 1)
        if (probability <= 0) return
        if (probability < 1) ctx.warn('Live notes with nonzero chance play on every pass.')
        if (++rawNotes > 300000) throw new Error('Too many source notes in Live set.')
        const n = {
          start: number(a.Time),
          duration: number(a.Duration, 0.25),
          velocity: number(a.Velocity, 100) / 127,
        }
        if (keyNotes) keyNotes.push(n)
        else if (parent === 'Notes') {
          const pitch = number(a.MidiKey ?? a.Pitch, -1)
          if (Number.isInteger(pitch) && pitch >= 0 && pitch <= 127) clip.notes.push({ ...n, pitch })
          else ctx.warn('Some Live notes lacked a usable pitch and were skipped.')
        }
      }
    },
    (tag, stack) => {
      if (clip && tag === 'KeyTrack' && keyNotes) {
        if (Number.isInteger(key) && key >= 0 && key < 128)
          for (const n of keyNotes) clip.notes.push({ ...n, pitch: key })
        else if (keyNotes.length) ctx.warn('Some Live notes lacked a usable pitch and were skipped.')
        keyNotes = null
      }
      if (clip && tag === clip.tag && stack.length === clip.depth) {
        if (!clip.disabled) source.clips.push(clip)
        if (source.tag === 'Standalone') {
          source.name = clip.name
          sources.push(source)
          source = null
        }
        clip = null
      }
      if (source && tag === source.tag && stack.length === source.depth) {
        if (tag === 'GroupTrack') groupsById.set(source.id, source)
        else sources.push(source)
        source = null
      }
    },
  )
  if (!rootOk) throw new Error('This Ableton file is not a Live Set or Live Clip.')
  if (inKey && Number.isInteger(tonic) && tonic >= 0 && tonic < 12 && scale != null) {
    const known = scaleNames.get(scale.trim().toLowerCase())
    if (known) {
      ctx.project.root = tonic
      ctx.project.scale = known
    } else ctx.warn('Unrecognized Live scale. Review the project key.')
  }
  const bpm = master.Tempo?.value
  if (bpm >= 20 && bpm <= 999) ctx.project.bpm = bpm
  else if (bpm != null) ctx.warn('Tempo out of range. Using 120 BPM.')
  else ctx.warn('No master tempo found. Using 120 BPM.')
  if (master.Volume) ctx.project.master = db(master.Volume.value)
  for (const s of sources) {
    s.clips = s.clips.filter((c) => prepare(ctx, c))
    for (const c of s.clips) {
      if (c.slot < 0) arrange = true
      else scenes = true
    }
  }
  const sceneStarts = new Map()
  if (scenes && !arrange) {
    const lengths = new Map()
    for (const s of sources)
      for (const c of s.clips) lengths.set(c.slot, Math.max(lengths.get(c.slot) || 0, c.length))
    let at = 0
    for (const [id, len] of [...lengths].sort((a, b) => a[0] - b[0])) {
      sceneStarts.set(id, at)
      at += len
    }
    ctx.warn('Session View scenes were placed consecutively on the timeline.')
  } else if (scenes) ctx.warn('Imported Arrangement View. Session View alternatives were omitted.')
  for (const s of sources) {
    const name = s.userName || s.name || (s.audio ? 'Audio' : 'MIDI') + ' ' + (ctx.project.tracks.length + 1)
    let muted = s.mix.Speaker?.value === false,
      solo = s.solo || false,
      group = s.group
    for (let i = 0; i < 32 && groupsById.has(group); i++) {
      const bus = groupsById.get(group)
      muted ||= bus.mix.Speaker?.value === false
      solo ||= bus.solo || false
      group = bus.group
    }
    const t = track(
      name,
      s.audio ? 'audio' : s.kit ? 'drums' : instrument(name),
      db(s.mix.Volume?.value ?? 1),
      s.mix.Pan?.value ?? 0,
      muted,
      solo,
    )
    for (const c of s.clips) {
      if (arrange && c.slot >= 0) continue
      hasAudio ||= c.audio
      place(ctx, t, c, c.slot < 0 ? c.start : sceneStarts.get(c.slot))
    }
    ctx.project.tracks.push(t)
  }
  ctx.warn(
    'Live devices use substitute instruments. Automation, routing, take lanes and tempo changes are omitted.',
  )
  if (hasAudio) ctx.warn('Audio uses the original playback speed. Warp markers estimate offsets only.')
  return ctx.finish()
}
