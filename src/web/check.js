// Loaded only by --self-test. No live sites are required by either installer.
import { exportMidi } from '../imports/midi.js'
import { clip, note, track } from '../music.js'
const origin = 'https://samples.cure8.test'
let liveNext = false
function pulse() {
  const n = 22050,
    b = Buffer.alloc(44 + n * 2)
  b.write('RIFF')
  b.writeUInt32LE(b.length - 8, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(44100, 24)
  b.writeUInt32LE(88200, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++)
    b.writeInt16LE(
      Math.round(16384 * Math.exp((-6 * i) / n) * Math.sin((2 * Math.PI * 330 * i) / 44100)),
      44 + i * 2,
    )
  return b
}
const midi = () =>
  exportMidi({
    bpm: 89,
    tracks: [
      track('Glass Keys', 'piano', 0, [
        clip('Glass', 0, 4, [note(62, 0, 0.5), note(66, 1, 0.5), note(69, 2, 2)]),
      ]),
    ],
  })
function file(bytes, type, name) {
  return new Response(bytes, {
    headers: {
      'Content-Type': type,
      'Content-Disposition': 'attachment; filename="' + name + '"',
      'Content-Length': String(bytes.length),
    },
  })
}
export function install(ses) {
  if (liveNext) {
    liveNext = false
    return
  }
  ses.protocol.handle('https', (req) => {
    const u = new URL(req.url)
    if (u.origin !== origin) return new Response('Offline fixture', { status: 404 })
    if (u.pathname === '/pulse.wav') return file(pulse(), 'audio/wav', 'Pulse.wav')
    if (u.pathname === '/theme.mid') return file(midi(), 'audio/midi', 'Glass.mid')
    return new Response(
      `<!doctype html><title>Sample room</title><style>
  body{margin:10%;background:#eeeae1;color:#28231e;font:14px/1.5 system-ui;min-height:160vh}
  b{font:600 11px monospace;letter-spacing:2px}
  h1{font:normal 43px/1 Georgia;margin:1em 0 .8em;letter-spacing:-2px}
  a{font-weight:550;display:block;text-decoration:none;color:inherit;padding:16px 0;border-top:1px solid #c2b9ad}
  a span{float:right;font:12px monospace;color:#786551}
  a:hover{color:#a5481e}
  </style><body><b>STUDIO TEST LIBRARY</b><h1>${u.pathname === '/more' ? 'Collection two' : 'Sample room'}</h1>
  <a download="Pulse.wav" href="/pulse.wav"><span>WAV ↓</span>Pulse · A3</a>
  <a download="Glass.mid" href="/theme.mid"><span>MIDI ↓</span>Glass keys</a>
  <a href="/more">More samples →</a>
  <a style="display:none" href="/hidden">Secret</a>
  <a href="file:///unsafe">Local</a>`,
      { headers: { 'Content-Type': 'text/html; charset=UTF-8' } },
    )
  })
}
export async function checkBrowser(browser, op, live) {
  if (op === 'live') {
    liveNext = live
    return live
  }
  const { wc, view } = browser.inspect() || {}
  if (op === 'visible') return !!view?.getVisible()
  if (!wc || new URL(wc.getURL()).origin !== origin) throw Error('Check requires the sample room fixture.')
  if (op === 'secure')
    return {
      visible: view.getVisible(),
      muted: wc.isAudioMuted(),
      bounds: view.getBounds(),
      isolated: await wc.executeJavaScript(
        "['studio','require','process','Buffer'].every(k=>typeof window[k]==='undefined') && !window.opener",
      ),
    }
  if (op === 'popup') return wc.executeJavaScript("window.open('/more','_blank');void 0", true)
  if (op === 'wav' || op === 'midi')
    return wc.executeJavaScriptInIsolatedWorld(
      1003,
      [{ code: 'document.links[' + (op === 'wav' ? 0 : 1) + '].click();void 0' }],
      true,
    )
  if (op === 'change' || op === 'restore')
    return wc.executeJavaScript(
      "document.links[2].href='" + (op === 'change' ? '/changed' : '/more') + "';void 0",
    )
  if (op === 'failure') {
    wc.emit('unresponsive')
    return true
  }
  throw Error('Unknown test.')
}

// Electron captures the trusted editor and native browser as separate views.
// Keep the two bitmaps at their window bounds for a combined regression image.
export async function capturePanel(win, browser) {
  const { nativeImage } = await import('electron')
  const base = await win.webContents.capturePage()
  const { view, wc } = browser.inspect() || {}
  if (!view?.getVisible() || !wc) return base.toPNG()
  wc.invalidate()
  await new Promise((done) => setTimeout(done, 320))
  let guest
  for (let attempt = 0; attempt < 3 && !guest; attempt++) {
    try {
      guest = await wc.capturePage(undefined, { stayHidden: true })
    } catch {
      await new Promise((done) => setTimeout(done, 480))
    }
  }
  if (!guest) {
    console.log('Native screenshot skipped on hidden display')
    return base.toPNG()
  }
  const { x, y, width, height } = view.getBounds()
  const size = base.getSize()
  if (x < 0 || y < 0 || x + width > size.width || y + height > size.height || guest.isEmpty())
    throw Error('Native page capture failed.')
  const pixels = base.toBitmap({ scaleFactor: 1 }),
    content = guest.resize({ width, height }).toBitmap({ scaleFactor: 1 })
  if (pixels.length !== size.width * size.height * 4 || content.length !== width * height * 4)
    throw Error('Unexpected display scale.')
  for (let i = 0; i < height; i++)
    content.copy(pixels, 4 * ((i + y) * size.width + x), 4 * i * width, 4 * (i + 1) * width)
  return nativeImage.createFromBitmap(pixels, size).toPNG()
}
