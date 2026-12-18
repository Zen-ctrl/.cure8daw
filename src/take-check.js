import { takeGroup } from './take-model.js'
import { media } from './sound.js'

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
}) {
  const $ = (query) => document.querySelector(query)
  const selected = () => s.p.tracks[s.t]?.clips[s.c]
  async function until(condition, message) {
    for (let n = 0; n < 100; n++) {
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
  await capture('takeSetup')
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
