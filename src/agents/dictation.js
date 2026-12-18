// The Windows speech recognizer receives a fixed, validated mono PCM WAV on stdin.
// No user text or audio ever appears on a command line or in a filename.
import { spawn } from 'node:child_process'
import { join } from 'node:path'

const recognize = String.raw`
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
$installed = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
if (!$installed.Count) { exit 10 }
$language = $installed | Where-Object { $_.Culture.Name -eq [Globalization.CultureInfo]::CurrentUICulture.Name } | Select-Object -First 1
if (!$language) { $language = $installed[0] }
$recognizer = [System.Speech.Recognition.SpeechRecognitionEngine]::new($language)
$buffer = [IO.MemoryStream]::new()
try {
  [Console]::OpenStandardInput().CopyTo($buffer)
  $buffer.Position = 0
  $recognizer.SetInputToWaveStream($buffer)
  $recognizer.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
  $words = [Collections.Generic.List[string]]::new()
  for ($i=0; $i -lt 32; $i++) {
    # System.Speech detaches the input after the final utterance.
    try { $phrase = $recognizer.Recognize() }
    catch [InvalidOperationException] { if ($words.Count) { break } else { throw } }
    if (!$phrase) { break }
    if ($phrase.Text) { $words.Add($phrase.Text) }
  }
  [Console]::Write(($words -join ' '))
} finally {
  $recognizer.Dispose()
  $buffer.Dispose()
}
`

export function checkedAudio(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 48 || bytes.length > 44 + 32_000 * 31)
    throw Error('Dictate up to 30 seconds.')
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (
    buf.toString('latin1', 0, 4) !== 'RIFF' ||
    buf.readUInt32LE(4) !== buf.length - 8 ||
    buf.toString('latin1', 8, 16) !== 'WAVEfmt ' ||
    buf.readUInt32LE(16) !== 16 ||
    buf.readUInt16LE(20) !== 1 ||
    buf.readUInt16LE(22) !== 1 ||
    buf.readUInt32LE(24) !== 16000 ||
    buf.readUInt32LE(28) !== 32000 ||
    buf.readUInt16LE(32) !== 2 ||
    buf.readUInt16LE(34) !== 16 ||
    buf.toString('latin1', 36, 40) !== 'data' ||
    buf.readUInt32LE(40) !== buf.length - 44 ||
    buf.length % 2
  )
    throw Error('Expected 16 kHz mono speech audio.')
  return buf
}

export async function transcribe(bytes, signal) {
  const data = checkedAudio(bytes)
  if (process.platform !== 'win32') throw Error('Dictation requires Windows desktop speech recognition.')
  const exe = join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  )
  return new Promise((resolve, reject) => {
    const child = spawn(exe, ['-NoProfile', '-NonInteractive', '-Command', recognize], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
      signal,
      timeout: 45000,
    })
    let text = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (s) => {
      text = (text + s).slice(0, 1200)
    })
    child.on('error', () => reject(Error('Windows dictation canceled or unavailable.')))
    child.on('close', (code) => {
      if (code !== 0)
        return reject(
          Error('Windows speech unavailable. Check your desktop speech language pack and system policy.'),
        )
      if (!text.trim()) return reject(Error('No speech detected. Try a short phrase.'))
      resolve(text.trim())
    })
    child.stdin.on('error', () => {})
    child.stdin.end(data)
  })
}
