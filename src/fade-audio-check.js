import { clip, note, track, project } from './music.js'
import { audio, media, render, renderInstrument } from './sound.js'
import { freezeTrack } from './freeze.js'

const rate = 24000
function rms(buffer, seconds, channel = 0) {
  const x = buffer.getChannelData(channel)
  const mid = Math.round(rate * seconds)
  const width = Math.round(rate * 0.01)
  let sum = 0
  for (let i = mid - width; i < mid + width; i++) sum += x[i] ** 2
  return Math.sqrt(sum / (2 * width))
}

// Exercise the live seek scheduler with an isolated graph clocked by an offline
// context. The first scheduled window suffices to check the resumed gain.
async function seek(p, beat) {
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

export async function checkFadeAudio({ assert }) {
  const near = (value, expected, name) =>
    assert(Math.abs(value - expected) < 0.025, name + ' · expected ' + expected + ', got ' + value)
  const keys = [crypto.randomUUID(), crypto.randomUUID()]
  const readings = {}
  try {
    // Put each side of the crossfade on its own channel. The same test then
    // measures each gain directly, independently of signal phase or polarity.
    const clips = keys.map((audioId, ch) => {
      const buffer = new AudioBuffer({ length: rate * 2.25, numberOfChannels: 2, sampleRate: rate })
      buffer.getChannelData(ch).fill(0.08)
      media.set(audioId, buffer)
      return { ...clip('DC', 2 * ch, 4), audioId, offset: 0.1 }
    })
    const p = { ...project(), bpm: 120, tracks: [track('Pair', 'audio', 0, clips)] }
    // Use the same preroll to cancel the master compressor's startup gain.
    const seekReference = await seek(p, 3)
    for (const curve of ['linear', 'power']) {
      Object.assign(clips[0], { fadeOut: 2, curveOut: curve })
      Object.assign(clips[1], { fadeIn: 2, curveIn: curve })
      const mix = await render(p, rate, 3)
      const resumed = await seek(p, 3)
      const midpoint = curve === 'linear' ? 0.5 : Math.SQRT1_2
      readings[curve] = []
      for (let ch = 0; ch < 2; ch++) {
        const reference = rms(mix, ch ? 2.5 : 0.5, ch)
        const value = rms(mix, 1.506, ch) / reference
        near(value, midpoint, 'Audio ' + curve)
        const gain = ch ? 0.54 : 0.46
        near(
          rms(resumed, 0.101, ch) / rms(seekReference, 0.101, ch),
          curve === 'linear' ? gain : Math.sin((gain * Math.PI) / 2),
          'Seek ' + curve,
        )
        readings[curve].push(+value.toFixed(4))
      }
    }
  } finally {
    keys.forEach((id) => media.delete(id))
  }
  const notes = [note(57, 1.75, 2), note(45, 0, 4)]
  const source = track('Source', 'bass', 0, [clip('MIDI', 5, 4, notes)])
  const faded = structuredClone(source)
  Object.assign(faded.clips[0], { fadeIn: 2, fadeOut: 2, curveOut: 'linear' })
  const song = (lane) => ({ ...project(), bpm: 120, tracks: [lane] })
  const dry = await renderInstrument(source, 120, rate, 5, rate * 2.25)
  const { buffer } = await freezeTrack(song(faded), 0, async () => 'temporary', rate)
  near(rms(buffer, 0.5) / rms(dry, 0.5), Math.SQRT1_2, 'MIDI frozen fade in')
  near(rms(buffer, 1.5) / rms(dry, 1.5), 0.5, 'MIDI frozen fade out')
  assert(rms(dry, 2.02) > 0 && rms(buffer, 2.02) < 1e-8, 'Silence after manual MIDI fade')
  const mix = await render(song(faded), rate, 4.2)
  const plain = await render(song(source), rate, 4.2)
  readings.midi = rms(mix, 4.006) / rms(plain, 4.006)
  near(readings.midi, 0.5, 'MIDI export')
  const resumed = await seek(song(faded), 8)
  const reference = await seek(song(source), 8)
  readings.seek = rms(resumed, 0.101) / rms(reference, 0.101)
  near(readings.seek, 0.46, 'MIDI seek')
  console.log('Fade render and seek checks passed', JSON.stringify(readings))
}
