import { takeGroup } from './take-model.js'
import { media, wav } from './sound.js'
import { normalize } from './music.js'

// Exercise the app's real MediaStream → AudioWorklet → worker path without
// asking for a microphone or capturing anything playing on the computer.
export async function checkTakes({
  s,
  act,
  assert,
  wait,
  capture,
  audio,
  api,
  locked,
  record,
  monitor,
  options,
  setup,
  audition,
  importVoice,
  correctionService,
}) {
  const $ = (query) => document.querySelector(query)
  const selected = () => s.p.tracks[s.t]?.clips[s.c]
  async function until(condition, message, attempts = 100) {
    for (let n = 0; n < attempts; n++) {
      if (condition()) return
      await wait(40)
    }
    assert(condition(), message)
  }
  function change(id, value) {
    const el = $(id)
    if (typeof value === 'boolean') el.checked = value
    else el.value = value
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  function phrase(notes) {
    const pitches = notes?.map((n) => n.pitch) || []
    const g = pitches.indexOf(55)
    const b = pitches.indexOf(59, g + 1)
    return g >= 0 && b > g && pitches.includes(62, b + 1)
  }
  await act('stop')
  await act('mic')
  assert(
    $('#micPart') && $('#dialog input[name=takeMode]:checked')?.value === 'live',
    'Missing live recording setup',
  )
  change('#micPart', 'voice')
  $('#micTracking').open = true
  change('#micResponse', 'steady')
  change('#micGate', '-42')
  assert(
    options().pitch.voice && options().pitch.response === 'steady' && options().pitch.gateDb === -42,
    'Voice tracking controls',
  )
  await capture('takeSetup')
  change('#micResponse', 'balanced')
  change('#micGate', '-55')
  change('#micPart', 'guitar')
  const cfg = options()
  assert(cfg.part === 'guitar' && cfg.mode === 'live' && cfg.method === 'melody', 'Guitar capture mode')
  $('#dialog').close()
  // A nonzero position catches MIDI clips inadvertently inserted at the origin.
  audio.beat = 4
  const ctx = audio.ensure(),
    feed = ctx.createMediaStreamDestination(),
    tone = ctx.createOscillator(),
    level = ctx.createGain()
  const hz = (pitch) => 440 * 2 ** ((pitch - 69) / 12)
  tone.frequency.value = hz(55)
  tone.setPeriodicWave(
    ctx.createPeriodicWave(new Float32Array(5), new Float32Array([0, 1, 0.21, 0.08, 0.04])),
  )
  level.gain.value = 0.28
  tone.connect(level).connect(feed)
  tone.start()
  try {
    await locked(() => record(feed.stream, true, cfg))
    const base = ctx.currentTime
    // Keep the signal continuous so changes of pitch, rather than hard
    // attacks between notes, have to trigger the next note.
    for (const [i, pitch] of [59, 62, 64, 67, 64, 62, 59, 55].entries()) {
      const time = base + ((i + 1) * 60) / s.p.bpm
      tone.frequency.setValueAtTime(hz(pitch), time)
      level.gain.setValueAtTime(0.29 - i * 0.01, time)
      level.gain.exponentialRampToValueAtTime(0.088, time + 50 / s.p.bpm)
    }
    await until(() => phrase(monitor()?.frame?.notes), 'Live pitch missed the G3, B3, D4 transition')
    monitor()?.tick?.(performance.now())
    assert(
      s.record && s.recordingMic && $('#takePitch') && $('#takePitch').textContent !== '—',
      'Live mic readout missing',
    )
    await wait(1400)
    await capture('takeLive')
    await act('stop')
    assert(
      feed.stream.getTracks().every((t) => t.readyState === 'ended'),
      'Take left input active',
    )
  } finally {
    tone.stop()
    tone.disconnect()
    level.disconnect()
    for (const track of feed.stream.getTracks()) track.stop()
  }
  const original = selected()
  const group = () => takeGroup(s.p, original)
  const { raw, first } = group() || {}
  assert(
    $('#dialog').open && $('#takeReview') && raw?.c === original && raw.c.takeRole === 'raw',
    'Original WAV or review missing',
  )
  assert(
    first?.t !== raw.t &&
      first?.t.mute &&
      first.c.takeId === raw.c.takeId &&
      raw.c.start >= 4 &&
      first.c.start === raw.c.start,
    'Original and MIDI tracks lost alignment',
  )
  assert(phrase(first.c.notes) && first.c.takePart === 'guitar', 'First MIDI missed the recorded phrase')
  const id = raw.c.audioId
  const before = await api.load(id)
  const draft = JSON.stringify(first.c.notes)
  assert(
    String.fromCharCode(...before.subarray(0, 4)) === 'RIFF' &&
      String.fromCharCode(...before.subarray(8, 12)) === 'WAVE' &&
      before.length > 44000,
    'Original WAV bytes missing',
  )
  await act('take:clean')
  const { clean } = group()
  assert(
    clean?.c.audioId &&
      clean.c.audioId !== id &&
      clean.c.start === raw.c.start &&
      media.get(clean.c.audioId)?.length === media.get(id)?.length,
    'Clean audio must be separate and aligned',
  )
  change('#takeGrid', true)
  await act('take:tidy')
  const { tidy } = group()
  assert(
    tidy?.t !== first.t && tidy?.t.mute && tidy.c.start === raw.c.start && phrase(tidy.c.notes),
    'Clean MIDI missing or misaligned',
  )
  assert(JSON.stringify(group().first.c.notes) === draft, 'Cleaning replaced the original MIDI')
  assert(
    $('#takePart')?.value === 'guitar' &&
      $('#takeReview [data-do="take:save:raw"]') &&
      $('#takeReview [data-do="take:save:first"]'),
    'Missing separate WAV and MIDI exports',
  )
  await act('take:use:clean')
  assert(group().raw.t.mute && !group().clean.t.mute, 'Choosing clean audio')
  await act('take:use:raw')
  assert(!group().raw.t.mute && group().clean.t.mute, 'Choosing original audio')
  await act('take:play:raw')
  assert($('#dialog .takePlay.on'), 'Preview original')
  await act('take:play:first')
  assert($('#dialog [data-do="take:play:first"].on'), 'Preview MIDI')
  await act('take:play:first')
  assert(!$('#dialog .takePlay.on'), 'Stop preview')
  await api.report({ startTakeExport: true })
  await act('take:save:raw')
  await act('take:save:first')
  const sample = {
    ...s.p,
    name: 'Glass notes · Mic study',
    tracks: [raw, first, clean, tidy].map(({ t }) => ({
      ...t,
      clips: t.clips.map((c) => ({ ...c, start: 0 })),
    })),
  }
  const files = await api.report({ verifyTakeExport: { project: sample, raw: id } })
  assert(
    files.versions.join(',') === 'raw,first,clean,tidy' && phrase(files.notes.map((pitch) => ({ pitch }))),
    'WAV, MIDI and native project round trip',
  )
  await wait(1500)
  await capture('takeReview')
  await act('take:score')
  await until(
    () => s.tab === 'Score' && $('#scoreTuning') && $('#scoreCapo') && $('.musicSystem .vf-notehead'),
    'Guitar sheet music and tabs were not drawn',
  )
  assert(selected().takeId === original.takeId && !selected().audioId, 'Score must open the recorded MIDI')
  await wait(1500)
  await capture('takeTabs')
  const after = await api.load(id)
  assert(
    group().raw.c.audioId === id && after.length === before.length && before.every((v, i) => after[i] === v),
    'Original WAV changed after cleanup or notation',
  )
  await act('takeReview')
  change('#takePart', 'tenorSax')
  await act('take:score')
  await until(
    () => s.tab === 'Score' && selected().takePart === 'tenorSax' && $('.musicSystem .vf-notehead'),
    'Score override failed',
  )
  // Run both delayed capture paths with the exact same input pipeline.
  for (const mode of ['post', 'audio']) {
    await act('mic')
    const radio = $('#dialog input[value="' + mode + '"]')
    radio.click()
    const config = options()
    assert(config.mode === mode, 'Missing recording choice ' + mode)
    $('#dialog').close()
    const voice = ctx.createOscillator(),
      source = ctx.createMediaStreamDestination(),
      limit = ctx.createGain()
    limit.gain.value = 0.19
    voice.frequency.value = 220
    voice.connect(limit).connect(source)
    voice.start()
    try {
      await locked(() => record(source.stream, true, config))
      await wait(550)
      assert(!monitor().frame, 'Deferred capture analyzed a live microphone')
      await act('stop')
      const captured = selected()
      const versions = () => takeGroup(s.p, captured)
      assert(versions().raw && captured.takeRole === 'raw', 'Failed to keep audio')
      if (mode === 'audio') {
        assert(!versions().first && !$('#dialog').open, 'Audio only created MIDI automatically')
        await act('takeReview')
        change('#takePart', 'voice')
        await act('take:analyze')
        assert(versions().first.c.takePart === 'voice', 'Voice override missing')
      }
      assert(
        versions().first?.c.notes.some((n) => n.pitch === 57),
        'Missing deferred A3',
      )
      assert(
        versions().first.c.start === captured.start && versions().first.t.mute,
        'Deferred draft alignment',
      )
      await act('dismiss')
    } finally {
      voice.stop()
      voice.disconnect()
      limit.disconnect()
      source.stream.getTracks().forEach((t) => t.stop())
    }
  }
  console.log('Delayed and audio only checks passed')
  // Send a polyphonic event through a disposable port while an unrelated
  // oscillator feeds the capture worklet. No physical inputs are opened.
  const port = Object.assign(new EventTarget(), { name: 'Test virtual port', id: 'test', state: 'connected' })
  setup([], '', [port])
  change('#micNotes', 'port0')
  change('#micPart', 'piano')
  const external = options()
  assert(
    external.port === port && external.mode === 'live' && $('#micTracking').hidden,
    'External MIDI setup',
  )
  $('#dialog').close()
  const mic = ctx.createMediaStreamDestination(),
    signal = ctx.createOscillator()
  signal.frequency.value = 220
  signal.connect(mic)
  signal.start()
  const send = (pitch, velocity) =>
    port.dispatchEvent(
      Object.assign(new Event('midimessage'), { data: new Uint8Array([144, pitch, velocity]) }),
    )
  try {
    await locked(() => record(mic.stream, true, external))
    await wait(180)
    send(60, 100)
    send(67, 80)
    await until(() => monitor()?.frame?.count === 2, 'External MIDI monitor')
    await wait(150)
    send(60, 0)
    await act('stop')
    const set = takeGroup(s.p, selected())
    assert(
      set?.first?.t.mute && set.first.c.start === set.raw.c.start && set.raw.c.audioId,
      'External MIDI alignment',
    )
    // Same-frame messages can receive identical or slightly reordered timestamps.
    // Check the captured chord independently of the order of simultaneous notes.
    const chord = set.first.c.notes.map((n) => n.pitch).sort((a, b) => a - b)
    assert(chord.join(',') === '60,67', 'Expected external MIDI chord 60,67, got ' + chord.join(','))
    assert(
      set.first.c.notes.every(
        (n) => n.start > 0 && n.duration > 0 && n.start + n.duration <= set.raw.c.duration + 1e-6,
      ),
      'External note boundaries',
    )
    await act('dismiss')
  } finally {
    signal.stop()
    signal.disconnect()
    mic.stream.getTracks().forEach((t) => t.stop())
  }
  console.log('External MIDI and microphone capture passed')
  // Play an F in the demo's F minor key. Exercise the real worklet, tracking
  // worker, instrument mapper and dialog, with an isolated MIDI destination.
  const messages = []
  const destination = Object.assign(new EventTarget(), {
    name: 'Test output',
    state: 'connected',
    send: (data) => messages.push(data),
  })
  function configureVoice() {
    setup([], '', [], [destination])
    assert(!options().performance && !options().output, 'Unexpected automatic note output')
    change('#voiceEnabled', true)
    change('#voiceMode', 'triad')
    change('#voicePatch', 'pad')
    assert(
      options().monitor && !options().output && $('#voiceRange').disabled,
      'Local sound should start alone',
    )
    change('#voiceOutput', 'out0')
    change('#voiceChannel', '3')
    change('#voiceBend', 'smooth')
    change('#voiceRange', '12')
    assert(!$('#voiceRange').disabled && options().performance.range === 12, 'MIDI range is disconnected')
    change('#voiceBend', 'off')
    change('#voiceMute', true)
    return options()
  }
  const feedTone = () => {
    const stream = ctx.createMediaStreamDestination(),
      signal = ctx.createOscillator(),
      volume = ctx.createGain()
    signal.frequency.value = hz(65)
    volume.gain.value = 0.2
    signal.connect(volume).connect(stream)
    signal.start()
    return {
      source: stream.stream,
      signal,
      volume,
      stop() {
        signal.stop()
        signal.disconnect()
        volume.disconnect()
        stream.stream.getTracks().forEach((t) => t.stop())
      },
    }
  }
  configureVoice()
  destination.state = 'disconnected'
  $('#voiceTry').click()
  assert($('#voiceFeedback').textContent.includes('Reconnect'), 'Disconnected port should stay in setup')
  destination.state = 'connected'
  const count = s.p.tracks.length
  const tryFeed = feedTone()
  try {
    audition(tryFeed.source)
    await until(() => messages.some((m) => m[0] === 146), 'Preview did not start')
    assert(
      messages
        .filter((m) => m[0] === 146)
        .map((m) => m[1])
        .join(',') === '65,68,72',
      'Preview harmony',
    )
    assert($('#voiceFeedback').textContent.includes('F4'), 'Preview pitch label')
    await wait(1500)
    await capture('takeVoice')
    await act('dismiss')
    await until(
      () => tryFeed.source.getTracks().every((t) => t.readyState === 'ended'),
      'Preview left input open',
    )
    assert(s.p.tracks.length === count && !s.record, 'Preview recorded a take')
    assert(
      messages.filter((m) => m[0] === 130).length === 3,
      'Unexpected preview releases ' + JSON.stringify(messages),
    )
  } finally {
    tryFeed.stop()
  }
  const voiceSettings = configureVoice()
  $('#dialog').close()
  const voiceFeed = feedTone()
  messages.length = 0
  try {
    await locked(() => record(voiceFeed.source, true, voiceSettings))
    const time = audio.anchor + audio.now() * audio.sec
    const roots = [65, 61, 56, 63]
    const expected = [65, 68, 72, 61, 65, 68, 56, 60, 63, 63, 67, 70]
    roots.forEach((pitch, index) => {
      const at = time + index * 2 * audio.sec
      voiceFeed.signal.frequency.setValueAtTime(hz(pitch), at)
      voiceFeed.volume.gain.setValueAtTime(0.2, at)
      voiceFeed.volume.gain.exponentialRampToValueAtTime(0.06, at + 1.85 * audio.sec)
    })
    await until(() => monitor()?.played?.pitches.length === 3, 'Missing live triad')
    await until(() => ctx.currentTime >= time + 7.8 * audio.sec, 'Voice phrase incomplete', 200)
    await act('stop')
    const set = takeGroup(s.p, selected())
    assert(
      set?.played?.t.instrument === 'pad' && set.played.t.mute && set.played.c.start === set.raw.c.start,
      'Voice track missing or out of sync',
    )
    assert(
      set.first.c.notes.map((n) => n.pitch).join(',') === roots.join(',') && set.raw.c.audioId,
      'Melody or original changed ' + JSON.stringify(set.first.c.notes),
    )
    assert(
      set.played.c.notes.map((n) => n.pitch).join(',') === expected.join(','),
      'Unexpected chord in clip',
    )
    assert(
      messages
        .filter((m) => m[0] === 146)
        .map((m) => m[1])
        .join(',') === expected.join(',') && messages.filter((m) => m[0] === 130).length === 12,
      'Missing MIDI attacks or releases ' + JSON.stringify(messages),
    )
    assert(
      normalize(s.p).tracks.some((t) =>
        t.clips.some((c) => c.takeRole === 'played' && c.takeId === set.raw.c.takeId),
      ),
      'Lost harmony link on reopen',
    )
    assert($('#takeMethod').value === 'melody', 'The original vocal needs single-note analysis')
    await wait(1500)
    await capture('takeHarmony')
    await api.report({ startTakeExport: true })
    await act('take:save:raw')
    await act('take:save:played')
    const project = {
      ...s.p,
      name: 'Voice instrument · F minor',
      tracks: [set.raw, set.first, set.played].map(({ t, c }) => ({
        ...t,
        mute: c.takeRole !== 'played',
        clips: [{ ...c, start: 0 }],
      })),
    }
    const files = await api.report({ verifyTakeExport: { project, raw: set.raw.c.audioId, played: true } })
    assert(
      files.versions.join(',') === 'raw,first,played' && files.notes.join(',') === expected.join(','),
      'Voice instrument export mismatch',
    )
    await act('take:tidy')
    assert(
      takeGroup(s.p, selected()).tidy?.t.instrument === 'pad',
      'Cleaning changed the selected voice patch',
    )
    await act('dismiss')
  } finally {
    voiceFeed.stop()
  }
  console.log('Voice instrument preview, MIDI output, release and recorded chord passed')
  // A short F minor phrase with a deliberately sharp third. Hold the model
  // response open to check that the user can already inspect the first MIDI.
  const services = { ...correctionService }
  try {
    let reply, request
    correctionService.model = () => 'Test provider'
    correctionService.ask = (payload) => {
      request = payload
      return new Promise((resolve) => {
        reply = resolve
      })
    }
    setup([], '')
    assert(!options().correction && !options().denoise, 'Processing must be opt-in')
    assert($('[data-do="takeImport"]') && !$('#micCorrection').disabled, 'Missing file or AI option')
    change('#micPart', 'voice')
    change('input[name=takeMode][value=post]', true)
    change('#micCorrection', true)
    assert(options().correction === 'Test provider', 'Post-recording melody correction missing')
    change('#micMethod', 'drums')
    assert(!options().correction && $('#micCorrectionRow').hidden, 'Drums allow pitch correction')
    change('#micMethod', 'melody')
    assert(!options().correction, 'Switching back to melody must require fresh consent')
    change('input[name=takeMode][value=live]', true)
    change('#micDenoise', true)
    change('#micCorrection', true)
    const settings = options()
    assert(settings.denoise && settings.correction === 'Test provider', 'Missing optional take settings')
    await capture('takeOptions')
    $('#dialog').close()
    const phrase = [65, 67, 69, 72, 73]
    const length = Math.round(ctx.sampleRate * 0.32)
    const buf = ctx.createBuffer(1, length * phrase.length, ctx.sampleRate)
    const channel = buf.getChannelData(0)
    for (const [i, pitch] of phrase.entries())
      for (let j = 0; j < length; j++) {
        const gate = Math.min(1, j / 200, Math.max(0, (length - j - 1700) / 220))
        channel[i * length + j] =
          0.24 * gate * Math.sin((2 * Math.PI * hz(pitch) * j) / ctx.sampleRate) +
          0.001 * Math.sin((2 * Math.PI * 15 * j) / ctx.sampleRate)
      }
    const bytes = wav(buf)
    await locked(() => importVoice({ name: 'Private voice.wav', bytes }, settings))
    const initial = takeGroup(s.p, selected())
    assert(
      initial.clean?.t.mute && initial.first?.t.mute && !initial.raw.t.mute,
      'Missing independent cleanup',
    )
    assert(
      initial.first.c.notes.map((n) => n.pitch).join(',') === phrase.join(','),
      'Unexpected imported notes ' + JSON.stringify(initial.first.c.notes),
    )
    assert(
      reply &&
        !initial.corrected &&
        !JSON.stringify(request).includes('Private voice') &&
        !Object.keys(request.context).length,
      'Model request or review missing',
    )
    const rawBytes = await api.load(initial.raw.c.audioId)
    assert(
      bytes.every((b, i) => rawBytes[i] === b) && bytes.length === rawBytes.length,
      'Original WAV was modified',
    )
    reply('68')
    await until(() => takeGroup(s.p, selected())?.corrected, 'Correction was not added')
    const result = takeGroup(s.p, selected())
    assert(
      result.corrected.t.mute &&
        result.corrected.c.notes[2].pitch === 68 &&
        result.first.c.notes[2].pitch === 69,
      'AI changed the source',
    )
    assert(
      result.corrected.c.start === result.raw.c.start && result.clean.c.start === result.raw.c.start,
      'Processing changed alignment',
    )
    await capture('takeCorrected')
    await act('dismiss')
    await act('undo')
    const restored = takeGroup(s.p, selected())
    assert(!restored.corrected && restored.clean && restored.first, 'Undo removed more than the correction')
    console.log('File import, noise reduction, deferred pitch correction and undo passed')
  } finally {
    Object.assign(correctionService, services)
  }
  // Four bars of a synthetic hum. Exercise the same file picker callback, pitch
  // worker, two pointer edits, paired preview and project round trip as a take.
  setup([], '')
  change('#micPart', 'voice')
  change('input[name=takeMode][value=post]', true)
  const voice = options()
  $('#dialog').close()
  const pitches = [53, 56, 60, 63, 61, 60, 58, 53]
  const length = Math.round((ctx.sampleRate * 16 * 60) / s.p.bpm)
  const hum = ctx.createBuffer(1, length, ctx.sampleRate)
  const samples = hum.getChannelData(0)
  let phase = 0
  for (let i = 0; i < length; i++) {
    const beat = (16 * i) / length
    const at = beat % 2
    const f = hz(pitches[Math.floor(beat / 2)])
    const amp = Math.max(0, Math.min(1, at / 0.1, (1.94 - at) / 0.16))
    phase += (2 * Math.PI * f * (1 + 0.006 * Math.sin(32 * i / ctx.sampleRate))) / ctx.sampleRate
    samples[i] = 0.18 * amp * (Math.sin(phase) + 0.36 * Math.sin(phase * 2) + 0.14 * Math.sin(phase * 3))
  }
  const originalWav = wav(hum)
  await locked(() => importVoice({ name: 'Four bars · synthetic hum.wav', bytes: originalWav }, voice))
  const source = selected()
  const pair = () => takeGroup(s.p, source)
  const melody = () => pair().first.c.notes.map((n) => n.pitch).join(',')
  assert(melody() === pitches.join(','), 'Four-bar melody mismatch ' + melody())
  const originalMidi = structuredClone(pair().first.t)
  await act('take:edit:first')
  assert(selected().takeRole === 'first', 'Edit did not select MIDI')
  for (const [index, delta] of [[1, 2], [3, -2]]) {
    const note = $('#rollGrid .note[data-n="' + index + '"]:not(.ghost)')
    assert(note, 'Missing piano roll note ' + index)
    const r = note.getBoundingClientRect()
    const from = { clientX: r.left + 3, clientY: r.top + 3, bubbles: true, button: 0 }
    const to = { ...from, clientY: from.clientY - s.nh * delta }
    note.dispatchEvent(new PointerEvent('pointerdown', from))
    window.dispatchEvent(new PointerEvent('pointermove', to))
    window.dispatchEvent(new PointerEvent('pointerup', to))
    pitches[index] += delta
  }
  assert(melody() === pitches.join(','), 'Two pitch edits failed ' + melody())
  await act('takeReview')
  const { raw: wavRow, first: edited } = pair()
  assert(wavRow.c.start === edited.c.start && !wavRow.t.mute && edited.t.mute, 'Take alignment or mutes changed')
  await act('take:play:pair')
  assert($('#dialog [data-do="take:play:pair"].on'), 'Paired playback did not start')
  await capture('pairedTake')
  await act('take:play:pair')
  assert(!$('#dialog .takePlay.on') && !wavRow.t.mute && edited.t.mute, 'Preview changed mix or failed to stop')
  const unchanged = await api.load(wavRow.c.audioId)
  assert(unchanged.length === originalWav.length && originalWav.every((b, i) => unchanged[i] === b), 'Edited WAV')
  await api.report({ startTakeExport: true })
  await act('take:save:raw')
  await act('take:save:first')
  const demo = {
    ...s.p,
    name: 'Four bars · synthetic hum',
    tracks: [wavRow.t, originalMidi, edited.t].map((track, i) => ({
      ...track,
      name: ['Original · synthetic hum', 'First MIDI', 'Two notes changed'][i],
      clips: track.clips.map((c) => ({ ...c, start: 0, takeRole: ['raw', 'first', 'pass'][i] })),
    })),
  }
  const exported = await api.report({ verifyTakeExport: { project: demo, raw: wavRow.c.audioId, paired: true } })
  assert(exported.versions.join(',') === 'raw,first,pass' && exported.notes.join(',') === melody(), 'Paired export changed')
  await act('dismiss')
  console.log('Four-bar synthetic hum passed both note edits, paired playback and WAV/MIDI/project export')
  console.log(
    'Take tests passed',
    JSON.stringify({
      bytes: after.length,
      notes: first.c.notes.length,
      start: raw.c.start,
      part: first.c.takePart,
    }),
  )
}
