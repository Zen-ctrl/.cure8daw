import { project, track, clip, splitClip } from './music.js'
import { audio, media, render } from './sound.js'

// Run the live scheduler against an isolated, deterministic clock. Its first
// scheduling window includes the restarted voice and a portion of its fade.
async function resume(p, beat, rate) {
  const ctx = new OfflineAudioContext(2, rate / 4, rate)
  ctx.resume = async () => {}
  const player = {
    ...audio,
    ctx,
    playing: false,
    graph: null,
    timer: null,
    voices: new Set(),
    clicks: new Set(),
    loop: false,
    metro: false,
    recording: false,
  }
  try {
    player.play(p, beat)
    clearInterval(player.timer)
    return await ctx.startRendering()
  } finally {
    player.stop(true)
  }
}

function distance(a, b) {
  let power = 0
  for (let ch = 0; ch < a.numberOfChannels; ch++) {
    const first = a.getChannelData(ch)
    const second = b.getChannelData(ch)
    for (let i = 0; i < first.length; i++) power += (first[i] - second[i]) ** 2
  }
  return Math.sqrt(power / (a.numberOfChannels * a.length))
}

export async function checkReverseClip({ assert }) {
  const rate = 24000
  const make = (seconds) => new AudioBuffer({ numberOfChannels: 2, sampleRate: rate, length: rate * seconds })
  const source = make(2.5)
  const reference = make(1.5)
  const offset = 0.375
  const original = []
  for (let ch = 0; ch < 2; ch++) {
    const x = source.getChannelData(ch)
    const y = reference.getChannelData(ch)
    for (let j = 0; j < x.length; j++) x[j] = 0.14 * Math.sin((ch + 2) * j * 0.034) * ((j + 1) / x.length)
    original.push(x.slice())
    for (let j = 0; j < y.length; j++) y[j] = x[offset * rate + y.length - 1 - j]
  }
  const id = crypto.randomUUID(),
    ref = crypto.randomUUID()
  const song = (audioId, reversed) => {
    const part = {
      ...clip('Slice', 0, 3),
      audioId,
      offset: reversed ? offset : 0,
      reversed,
      fadeIn: 0.5,
      fadeOut: 1.5,
      curveOut: 'linear',
    }
    const lane = track('Stereo', 'audio', 0, [part])
    lane.fx.reverb = 0
    return { ...project(), bpm: 120, tracks: [lane] }
  }
  media.set(id, source)
  media.set(ref, reference)
  try {
    const p = song(id, true),
      q = song(ref, false)
    const reverse = await render(p, rate, 2)
    const check = await render(q, rate, 2)
    const delta = distance(reverse, check)
    assert(delta < 1e-6, 'Reversed clip did not render the selected stereo slice')
    const plain = song(id, false)
    plain.tracks[0].clips[0].offset = offset
    assert(distance(reverse, await render(plain, rate, 2)) > 0.005, 'Reversing had no audible effect')
    const seek = distance(await resume(p, 1.75, rate), await resume(q, 1.75, rate))
    assert(seek < 1e-6, 'Reversed clip seek or envelope diverged from reference')
    for (const item of [p, q]) {
      const t = item.tracks[0]
      splitClip(t, t.clips[0], 1.25, item.bpm)
    }
    const halves = distance(await render(p, rate, 2), await render(q, rate, 2))
    assert(halves < 1e-6, 'Splitting a reversed recording changed the order of its samples')
    const extended = song(id, true)
    extended.tracks[0].clips[0].offset = 1.5
    // The selection extends 0.5 seconds beyond the recorded source, so it
    // starts in silence. Seeking 0.4375 seconds in should preserve only the
    // remaining 62.5 ms, plus the transport preroll.
    const resumed = (await resume(extended, 0.875, rate)).getChannelData(0)
    assert(
      resumed.subarray(0, rate * 0.06).every((v) => Math.abs(v) < 1e-7) &&
        resumed.subarray(rate * 0.15).some((v) => Math.abs(v) > 0.005),
      'Seeking during reversed silence lost the original start time',
    )
    for (const [ch, expected] of original.entries()) {
      const actual = source.getChannelData(ch)
      assert(
        expected.every((v, i) => v === actual[i]),
        'Reversal modified shared media',
      )
    }
    console.log('Reverse clip checks passed', JSON.stringify({ delta, seek, halves }))
  } finally {
    media.delete(id)
    media.delete(ref)
  }
}
