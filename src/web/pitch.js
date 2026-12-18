import { SoundTouch } from '@soundtouchjs/core'
import { analyzeLoop } from './tonality.js'
import { wav } from '../sound.js'

// Offline stereo pitch correction on a dedicated worker. Repeat edge material
// for interpolation/overlap, then cut back to exactly the original frame count.
export function matchPitch({ channels, sampleRate, bpm, root, minor, semitones }) {
  if (!Number.isInteger(semitones) || !semitones || Math.abs(semitones) > 6)
    throw Error('Choose a correction of one to six semitones.')
  if (
    !Array.isArray(channels) ||
    channels.length < 1 ||
    channels.length > 2 ||
    !Number.isInteger(sampleRate) ||
    sampleRate > 96000 ||
    sampleRate < 8000
  )
    throw Error('Unsupported sample format.')
  const n = channels[0].length
  if (n < sampleRate / 2 || n > Math.min(sampleRate * 90, 4704000))
    throw Error('Choose a loop between half a second and 90 seconds.')
  const before = analyzeLoop(channels, sampleRate, bpm, root, minor)
  if (
    !before.tempoFits ||
    before.suggestedSemitones !== semitones ||
    before.compatible ||
    before.shiftedScaleFit < 0.82
  )
    throw Error('This loop no longer matches the requested correction.')
  const st = new SoundTouch({ sampleRate })
  st.pitchSemitones = semitones
  const block = 4096,
    input = new Float32Array(block * 2),
    output = new Float32Array(block * 8)
  const pad = Math.round(0.2 * sampleRate),
    left = new Float32Array(n),
    right = new Float32Array(n)
  const l = channels[0],
    r = channels.at(-1)
  let cursor = -pad
  for (let start = -pad; cursor < n && start < n + sampleRate; start += block) {
    for (let i = 0; i < block; i++) {
      const j = (start + n + i) % n
      input[2 * i] = l[j]
      input[2 * i + 1] = r[j]
    }
    st.inputBuffer.putSamples(input, 0, block)
    st.process()
    while (st.outputBuffer.frameCount > 0 && cursor < n) {
      const len = Math.min(st.outputBuffer.frameCount, output.length / 2, n - cursor)
      st.outputBuffer.extract(output, 0, len)
      st.outputBuffer.receive(len)
      for (let i = 0; i < len; i++, cursor++) {
        if (cursor < 0) continue
        left[cursor] = output[2 * i]
        right[cursor] = output[2 * i + 1]
      }
    }
  }
  if (cursor !== n) throw Error('The pitch processor returned an incomplete loop.')
  const after = analyzeLoop([left, right], sampleRate, bpm, root, minor)
  if (!after.tempoFits || !after.compatible || after.scaleFit < before.scaleFit)
    throw Error('Pitch check failed. Try a different loop or add the original.')
  const bytes = wav({
    length: n,
    sampleRate,
    numberOfChannels: 2,
    getChannelData: (i) => (i === 0 ? left : right),
  })
  return { bytes, before, after }
}
