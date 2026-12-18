import { project, note, clip, track } from './music.js'
import { audio, media, render } from './sound.js'

// Test the same transport against an actual OfflineAudioContext. An isolated
// player keeps the application's current position, loops and mixer intact.
function playerFor(ctx) {
  return Object.assign(Object.create(audio), {
    ctx,
    beat: 0,
    timer: null,
    graph: null,
    voices: new Set(),
    clicks: new Set(),
    backwardSource: null,
    backward: false,
    playing: false,
    preparing: false,
    recording: false,
    looping: false,
  })
}

export async function checkBackplay({ assert, wait }) {
  const rate = 44100
  const buf = new AudioBuffer({ length: 2 * rate, sampleRate: rate, numberOfChannels: 2 })
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch)
    for (let i = 0; i < data.length; i++)
      data[i] = 0.15 * Math.sin((2 * Math.PI * (ch ? 440 : 220) * i) / rate) * (1 - i / data.length)
  }
  const audioId = crypto.randomUUID()
  media.set(audioId, buf)
  const p = project('Backwards')
  p.bpm = 120
  const sample = { ...clip('Phrase', 0, 2), audioId, offset: 0.16, fadeIn: 0.25, fadeOut: 0.5 }
  p.tracks = [
    track('Recording', 'audio', 0, [sample]),
    track('Keys', 'piano', 1, [clip('Run', 0, 2, [note(65, 0.25, 1.25), note(69, 0.75, 0.75)])]),
  ]
  p.tracks[1].fx.delay = 0.12
  const ctx = new OfflineAudioContext(2, Math.floor(0.3 * rate), rate)
  ctx.resume = async () => {}
  const player = playerFor(ctx),
    live = playerFor(audio.ensure())
  const original = JSON.stringify(p)
  try {
    const forward = await render(p, rate, 1)
    await player.playBackward(p, 1.5)
    const reversed = player.backwardSource.buffer
    assert(
      reversed.length === forward.length && reversed.numberOfChannels === 2,
      'Missing stereo backwards mix',
    )
    const anchor = Math.round(player.anchor * rate)
    const heard = await ctx.startRendering()
    let energy = 0,
      error = 0
    for (let ch = 0; ch < 2; ch++) {
      const reference = forward.getChannelData(ch),
        data = heard.getChannelData(ch)
      for (let i = anchor + 200; i < data.length; i++) {
        const expected = reference[(3 * rate) / 4 - 1 - (i - anchor)]
        energy += expected ** 2
        error += (expected - data[i]) ** 2
      }
    }
    const relative = Math.sqrt(error / energy)
    assert(energy > 0.001 && relative < 0.001, 'Reverse mix seek, relative error ' + relative)
    await live.playBackward(p, 0)
    assert(live.backwardSource.buffer === reversed && live.begin === 2, 'Backwards start and cached mix')
    for (let i = 0; i < 10 && live.now() >= 1.95; i++) await wait(20)
    assert(live.playing && live.now() < 1.95, 'Backwards cursor did not move')
    live.stop()
    const parked = live.now()
    assert(parked > 0 && parked < 2, 'Backwards pause')
    await live.playBackward(p)
    assert(live.begin === parked && live.backward, 'Backwards resume')
    live.invalidateBackward()
    const cancelled = live.playBackward(p, 1)
    live.stop(true)
    assert(
      !(await cancelled) && !live.playing && !live.preparing && !live.voices.size,
      'Backwards cancellation',
    )
    assert(original === JSON.stringify(p), 'Backwards playback edited a clip')
    console.log('Backwards mix tests passed', relative)
  } finally {
    player.stop(true)
    live.stop(true)
    live.invalidateBackward()
    media.delete(audioId)
  }
}
