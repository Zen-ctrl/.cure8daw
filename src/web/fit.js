import { audio } from '../sound.js'
import { analyzeLoop } from './tonality.js'
const api = window.studio
export const fitKey = (p) => [p.bpm, p.root, p.scale].join('/')
const supported = (p) => ['Major', 'Minor'].includes(p.scale)
export const signed = (n) => (n > 0 ? '+' + n : String(n))
async function samples(t, id) {
  const bytes = await api.web('analyze', t.id, { id })
  const buf = await audio
    .ensure()
    .decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  if (buf.duration > 90 || buf.duration < 0.5) throw Error('Use a preview of 0.5 to 90 seconds.')
  return {
    channels: Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, i) => buf.getChannelData(i)),
    sampleRate: buf.sampleRate,
  }
}
export function getFit(t, id) {
  const fit = t.web?.fits?.get(id)
  return fit?.key === fitKey(t.state.p) ? fit : null
}
export function checkFit(t, f, refresh) {
  if (!f?.sample || f.status !== 'ready' || getFit(t, f.id)) return
  const p = t.state.p
  const fits = (t.web.fits ??= new Map())
  const fit = { key: fitKey(p), enabled: false, summary: 'Checking tempo and pitch…', pending: true }
  fits.set(f.id, fit)
  void (async () => {
    if (!supported(p)) throw Error('Pitch check supports major and minor.')
    const { channels, sampleRate } = await samples(t, f.id)
    if (t.closed || getFit(t, f.id) !== fit) return
    const a = analyzeLoop(channels, sampleRate, p.bpm, p.root, p.scale === 'Minor')
    fit.analysis = a
    const duration = a.tempoFits ? a.bars + ' bars at ' + p.bpm + ' BPM' : 'Off grid at ' + p.bpm + ' BPM'
    const pitch = a.compatible
      ? a.targetKey + ' fit'
      : a.detectedKey
        ? 'Likely ' + a.detectedKey
        : 'Pitch unclear'
    fit.summary = duration + ' · ' + pitch
    if (a.tempoFits && !a.compatible && a.suggestedSemitones && a.shiftedScaleFit >= 0.82)
      fit.shift = a.suggestedSemitones
  })()
    .catch((e) => {
      fit.summary = e.message
    })
    .finally(() => {
      fit.pending = false
      if (!t.closed) refresh()
    })
}
export async function fitted(t, file, fit) {
  const spec = fit.key
  const { bpm, root, scale } = t.state.p
  const data = await samples(t, file.id)
  const r = await api.pitchLoop({ ...data, bpm, root, minor: scale === 'Minor', semitones: fit.shift }, t.id)
  if (t.closed || fitKey(t.state.p) !== spec) throw Error('Project has changed. Review the loop again.')
  fit.result = r.after
  fit.summary = fit.analysis.bars + ' bars at ' + bpm + ' BPM · ' + r.after.targetKey + ' after fit'
  return {
    audio: {
      id: r.id,
      name: file.sample.title + ' (' + signed(fit.shift) + ' st)',
      bytes: r.bytes,
      sample: file.sample,
    },
  }
}
