// Exercise the production Co-producer prompt, approvals, browser, downloads,
// audio graph and project writer. Only the temporary development profile can
// run this opt-in network test. Every numbered instruction is a real model call.
import { $ } from '../src/views.js'
import { getFit } from '../src/web/fit.js'
import { analyzeLoop } from '../src/web/tonality.js'
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const check = (ok, why) => {
  if (!ok) throw Error(why)
}
async function until(fn, label, limit = 20000) {
  const end = performance.now() + limit
  while (!fn()) {
    if (performance.now() > end) throw Error('Timed out · ' + label())
    await wait(70)
  }
}
function meterPeak(node) {
  const f = new Float32Array(node.fftSize)
  node.getFloatTimeDomainData(f)
  return Math.max(...f.map(Math.abs))
}
export async function runSample({ api, web, workspace, act, ask, redraw, audio, media, proposal, chat }) {
  const { tempo } = await api.report({ sampleTest: 'setup' })
  const t = workspace.active,
    s = t.state,
    p = s.p
  const second = tempo === 120
  if (second) {
    // Independent 120 BPM F minor fixture with only rhythm and pad parts.
    p.name = 'Glasshouse'
    p.bpm = 120
    p.tracks = p.tracks.filter((_, i) => [1, 3, 5, 7].includes(i))
    s.t = 0
    s.c = 0
    audio.invalidate(p)
  }
  // Leave enough music for a cold CPU model and a slow public site. If a
  // sample lands on the last bar, a natural end is not a transport dropout.
  const span =
    Math.ceil(Math.max(...p.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration))) / 4) * 4
  for (const t of p.tracks)
    t.clips.push(...t.clips.map((c) => ({ ...structuredClone(c), start: c.start + span })))
  audio.invalidate(p)
  const basis = JSON.stringify(p.tracks)
  const originalCount = p.tracks.length
  const context = () => t.web.data
  const clicks = (k) => document.querySelector('[data-web="' + k + '"]').click()
  const trace = []
  s.edit = true
  redraw()
  check(p.bpm === tempo && p.root === 5 && p.scale === 'Minor', 'Incorrect fixture')
  await web.show()
  clicks('share')
  clicks('allow')
  await until(
    () => context().sharing && !$('#dialog').open,
    () => 'Sharing not enabled',
  )
  await act('play')
  await wait(350)
  const { timer, anchor, graph, ctx } = audio
  const dest = ctx.createMediaStreamDestination()
  graph.meter.connect(dest)
  graph.meter.disconnect(ctx.destination)
  const rec = new MediaRecorder(dest.stream, {
    mimeType: 'audio/webm;codecs=opus',
    audioBitsPerSecond: 192000,
  })
  const chunks = []
  rec.ondataavailable = (e) => chunks.push(e.data)
  const recorded = new Promise((resolve) => (rec.onstop = resolve))
  rec.start()
  const start = audio.now()
  let peak = 0,
    quiet = 0,
    worst = 0,
    last = start,
    restored = true
  const observe = setInterval(() => {
    const beat = audio.now()
    restored &&=
      audio.playing &&
      audio.timer === timer &&
      audio.anchor === anchor &&
      audio.graph === graph &&
      beat >= last
    last = beat
    quiet = meterPeak(graph.meter) < 0.0001 ? quiet + 1 : 0
    worst = Math.max(worst, quiet)
    if (graph.nodes[originalCount]) peak = Math.max(peak, meterPeak(graph.nodes[originalCount].meter))
  }, 20)
  const capture = (label) => api.report({ capture: 'web' + (second ? 'Glass' : 'Match') + label })
  async function review(prompt, op) {
    check(audio.playing, 'Playback stopped before ' + prompt)
    $('#prompt').value = prompt
    await ask()
    const offered = proposal()
    const cmd = offered?.staged?.control
    console.log('Co-producer', offered?.source, prompt, JSON.stringify(cmd), audio.now())
    check(/qwen/i.test(offered?.source), 'Expected Qwen model. ' + JSON.stringify(chat().slice(-1)))
    check(cmd?.action === 'browser' && cmd.op === op, 'Unexpected model response')
    trace.push({ prompt, source: offered.source, cmd, beat: audio.now() })
    return cmd
  }
  const command = await review('Find a free loop on Freesound matching the project BPM and key', 'search')
  check(
    command.provider === 'freesound' &&
      command.query.includes(String(tempo)) &&
      /F minor/i.test(command.query),
    'Missing project terms',
  )
  // Both UIs execute exactly the same reviewed search. Only accept a result
  // returned by the installed Chrome AND the app's separate session.
  const chromeQuery = api.report({ sampleTest: 'search', query: command.query })
  await act('apply')
  const chrome = await chromeQuery
  await until(
    () => context().links.some((l) => l.kind === 'result'),
    () =>
      JSON.stringify({
        url: context().url,
        title: context().title,
        error: context().error,
        links: context().links.slice(0, 3),
      }),
  )
  check(chrome.url === context().url, 'Search URLs diverged')
  if (chrome.handoff) {
    await until(
      () => document.querySelector('[data-web="accept"]'),
      () => 'Chrome offer',
    )
    const page = context().page
    clicks('accept')
    await until(
      () =>
        context().page !== page &&
        context().url === chrome.url &&
        context().links.some((l) => l.kind === 'result'),
      () => 'Chrome tab handoff · ' + context().title,
    )
  }
  const pick = await review(
    second
      ? 'Pick an 8-bar arpeggio from these Freesound results and open it'
      : 'Pick an 8-bar synth loop from these Freesound results and open it',
    'follow',
  )
  const link = context().links[pick.index - 1]
  const candidate = chrome.results.find((r) => link?.text.startsWith(r.name.replace(/\.(wav|mp3|ogg)$/i, '')))
  check(
    candidate && Math.abs(candidate.duration - 1920 / tempo) < 0.01,
    'Chrome did not confirm an eight bar candidate',
  )
  await act('apply')
  await until(
    () => context().links.some((l) => l.kind === 'sample'),
    () =>
      JSON.stringify({
        title: context().title,
        url: context().url,
        error: context().error,
        links: context().links,
      }),
  )
  check(context().url === candidate.source, 'Unexpected artist or sample URL')
  await review('Download link 1', 'download')
  await act('apply')
  const downloaded = () => context().files[0]
  await until(
    () => downloaded()?.status === 'ready',
    () => JSON.stringify(context().files),
  )
  const file = downloaded()
  check(file.sample?.soundId === candidate.id, 'Wrong download')
  await until(
    () => getFit(t, file.id) && !getFit(t, file.id).pending,
    () => 'Pitch check',
  )
  const fit = getFit(t, file.id)
  console.log('Fit before import', JSON.stringify(fit))
  check(fit.analysis?.tempoFits, 'Not a whole number of bars at project BPM')
  if (!fit.analysis.compatible) {
    check(fit.shift && fit.analysis.shiftedScaleFit > 0.9, 'Unsupported harmonic fit')
    clicks('correct')
    check(fit.enabled, 'Pitch correction disabled')
  }
  await review('Import download 1', 'import')
  await capture('Review')
  const atApproval = audio.now()
  await act('apply')
  const endBeat = audio.now()
  const track = p.tracks.at(-1),
    clip = track.clips[0],
    buf = media.get(clip?.audioId)
  check(p.tracks.length === originalCount + 1 && buf, 'Missing loop')
  check(
    JSON.stringify(p.tracks.slice(0, -1)) === basis && p.root === 5 && p.scale === 'Minor' && p.bpm === tempo,
    'Original project altered',
  )
  check(clip.start >= atApproval && clip.start % 4 === 0, 'Late or off-grid start')
  const final = analyzeLoop(
    [buf.getChannelData(0), buf.getChannelData(buf.numberOfChannels - 1)],
    buf.sampleRate,
    p.bpm,
    p.root,
    true,
  )
  console.log('Decoded placement', clip.start, clip.duration, final.detectedKey, final.scaleFit)
  check(final.tempoFits && final.compatible, 'Final audio does not fit')
  await until(
    () => audio.now() >= clip.start + 1,
    () => 'Downbeat',
  )
  await capture('Playing')
  await until(
    () => audio.now() >= clip.start + clip.duration + 0.25,
    () => 'Play through the sample',
    30000,
  )
  clearInterval(observe)
  rec.stop()
  await recorded
  const recording = new Uint8Array(await new Blob(chunks).arrayBuffer())
  dest.stream.getTracks().forEach((tr) => tr.stop())
  check(
    peak > 0.0005 && restored && audio.playing && graph === audio.graph && anchor === audio.anchor,
    'Transport reset or no audio from new track',
  )
  await api.report({
    sampleTest: 'save',
    project: p,
    recording,
    report: {
      song: p.name,
      tempo,
      key: 'F minor',
      chromeSearch: chrome.url,
      handoff: chrome.handoff,
      chromeResults: chrome.results.length,
      candidate,
      download: file.name,
      bytes: file.received,
      trace,
      analysis: fit.analysis,
      correction: fit.enabled ? fit.shift : 0,
      final,
      start,
      atApproval,
      endBeat,
      clipStart: clip.start,
      duration: clip.duration,
      last,
      peak,
      continuous: restored,
      longestQuietPollRun: worst,
      existingTracksPreserved: true,
    },
  })
  await act('stop')
  await act('undo')
  check(s.p.tracks.length === originalCount, 'Undo failed')
  await act('redo')
  check(s.p.tracks.length === originalCount + 1, 'Redo failed')
  console.log('LIVE SAMPLE PASS', tempo)
}
