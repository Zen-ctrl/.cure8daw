// Speech never enters the recording graph, saved media bank or stem pipeline.
export function speechWav(samples) {
  if (!samples.length || samples.length > 31 * 16000) throw Error('Dictate up to 30 seconds.')
  const data = new Uint8Array(44 + samples.length * 2),
    v = new DataView(data.buffer)
  function tag(i, text) {
    for (const c of text) v.setUint8(i++, c.charCodeAt(0))
  }
  tag(0, 'RIFF')
  v.setUint32(4, data.length - 8, true)
  tag(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, 16000, true)
  v.setUint32(28, 32000, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  tag(36, 'data')
  v.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++)
    v.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32768))), true)
  return data
}
export async function convertSpeech(chunks) {
  const offline = new OfflineAudioContext(1, 1, 16000)
  const audio = await offline.decodeAudioData(await new Blob(chunks, { type: 'audio/webm' }).arrayBuffer())
  return speechWav(audio.getChannelData(0))
}
