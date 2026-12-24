import { project, track, clip } from './music.js'

// Exercise the real import controls, worker, grouped print and undo without a mic.
async function checkVoiceSampler(act, s, wav, assert) {
  const get = (id) => document.getElementById(id)
  async function until(condition) {
    const end = performance.now() + 12000
    while (!condition() && performance.now() < end) await new Promise((resolve) => setTimeout(resolve, 25))
    assert(condition(), 'Voice sampler stalled. ' + (get('phStatus') || get('bankStatus'))?.textContent)
  }
  const rate = 44100
  const tone = new AudioBuffer({ numberOfChannels: 1, length: rate, sampleRate: rate })
  const pcm = tone.getChannelData(0)
  for (let i = 0; i < rate; i++) {
    const t = i / rate
    pcm[i] = 0.3 * Math.sin(2 * Math.PI * 220 * t) * Math.min(1, t * 30, (1 - t) * 30)
  }
  function load(id) {
    const dt = new DataTransfer()
    dt.items.add(new File([wav(tone)], 'tone.wav', { type: 'audio/wav' }))
    get(id).files = dt.files
    get(id).dispatchEvent(new Event('change'))
  }
  const before = s.p.tracks.length
  await act('sampler')
  load('bankFile')
  await until(() => !get('soundBank').inert)
  get('openPhrase').click()
  await until(() => get('phMode'))
  assert(
    !get('phLive').checked && !get('phShare').checked && !get('phAfter').checked,
    'Unexpected sampler opt-in',
  )
  get('phMode').value = 'melody'
  load('phFile')
  await until(() => !get('phCommit').disabled)
  assert(get('phPitch').value === '57', 'Voice pitch tracking failed')
  // A melodic guide must not prevent switching to beatbox for the next take.
  get('phMode').value = 'beatbox'
  get('phMode').dispatchEvent(new Event('change'))
  assert(get('phMode').value === 'beatbox' && get('phPitch').value === '57', 'Could not switch follow modes')
  get('phSplit').click()
  get('phReverse').click()
  get('phCommit').click()
  await until(() => !get('dialog').open)
  const added = s.p.tracks.slice(before)
  assert(added.length === 3 && added[0].mute && added[1].mute && !added[2].mute, 'Voice sampler print tracks')
  assert(added[0].clips[0].notes[1].reverse && added[2].clips[0].audioId, 'Lost sampler cut')
  await act('undo')
  assert(s.p.tracks.length === before, 'Voice sampler undo')
  await act('trace')
  load('traceFile')
  const trace = (op) => document.querySelector('[data-trace="' + op + '"]')
  await until(() => !trace('add').disabled)
  assert(get('traceInfo').textContent.includes('A3'), 'Trace did not detect 220 Hz')
  trace('split').click()
  assert(get('traceInfo').textContent.startsWith('2 notes'), 'Trace split')
  trace('undo').click()
  trace('review').click()
  if (!trace('external').hidden) trace('external').click()
  get('traceAnswer').value = '[[1,58]]'
  trace('parse').click()
  assert(!trace('accept').hidden, 'Trace proposal missing')
  trace('accept').click()
  trace('add').click()
  await until(() => !get('dialog').open)
  const [draft, source] = s.p.tracks.slice(before)
  assert(draft.clips[0].notes[0].pitch === 58 && !draft.mute && source.mute && source.clips[0].audioId, 'Trace commit')
  await act('undo')
  assert(s.p.tracks.length === before, 'Trace group undo')
  await act('updates')
  for (const step of ['install', 'update', 'remove']) {
    document.querySelector('[data-path="' + step + '"]').click()
    get('setupNext').click()
    assert(get('setupGuide').querySelector('progress').value === 2, 'Setup step failed')
    get('setupBack').click()
  }
  await act('dismiss')
}

// Exercise the packaged worklet in an offline context. A muted pulse must
// duck the test tone after the first 100 ms without entering the mix.
export async function checkDynamics(render) {
  const rate = 44100
  const tone = new AudioBuffer({ numberOfChannels: 1, length: rate / 2, sampleRate: rate })
  const data = tone.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = 0.8 * Math.sin((2 * Math.PI * 440 * i) / rate)
  const p = project()
  Object.assign(p, { bpm: 120, master: 0, limiter: true, ceiling: -12 })
  p.tracks = [0, 0.2].map((start, index) =>
    track('Tone', 'audio', index, [{ ...clip('Tone', start, 1), audioId: 'tone', offset: 0 }]),
  )
  p.tracks[1].mute = true
  Object.assign(p.tracks[0].fx, { compressor: true, sidechain: 2, threshold: -44, ratio: 10, compAttack: 1 })
  const result = await render(p, rate, 0.3, { buffers: new Map([['tone', tone]]) })
  const pcm = result.getChannelData(0)
  const peak = (start, end) => pcm.subarray(start, end).reduce((n, x) => Math.max(n, Math.abs(x)), 0)
  const limited = peak(1000, 4000)
  const ducked = peak(9000, 12000)
  if (!(Math.abs(limited - 10 ** (-12 / 20)) < 0.001 && ducked > 0 && ducked < limited / 5))
    throw Error('Dynamics offline render failed. Peaks ' + limited + ' and ' + ducked)
}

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
  const mac = config.system === 'macOS'
  const mod = mac ? 'Cmd' : 'Ctrl'
  const press = (key, shiftKey = false) => {
    const event = new KeyboardEvent('keydown', {
      key,
      metaKey: mac,
      ctrlKey: !mac,
      shiftKey,
      bubbles: true,
      cancelable: true,
    })
    document.body.dispatchEvent(event)
    assert(event.defaultPrevented, mod + '+' + key + ' was ignored')
  }
  assert(document.querySelector('#findButton kbd').textContent === mod + ' K', 'Find shortcut badge')
  assert(document.querySelector('#findButton').title.includes(mod + '+K'), 'Find shortcut title')
  assert(document.querySelector('#bar [data-do=undo]').title.includes(mod + '+Z'), 'Undo shortcut title')
  const redo = mac ? 'Cmd+Shift+Z' : 'Ctrl+Y'
  assert(document.querySelector('#bar [data-do=redo]').title.includes(redo), 'Redo shortcut title')
  press('k')
  const query = document.querySelector('#findQuery')
  assert(query && query === document.activeElement, 'Search shortcut failed')
  query.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  assert(!document.querySelector('#dialog').open, 'Find failed to dismiss')
  await act('dynamics:0')
  const input = document.querySelector('#dynamics select[name="sidechain"]')
  assert(input?.options.length === s.p.tracks.length, 'Missing sidechain sources')
  input.value = '2'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  assert(document.querySelector('#dynamics input[name="compressor"]').checked, 'Sidechain bypassed')
  await act('dismiss')
  await checkDynamics(render)
  {
    await act('manual:selection-start')
    const edition = document.querySelector('#manualEdition').textContent
    assert(edition.includes(config.lite ? 'Lite' : 'Full'), 'Manual edition')
    assert(document.querySelectorAll('#manualPage li').length >= 3, 'Manual steps')
    await act('dismiss')
    await act('select:clips')
    assert(s.pick?.items.size === s.p.tracks.reduce((n,t)=>n+t.clips.length,0), 'Select all clips')
    await act('select:clear')
    select(0)
    redraw(true)
  }
  {
    await act('circuit')
    const rack = document.querySelector('#circuitShelf')
    const models = () => rack.querySelectorAll('[data-circuit-model]')
    assert(models().length === 20 && rack.querySelector('[data-circuit="sample"]'), 'Circuit startup')
    const input = rack.querySelector('input')
    input.value = 'sh 101'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    assert(models().length === 1 && models()[0].dataset.circuitModel === 'sh101', 'Circuit search')
    assert(rack.querySelector('.ctDetails svg')?.clientWidth > 100, 'Circuit cover')
    await act('dismiss')
    const before = s.p.tracks.length
    await act('atelier')
    assert(document.querySelectorAll('#soundBank [data-sound]').length === 20, 'Atelier startup')
    const source = document.querySelector('#bankSource')
    source.value = ''
    source.dispatchEvent(new Event('change'))
    document.querySelector('#bankPrint').click()
    for (let i = 0; i < 200 && document.querySelector('#dialog').open; i++)
      await new Promise((resolve) => setTimeout(resolve, 50))
    assert(s.p.tracks.length === before + 2, 'Atelier render ' + document.querySelector('#bankStatus')?.textContent)
    await act('undo')
    assert(s.p.tracks.length === before, 'Atelier undo')
  }
  select(0)
  await act('tabTheory')
  const editor = document.querySelector('#editor')
  const max = editor.style.maxWidth
  try {
    await document.fonts.ready
    for (const width of ['385px', '704px', max]) {
      editor.style.maxWidth = width
      const badges = editor.querySelectorAll('.detected button')
      assert(badges.length > 1, 'Expected detected chord changes in the piano part')
      let previous
      for (const badge of badges) {
        const box = badge.getBoundingClientRect()
        const degree = badge.querySelector('span').getBoundingClientRect()
        const name = badge.querySelector('b').getBoundingClientRect()
        assert(
          degree.left >= box.left && name.left > degree.right && name.right <= box.right,
          'Clipped chord label at ' + width,
        )
        if (previous)
          assert(box.left > previous.right || box.top > previous.bottom, 'Overlapping chords at ' + width)
        previous = box
      }
      const strip = editor.querySelector('.detected')
      assert(strip.scrollWidth <= strip.clientWidth + 1, 'Chord strip overflows at ' + width)
    }
  } finally {
    editor.style.maxWidth = max
  }
  await act('tabClip')
  select(2)
  redraw()
  const count = () => s.p.tracks[2].clips.length
  const before = count()
  await act('duplicate')
  assert(count() === before + 1, 'Clip duplicate failed')
  press('z')
  assert(count() === before, 'Clip undo failed')
  press(mac ? 'Z' : 'y', mac)
  assert(count() === before + 1, 'Clip redo failed')
  await act('undo')
  assert(count() === before, 'Could not restore the original arrangement')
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
  await checkVoiceSampler(act, s, wav, assert)
  await act('convertAudio')
  assert(document.getElementById('converterFiles') && document.getElementById('convertFormat'), 'Missing audio converter')
  await act('dismiss')
  await act('renderOptions')
  const formats = Array.from(document.querySelectorAll('#mixFormat option'), o => o.value)
  assert(formats.length === 7 && formats.includes('mp3'), 'Missing export formats')
  await act('dismiss')
  const {encodeAudio} = await import('./audio-encode.js')
  const {defaultRender} = await import('./render-options.js')
  const tone = new AudioBuffer({numberOfChannels:1,length:4097,sampleRate:48000})
  const samples = tone.getChannelData(0)
  for (let i=0;i<samples.length;i++) samples[i]=0.2*Math.sin(i*2*Math.PI*440/48000)
  for (const format of formats) {
    const quality = format === 'flac' ? {compression:5} : ['wav','aiff'].includes(format) ? {} : {bitrate:128}
    const encoded = await encodeAudio(tone,{...defaultRender,rate:48000,format,...quality})
    assert(encoded?.length>80, 'Empty '+format+' export')
  }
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
