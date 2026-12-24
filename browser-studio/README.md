# CURE8 Studio for desktop browsers

Use **File → Trace · Pitch to MIDI** for an isolated voice or instrument. Record up to 30 seconds, open audio or select a clip. Edit the note blocks and save MIDI locally. For optional external review, copy the pitch request and paste the JSON response. Browser Studio never loads the native VST3. Use **File → Install, update or remove** for the steps for your browser.

Use **File → Audio converter** to make local copies of files or folders. Choose WAV, AIFF, FLAC, MP3, AAC, Ogg Vorbis or Opus. **Export → Render options** offers the same formats for a full mix or a selected track. Choose mono or stereo and set the sample rate, bit depth or bitrate. Use WAV, AIFF or FLAC for sample-accurate stems. Compressed delivery formats can add padding. The converter handles up to 500 files per batch, up to 512 MiB and 30 minutes per file, subject to available memory. A single file downloads directly. Batches download as one ZIP of up to 256 MiB. The encoder runs in an offline worker. No external service or desktop installation is required.

See [Writing in CURE8](../docs/writing.md) for suggestions, lessons, history, language and output options.

Open a local CURE8 editor in a tab. The toolbar button opens the studio or brings you back to it. Try Alt+Shift+8 if the browser has assigned the suggested shortcut. This beta runs on desktop Windows, macOS and Linux. No CURE8 desktop installation or account is needed.

Open **Extensions** for eight offline tools, [20 Atelier sounds and the Circuit sampler](../docs/circuit.md). The sampler plays your own recordings. Native plug-ins require the Windows or Mac app.

Open **Sampler**, choose a sound and click **Play it with your voice**. Record or import a guide, match the cuts and add audio and MIDI together. The [voice sampler guide](../docs/voice-sampler-model.md) covers live monitoring and editing. Model suggestions and the agent bridge are desktop features.

## Install in Chrome, Brave or Edge

Use Chromium 140 or later. Extract the Chromium ZIP to a permanent folder. Open chrome://extensions, brave://extensions or edge://extensions, turn on Developer mode and click **Load unpacked**. Select the folder containing manifest.json. Pin CURE8 Studio in the extensions menu. This is an unpacked desktop extension, installed manually.

## Try it in Firefox

Use Firefox 140 or later. Extract the Firefox ZIP. Go to about:debugging#/runtime/this-firefox, click **Load Temporary Add-on** and select manifest.json. This unsigned preview lasts until you restart Firefox. Save your work as a project before restarting. Firefox requires signing for permanent installation.

## Find files in this tab

Drop a folder onto Studio, or click **Library** and use **Add folder** or **Add files**. You choose the scope. Search the results by name, folder or format and choose **Open** or **Add audio**. The list stays in this tab and disappears when you clear it or reload Studio. No whole-drive access is requested. Scans stop at 10,000 matches or 50,000 entries per scan and skip hidden paths and paths deeper than 24 levels. Choose a smaller folder if you reach a limit.

An extension identifies a format candidate. Opening a project depends on the importer and the contents of the file. Studio can list Logic projects and VST candidates. It cannot load native plug-ins, inspect their code or open Logic bundles. A directory picker may hide empty packages. Try dropping the package directly.

Use **Organize copies** to preview all filtered results across pages. **Download ZIP** groups up to 512 nonempty project, MIDI and audio files by format, up to 256 MiB in total. The archive excludes plug-ins and directory packages. Duplicate names receive a number. Originals stay in place. The archive does not gather linked samples or preserve source folder layouts, so keep the original project and media together.

## Keep your work

Use **Save** to download a .cure8 project to your computer. Keep a copy before updating or removing the extension, clearing browser data or switching browsers. Your browser controls microphone permissions and the download location. The recorder uses the local audio input. Native desktop plug-ins and desktop helper programs are unavailable in this edition.

## Build and licenses

Get the [CURE8 Studio 0.23.0 source](https://github.com/Zen-ctrl/.cure8daw/tree/v0.23.0/browser-studio). Use Node.js 24 and install the locked dependencies with `npm ci`. Run `node browser-studio/build.mjs` at the project root to create two unpacked directories and two ZIP files under `build-cache/browser-studio/`. The build gathers the renderer and its imported modules, workers and local resources. The archives contain ordinary readable JavaScript. The browser runs the packaged code offline with no remote scripts, host permissions or access to page content.

Run `node --test tests/browser-package.test.js` to check the launcher, package contents and ZIP format. For a Firefox smoke test, set the environment variable `CURE8_TEST_FIREFOX` to the absolute path of the Firefox executable and run `node --test tests/browser-package-firefox.test.js`. This starts a muted, temporary profile with a test copy of the extension, invokes the launcher twice, checks the score and theory tools, transcribes a synthetic note and verifies a project download. It leaves your regular profile and release files untouched.

For Chromium, build first, install the optional test driver with `npm install --no-save --package-lock=false playwright-core@1.62.1` and point `CURE8_TEST_CHROMIUM` at Chrome for Testing, Brave or Edge. Run `node --test tests/browser-chromium.test.js`. It uses a muted, temporary profile and a synthetic melody to exercise local playback, score editing tools, project transfers, Voice sketch, MIDI, WAV and recovery. Keep the unpacked directory unchanged while testing.

CURE8 is GPL-3.0-or-later. See LICENSE. VexFlow and Lucide, Geist, Bravura and Academico, and the saxes and xmlchars XML readers carry separate notices in assets. No browser store endorsement is implied.
