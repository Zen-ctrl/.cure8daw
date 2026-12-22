import { applyPhraseEdits } from './phrase-model.js'

// A sampler draft has its own version, independently of the song revision.
// Rotate the token on every local change and consume it on first suggestion.
// Reading or proposing an edit cannot start sound, open a mic or print tracks.
export function phraseShare({ bridge, ready, snapshot, preview }) {
  let connection, token
  function rotate() {
    token = crypto.randomUUID()
  }
  function share(enabled) {
    connection = enabled && bridge()
    rotate()
  }
  function readable() {
    return !!connection && bridge() === connection && ready()
  }
  function read() {
    if (!readable()) return
    const { phrase, options, points } = snapshot()
    return { token, options, points, ...phrase }
  }
  function suggest(command) {
    if (
      !readable() ||
      command?.action !== 'voiceSampler' ||
      command.token !== token ||
      Object.keys(command).some((k) => !['action', 'token', 'edits'].includes(k))
    )
      throw Error('Share the current Sampler pattern and read its new token first.')
    const { phrase, options } = snapshot()
    const next = applyPhraseEdits(phrase, options, command.edits)
    rotate()
    preview(next, 'Connected agent', true)
  }
  return { read, suggest, share, rotate }
}

export function reviewChanges(before, after) {
  const summary = []
  for (const [lane, label] of [
    ['events', 'cuts'],
    ['bass', 'bass'],
    ['drums', 'drums'],
  ]) {
    const a = before[lane],
      b = after[lane]
    const count = b.reduce((n, e, i) => n + (a[i] && Object.keys(e).some((k) => e[k] !== a[i][k]) ? 1 : 0), 0)
    if (count || a.length !== b.length)
      summary.push(`${label} ${a.length} → ${b.length}${count ? ' (' + count + ' changed)' : ''}`)
  }
  return summary.join(' · ') || 'Same pattern'
}

// Keep dictation as an explicit mode. A guide with lyrics is only analyzed as music.
export async function spokenDirection(api, audio, signal) {
  const { speechWav } = await import('./agents/speech.js')
  signal.throwIfAborted()
  const offline = new OfflineAudioContext(1, Math.min(480000, Math.ceil(audio.duration * 16000)), 16000)
  const source = offline.createBufferSource()
  source.buffer = audio
  source.connect(offline.destination)
  source.start()
  const wave = speechWav((await offline.startRendering()).getChannelData(0))
  signal.throwIfAborted()
  const cancel = () => api.agents('cancelSpeech').catch(() => {})
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const text = await api.agents('speech', wave)
    signal.throwIfAborted()
    return text.slice(0, 500)
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}
