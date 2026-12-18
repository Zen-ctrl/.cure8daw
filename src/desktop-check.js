// Runs in an isolated app profile with --self-test --desktop-test, including in
// a packaged build. Never prompts for a device, writes to a project or calls a
// remote service. The Full check must really cold-start the packaged server.
export async function checkDesktop({
  api,
  config,
  s,
  act,
  select,
  redraw,
  audio,
  render,
  wav,
  decode,
  events,
  workspace,
}) {
  const assert = (condition, reason) => {
    if (!condition) throw Error(reason)
  }
  if (config.system === 'Linux') assert(api.sandboxed === true, 'Linux renderer sandbox is off')
  assert(document.querySelector('#arrange .block') && s.p.tracks.length > 2, 'Missing demo arrangement')
  select(2)
  redraw()
  const count = () => s.p.tracks[2].clips.length
  const before = count()
  await act('duplicate')
  assert(count() === before + 1, 'Clip duplicate failed')
  await act('undo')
  assert(count() === before, 'Clip undo failed')
  const notes = events(s.p).length
  assert(notes > 0 && (await api.report({ midiCheck: s.p })) === notes, 'MIDI round trip failed')
  const saved = await api.report({ convertFixture: { id: workspace.active.id, project: s.p } })
  assert(
    saved.tracks === s.p.tracks.length && saved.clips === s.p.tracks.flatMap((t) => t.clips).length,
    'Project save/reopen failed',
  )
  await act('home')
  await act('play')
  // PulseAudio may need a few seconds to wake a suspended sink on a
  // headless Linux runner. Wait for actual audio time, bounded by a deadline.
  const deadline = performance.now() + 12000
  while (audio.now() < 1 && performance.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 100))
  const beat = audio.now()
  await act('stop')
  assert(beat > 0.1, 'Playback did not advance')
  const buf = await render(s.p, 44100, 2)
  const decoded = await decode(wav(buf))
  const pcm = decoded.getChannelData(0)
  const rms = Math.sqrt(pcm.reduce((sum, x) => sum + x * x, 0) / pcm.length)
  assert(
    decoded.numberOfChannels === 2 && decoded.duration > 1.99 && rms > 0.003 && rms < 0.8,
    'Invalid or silent WAV',
  )
  await act('connections')
  assert(
    document.querySelector('#provider') && document.querySelector('#bridgePort'),
    'Missing connection controls',
  )
  if (config.lite) {
    assert(!config.engine && !config.bundled && config.mode === 'off', 'Unexpected Lite runtime or model')
    if (config.engineMB)
      assert(document.querySelector('[data-do="download:engine"]'), 'Missing optional engine setup')
  } else {
    assert(config.engine && config.bundled && config.mode === 'bundled', 'No bundled model')
    const reply = await api.ai({
      prompt: 'Name one note in the C major scale. Answer with one note.',
      context: { key: 'C major' },
    })
    assert(typeof reply === 'string' && reply.trim(), 'Empty local Qwen response')
  }
  await api.report({
    finished: true,
    desktop: true,
    system: config.system,
    lite: config.lite,
    beat,
    notes,
    rms,
    qwen: !config.lite,
  })
}
