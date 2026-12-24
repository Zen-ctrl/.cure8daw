# CURE8

**0.23.0 Beta** · [Website](https://cure8.media) · [Downloads](https://cure8.media/downloads) · [Manual](https://cure8.media/manual) · [Releases and checksums](https://github.com/Zen-ctrl/.cure8daw/releases)

Open **File → Trace · Pitch to MIDI** to import a short solo performance, record a take or use the selected clip. Edit detected notes over the pitch curve, audition the result, save MIDI or add it to the timeline. Model review is optional. **File → Install, update or remove** walks through setup for your current edition and platform. The [Trace VST3](https://cure8.media/extensions#trace) is a separate live MIDI effect for compatible desktop hosts.

Use **File → Audio converter** to make local copies of files or folders. Choose WAV, AIFF, FLAC, MP3, AAC, Ogg Vorbis or Opus. **Export → Render options** offers the same formats for a full mix or a selected track. Choose mono or stereo and set the sample rate, bit depth or bitrate. Use WAV, AIFF or FLAC for sample-accurate stems. Compressed delivery formats can add padding. The converter handles up to 500 files per batch, up to 512 MiB and 30 minutes per file, subject to available memory. Desktop batches go to one folder. Browser batches download as a ZIP of up to 256 MiB.

Open **Sampler**, load a sound and choose **Play it with your voice**. Hum a melody, sing or beatbox to trigger the cuts. **Live** previews short hits during recording. Afterward you can match sounds, adjust individual triggers and add a bass line and drums. Save a printed WAV alongside editable MIDI. **Keep voice** is optional. See the [voice sampler guide](docs/voice-sampler-model.md) for limits, desktop model suggestions and the MCP and HTTP interfaces.

Choose **Mascot** in Co-producer to enable a movable studio companion. Pick its tone, choose a writing style and use the included character or your own local image. The Critiquing Wizard can play the passage alongside its review. Both options start off.

Open **Drums** to sequence a beat or **Sampler** to play your own recording. Choose **Dynamics** for compression, sidechain or the master limiter. In **File → Critiquing Wizard**, check sample peaks and drum timing, describe your style and ask for a part. Analysis works offline. On desktop you can ask your connected model for feedback. The wizard shares the brief and measurements with that model when asked, without attaching audio.

Drag a box to select clips or notes, hold Ctrl (Cmd on Mac) to toggle items or use Shift for a range. Open **Manual** in the editor for platform-specific guidance or type `/help select all` in Co-producer. See [Companions](companions/README.md) for the optional desktop plug-ins.

Record audio and MIDI, arrange tracks, edit notes, read scores and mix offline. Open the included *Afterimage* session to explore the tools. CURE8 is free software under GPL-3.0-or-later. See the [third-party notices](THIRD_PARTY.md) for the engine, model, fonts and other dependencies.

[Writing tools and guided lessons](docs/writing.md) · [Atelier sounds, Circuit panels and sampler](docs/circuit.md)

![CURE8 arrangement and piano roll](docs/arrangement.png)

## File library

Drag a folder or plug-in into the arrangement, or choose **File → File library**. Add folders from any local drive. Use **Scan VST folders** on desktop to check standard plug-in locations. Search the current session by filename, folder, format or DAW. Indexed files also appear in global Find under **Files**. Clear forgets the index. Re-add a folder to discover new files.

Choose **Organize copies** to preview all matching files across pages. Desktop copies up to 4 GiB into a new folder with separate groups for each DAW, audio and MIDI. Browser Studio downloads a ZIP of up to 512 files totaling 256 MiB. Existing files stay in place. Keep original folders for linked media. Folder packages and plug-ins are excluded from copying.

A suffix identifies a candidate. Project discovery covers older and newer files regardless of the version in the file. Import still depends on the data each format exposes. Logic packages stay together and require desktop import. A VST listing does not run its code. Choose **Review** for a trusted VST2 DLL or VST3 on Windows, or a compatible VST3 bundle on macOS. Linux and Browser Studio index native plug-ins for reference only. Browser Studio can access only what you drop or select.

## Browser Studio

[Download the desktop browser extension](https://cure8.media/downloads#browser) or [build it locally](browser-studio/README.md). Open a CURE8 session from the toolbar in Chrome, Brave, Edge or Firefox. The editor runs offline in a tab. Save a .cure8 copy to continue on desktop. Chromium installation is manual and Firefox installation is temporary.

## Community extensions

Open **Extensions** beside the theme palette or press **Ctrl+K**. The [library and developer guide](extensions/README.md) cover eight preinstalled tools, custom controls, the AI builder and the offline phrase builder. Preview each change before applying it. Undo the whole edit with Ctrl+Z.

## Headless agents

Both editions include the [command line and MCP server](docs/cli.md). Use your own model or script to write music, edit notes and clips, mix tracks, save a project and render WAV or MIDI. The CLI runs with no display, sound device, model or account. Full and Lite share the same 40 actions.

```sh
node src/cli/index.js state --demo
node src/cli/index.js render --demo --seconds 8 -o preview.wav
node src/cli/index.js mcp --demo -o draft.cure8 --wav draft.wav --midi draft.mid
```

Run `npm ci --omit=dev --ignore-scripts` with Node 24 for a source-only CLI. On Windows the installer places `cure8.exe` beside `cure8daw.exe`. See the [SDK client](examples/mcp-agent.mjs) and [local Qwen example](examples/qwen-agent.mjs).

## Install and play

Choose one edition for Windows x64, Linux x64 or macOS (Apple silicon or Intel).

| Edition | Local AI |
| --- | --- |
| Full | Includes llama.cpp and Qwen3 0.6B Q8_0 for offline assistance. |
| Lite | Starts with no model or inference engine. Connect a provider, choose local weights or set up local inference later. |

Both editions have the same music editor and assistant connections. Larger models, external services and the [audio separation workers](pipeline/WORKERS.md) are optional. Windows supports VST2, VST3 and Proteus VX. macOS supports offline VST3 rendering with plug-ins matching the app architecture. Linux uses the built-in instruments. Check the [project import guide](src/imports/README.md) and work on copies of important sessions during beta.

Compare the SHA-256 value of your download with the release checksums. Windows and macOS beta builds have no verified publisher signature. macOS builds are not notarized. For Linux, make the AppImage executable before opening it. On Windows, both editions share an application ID. **Settings → Check releases** opens GitHub.

1. Start cure8daw and press **Space** to play the included 24-bar *Afterimage* session. Click the ruler to seek, use **L** to loop the song and **Home** to rewind. **F11** opens the falling-note piano view.
2. Click a clip to edit. Draw notes with the pencil, drag the right edge to change a note's length, right-click to erase, and drag velocity stems vertically. **Stacked** shows the other tracks behind the current notes. **Tab** folds the editor. Both dividers are draggable.
3. Double-click empty space on a lane to create a MIDI clip. Drag clips horizontally or between tracks. **Ctrl+D** duplicates a clip and **Ctrl+E** splits it at the playhead. Click a track name to rename, color, duplicate, move or remove it.
4. Choose **Theory** for the circle of fifths. Pick a major or relative minor key, then a mode such as harmonic minor. Click chords to hear them, turn on sevenths if desired and choose **Insert progression**. The **Scale** switch in the piano roll keeps newly drawn pitches in key.
5. Click **Device** for envelope, low-pass filter, delay, room and drive controls. Drag track gain and pan horizontally, or use **Mix**. **M** mutes and **S** solos. **Export** writes the stereo mix, the selected track as 44.1 kHz 16-bit stereo WAV, or all note tracks as MIDI.
6. Click the logo for the file menu. **Ctrl+O** opens supported projects and audio. Drop projects into the window to open them in tabs. Drop audio to import it into the focused project. **Ctrl+S** saves an editable, self-contained `.cure8` project. A rolling recovery copy is written after edits and can be reopened from the file menu. The original source project is never the destination of an import save.

## Navigate and reverse

Drag the line or its handle on the arrangement, piano roll or waveform. **Ctrl+wheel** zooms at the pointer. **Ctrl+R** reverses one audio clip. **Shift+Space** previews the post-effects mix backwards from the current beat or from the last clip at zero, for projects up to 10 minutes. **Scale lock** and the key selectors are above the piano roll. See [transport, waveform and pitch controls](docs/transport.md).

## See your music

**Try the release demo.** Open **World-Flight.cure8** with **Ctrl+O**, then press **Shift+F10** and **Space**. The example uses the built-in instruments. Its generator is [examples/world-flight.mjs](examples/world-flight.mjs).

Search for **3D world flight** with **Ctrl+K**. Start playback to follow a river through mountains under a ringed planet. Use **New world** for a new seed and palette. **Shift+F10** fills the window. Press **N** for new terrain, **V** to record or stop, and **Esc** to exit Cinema. **Audio** saves a stereo WAV. Compact WebM takes can run up to four minutes, subject to a size limit.

Press **F10** or open **Visuals** to see a live animation, the circle of fifths or both. Try **Generate**, drag to steer, click a note to pin it, or ask the assistant to change the look. Choose **Keep in project** and save as **.cure8** to recall it. The camera and **Video** controls save a PNG or a short WebM with stereo master audio. The [illustrated guide](docs/visuals.md) covers motion, recording and assistant controls. Audio-only pitch detection is approximate. Chord names follow MIDI.

## Snap clips and blend takes

Choose **Grid**, **Smart** or **Free** above the timeline. Hold **Alt** for a free move or **Shift** to layer clips. **Esc** cancels a drag. Drag two ends over each other on one track to crossfade, or choose **Avoid** to keep clips apart. Drag the squares below a clip title to shape its ends. **Ctrl+Shift+F** opens the fade editor with a waveform or note preview and **Listen**. See [Snap and crossfade](docs/snapping-and-fades.md) for controls, curves and examples.

## Customize the studio

Use **Ctrl+Shift+T** or the palette beside Find. [Theme Studio](docs/themes.md) previews 22 color controls, an HSV wheel, hex and RGB inputs, palette generation, individual color locks, global and per-field randomization, rounded controls and local photo or GIF backgrounds. Both editions include 14 [portable themes](themes/) and five layout choices. Pick a **Preset** in Colors, then change **Layout** separately. Studio remains the default. [Compare the six new themes](docs/themes.md#six-new-looks). **Save** adds a named preset, **Apply** remembers the look and **Library** imports and exports self-contained theme files. Neither the project data nor the audio engine needs to change for a preview.

## Find and edit

Press **Ctrl+K** for local search across the open sessions, notes, instruments, plug-ins, conversations, commands and settings. Choose an item with the arrows and Enter. **Theory** now supports dragging a single key, chord or the whole progression to the timeline. Choose **Freeze** for a reversible render of a MIDI track. Select any loaded audio clip and choose **Audio to MIDI** to make a muted local draft for melody, simple harmony or drums. See [the editing guide](docs/studio-0.6.md) for details and limits.

## Work across projects

Use **Ctrl+N** for another project, **Ctrl+Tab** and **Ctrl+Shift+Tab** to switch tabs and **Ctrl+W** to close one. Drag a tab to change its position. Each project keeps its editing history, playhead, saved destination, rolling recovery copy and assistant conversation. A switch stops playback and drops a pending agent edit to avoid applying it to the wrong project. Use the file menu for recovery copies. On startup the app retains up to 16 recent session backups plus the earlier single recovery file if present.

![Split project view](docs/workspace.png)

- **Split view** or **Ctrl+\\** places the current and next available projects side by side. If only one is open, the other starts blank. Drag the divider to resize the arrangements. Click either side to give it the transport and shared editor. **Single view** hides the comparison and keeps both tabs open. Only the focused project plays.
- Drag a clip to the other arrangement or to a project tab to make a copy. **Ctrl+C** copies a selected clip, **Ctrl+Shift+C** copies a whole track. **Ctrl+V** pastes a clip at the playhead or adds a track with its original positions. The project clipboard is local to this app session. MIDI keeps its musical beats. Audio keeps its real-time length. A conflicting destination or an incompatible track creates a new lane.
- Use **Ctrl+Z** in the destination to undo the transfer. The source stays intact. Save each project individually with **Ctrl+S**. Closing a dirty tab offers Save, Cancel or Discard. Save all work before quitting the entire application.

## Browse and bring in sounds

Click **Web** or press **Ctrl+L** to search Google or open a website alongside the active project's arrangement. Drag a finished audio or MIDI download from the shelf to a beat, or click **Add** to use the playhead when stopped or the next available bar during playback. The new tracks are undoable. The panel is available in both editions.

Use **Agent** to opt into sharing visible links for reviewed requests such as “Download link 2” and “Import download 1”. Select **Connect** to pair the optional Chrome or Edge extension. See the [browser guide](docs/web.md) and [extension setup](docs/browser-connection.md) for session behavior and limits.

## Voice and review

**Ctrl+Shift+Space** starts or stops a Windows dictation draft in Co-producer. Review the text and press Enter to send it to the current assistant. Try “Split with tab 2” or “Copy track to project 1” in Edit mode. The shield opens the optional local Freefall and Laya checks. They can require approval of an edit proposed by Qwen, your own model or an agent on the bridge. [Voice and decision setup](docs/agents.md) covers language packs, Python 3.12, installation, permissions and model limitations.

## Stems & MIDI

Both installers include the connection panel, [Windows setup helper](pipeline/WINDOWS.md) and [Python service source](pipeline/README.md). The ML packages and weights are optional downloads. Click **Stems & MIDI → Setup guide** to locate the setup folder. Pick the CPU or NVIDIA environment. Use a short excerpt to start.

The six primary stems, optional Demucs blend and three optional vocal layers come only from non-generative models. **Reconstruct MIDI** uses Basic Pitch by default. Gated noncommercial workers add MuScriptor, SAM Audio and optional Judge reranking. SAM guides are temporary MIDI inputs. Use **Save all & manifest** for the verified WAVs, MIDI, null score and stage timings. **+ Add track** inserts one file at bar one. See the [deployment and license notes](pipeline/WORKERS.md).

## Write with sheet music

Open a MIDI clip, then choose **Score** or press **Ctrl+Shift+M**. For a quick demo, start with *Felt Piano → Prelude* in the included session. Choose **Clip → Write**, click a line or space to enter a note, drag to move it or Shift-drag to resize it. **Group rests** makes short gaps easier to read without changing the sound. See [writing on the staff](docs/score-editing.md). Use Command instead of Ctrl on Mac. Arm an instrument track and press **R** to see a take as you play. Press **Space** to finish.

![Piano score with the MIDI editor](docs/score.png)

- **Roll** toggles the piano roll. Click a note group on the page to audition it while stopped, or jump to its beat during playback. **Clip** follows the selected phrase. **Track** lays out all its MIDI clips at their arrangement positions.
- Use **Follow** to turn pages during playback. Manual paging turns Follow off. Choose one, two, four or eight bars at a time. Use **+** and **−** to adjust notation size.
- **Piano** splits at middle C. **Guitar** includes six-string TAB, standard or Drop D tuning and capo. **Bass TAB** uses four strings. The fret numbers are suggested positions. Check the tips for difficult stretches or unavailable notes.
- **Drums** maps common General MIDI hits to percussion notation. Other layouts may need remapping. **Soprano**, **alto**, **tenor** and **baritone** sax show written pitch and written key. Treble, bass and viola parts use concert pitch. Switching parts keeps the sounding MIDI and chosen synth unchanged.
- Display timing uses 4/4 and the nearest eighth, sixteenth or thirty-second note. Rests, dotted values and ties are generated locally. Free timing, tuplets, independent voices and complex fingerings are approximations. The display grid leaves playback timing intact. **Quantize all** in the roll does edit the notes. Track view is read-only. PDF and MusicXML export are unavailable.

## Write with harmony

1. Choose **Theory**. Select a key in the circle of fifths or the root menu, pick a scale such as **Harmonic minor** or **Harmonic major**, then click **Play scale**. In the roll, **Scale** highlights pitches in key and snaps new notes.
2. Click degree buttons to hear and append chords or choose a preset. **7ths** adds a fourth voice. Change chord length, remove any chord by clicking its chip or use **Clear**. **Preview** plays the sequence at project tempo. Click again to cancel pending chords.
3. **Insert progression** writes a piano track at the current bar and opens Score. **Add melody** in Theory writes a separate lead using the sequence. To layer both parts, use the same starting bar. The working sequence and view controls are temporary. Insert the MIDI before saving your project.
4. Under **From MIDI**, click **Clip** or **Song** to estimate the harmony of audible pitched notes, including inversions and Roman numerals. Click a detected chord to hear the pitches. If a melody plays alone, try **Song** with its accompaniment audible. Check the key and listen back before relying on a chord label.

The notation and theory tools run offline in both editions, including when the assistant is off.

### Music theory aids

Open **Clip → Theory aids** to inspect a pitched MIDI note, see its scale degree and interval, and preview a harmony. **Next outside** steps through the striped notes. Use **Fit clip** to bring existing notes into the scale with one undo. To keep just the controls, switch **Tips** off in the panel or in Settings. **Theory → Theory aids** offers three next chords, with preview, drag and drop, and optional explanations. See the [illustrated guide and assistant controls](docs/theory-aids.md).

## Record and route

**Beatbox a rhythm and hum a melody.** Choose **Mic → Voice sketch** in Full or Lite. Keep your original WAV, separate pitched voice and mouth percussion, then edit melody and drum notes on individual tracks. For harmonies, record another pass from the same starting beat or try the stacked vocals option on a layered recording. [Voice sketch guide](docs/mic-takes.md#build-a-song-with-your-voice)

Choose **Mic · Audio + MIDI**. Start with **Audio + live MIDI** to follow a voice or a single instrument, or select **Audio + MIDI after recording** for chords or drums. **Space** finishes the take. The original WAV plays first and MIDI lands on a separate muted track at the same beat. In **Review take**, choose **Play together** to hear the original WAV and selected MIDI version in sync for up to 30 seconds. You can compare and export versions, clean audio or notes on new tracks, and switch the score to staff notation or TAB. See [record a performance](docs/mic-takes.md) for the three capture modes, limits and keyboard controls.

Use the settings icon to select the audio output, microphone or line input, and MIDI input. **Detect devices** briefly opens the microphone to reveal device names. Choose an audio track for microphone input or a MIDI instrument for note capture. Arm the track with its **R** button, press **R** on the keyboard to start, and press **Space** to finish. If no track is armed, select a new audio or MIDI track in the dialog. **A S D F G H J K** play the white keys and **W E T Y U** play the black keys.

The mic panel shows the input level and elapsed time. Audio recording uses a Web Audio worklet and stereo 16-bit PCM WAV. The internal instruments use Web Audio. This preview has no ASIO bridge, direct input monitoring, multichannel recording, MIDI hardware output, recorded tempo automation or gapless loop guarantee. Device latency varies. Keep a copy of any source audio.

## AI connections

Click **Connect AI** or the current model name under the prompt. You can also use **Settings → Manage connections**. The music editor, recording, score, MIDI tools and offline export work without a model.

![AI connections in Lite](docs/connections.png)

### Pick how to run the assistant

- **Lite** ships with the integration and setup tools. On a clean profile, the assistant is disconnected. It downloads nothing on launch. To run a local GGUF, choose **Install engine** to download the pinned Windows CPU build of llama.cpp (28 MB). Then use **Use GGUF** with trusted weights, **Download Qwen3** (639 MB), or the optional Qwen4 download. Removing the engine keeps your weights. The managed model removal buttons only delete the named managed copies. Your imported GGUF stays where you selected it.
- **Full** bundles the CPU runtime and [Qwen3 0.6B Q8_0](https://huggingface.co/Qwen/Qwen3-0.6B-GGUF). You can disconnect, choose other weights, use a server, or remove the small model. A fresh full installation includes it again. Both editions share project files and user settings. Optional Lite components stay in the user data folder.
- **Your inference engine** can run separately. Select **OpenAI-compatible**, enter the local port, path (usually `/v1/chat/completions`), exact model ID and optional bearer token. Your endpoint must accept non-streaming chat completions and return JSON for Edit mode. No local runtime download is required.
- **Your own agent** can answer the co-producer through **Custom agent · JSON**, or drive the DAW from another application using **Start bridge**. The [harness guide](docs/bridge.md) covers both directions, including MCP, REST and a small JavaScript client. Both connection types use 127.0.0.1 only. A third-party agent controls any onward transmission of project data.
- The [Qwen4 35B A3B](https://huggingface.co/Qwen/Qwen4-35B-A3B) option uses the [Unsloth Q2 quantization](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF) in two verified GGUF parts totaling 27.7 GB. Allow at least 32 GB of free disk space and preferably 48 GB of RAM. This large model remains untested here.

### Control the session

**Ask** returns text. **Edit** uses the same 56-command catalog for Qwen, compatible endpoints and connected agents. Click **56 commands** to search the available actions and fields. Examples include “Pan track 2 50% left”, “Set the key to D harmonic minor”, “Open guitar tabs for this track” and “Add four bars of drums”. For exact control, paste a command or batch as JSON into Edit. For example, this creates a piano part and opens its score.

```json
{"commands":[{"action":"setProject","root":"D","scale":"Harmonic minor"},{"action":"progression","degrees":[1,4,5,1],"beats":4,"seventh":true},{"action":"score","part":"piano"}]}
```

**Review every request** is the default. Check the targets and click **Apply** or **Discard**. The small CPU model may misunderstand complex requests. A request is rejected if the selection or project has changed since the proposal. **Ctrl+Z** undoes a batch of project edits in one step. View changes and transport commands are separate from the undo history.

Choose **Apply trusted edits directly** for hands-free editing and playback. This session setting applies to the connected assistant and bridge clients. Changing connections resets it. File operations, recording, device changes, settings, plug-ins, cross-project commands and opening the separation panel still require local review. File pickers and native plug-in trust prompts remain interactive. There is no general shell or arbitrary file access. Approval and credentials are managed by the person at the computer.

## Compatibility

See the [import matrix and test corpus](src/imports/README.md) and [plug-in host](src/plugins/README.md).

- Press **Ctrl+O** to open a file or ZIP, or **Ctrl+Shift+O** for a Logic package or single-project folder. See the guides for [Ableton Live](docs/ableton-compat.md), [FL Studio](docs/flp-compat.md) and [Logic Pro](docs/logic-compat.md). The reader also accepts LMMS projects and templates and standard MIDI files.
- Use **Save as .cure8** in the import report for an editable native copy. **Ctrl+N** and **Ctrl+S** create and save your own projects. Import depends on recognizable records and available media. The app does not write proprietary projects. Keep the original application for exact replay, vendor effects, warping, automation, routing and plug-in state.
- Keep audio in the project folder, or collect it in the source DAW before importing. Use **Relink** on an offline clip. The app blocks audio renders with missing audible media. Projects use a single initial tempo and 4/4 display. Audio plays at its source speed.
- Use **Plug-ins** to scan common directories or choose a trusted plug-in. The [host](src/plugins/README.md) renders 64-bit VST3 instruments and effects on macOS and Windows in separate processes. Windows also supports 32/64-bit VST2. Select a source track, choose a plug-in, set parameters or a program, and render. The original gets muted and the new audio track can feed another render. The [Proteus VX panel](docs/proteus.md) also supports a separate native editor and searchable Composer banks. Live inserts and arbitrary bus routing are unavailable. Plug-ins are native code that runs with your user permissions.
- Native files are limited to 512 MiB and individual imported samples to 128 MiB. External project audio loading is capped at 384 MiB per import. WAV bounces are limited to 30 minutes and 120,000 audible events in the render interval. The piano roll draws notes around the visible time range. Stacked view shows up to 5,000 background notes per window. Undo retains 40 edits, or eight above 64 tracks or 10,000 clips. Large sessions still need adequate RAM.

## Packaging prerequisites

Use build and temporary directories without braces in the path. Both packaging commands check for this because Electron Builder still uses a legacy glob dependency in its build tools. Project names inside the running app are unaffected.

## Build on Windows

Use Node.js 24, npm, PowerShell 7, curl and Zig 0.13.0. The build includes the LMMS VeSTige interface and uses its source formats as references. The arrangement and sound engine are original. The front end uses Electron, Geist and Lucide. The [third-party notices](THIRD_PARTY.md) describe the bundled dependencies. Original source is GPL-3.0-or-later.

```powershell
npm ci
node node_modules/electron/install.js
./prepare.ps1 -Zig C:\tools\zig\zig.exe
npm test
./src/plugins/test/build.ps1 -Zig C:\tools\zig\zig.exe -OutDir C:\scratch\cure8-fixtures
npm run smoke
npm run benchmark
npm start
npm run dist
npm run lite
```

Use `./prepare.ps1 -Lite` and `npm run lite` to build without fetching the AI runtime or model. Use `npm run smoke -- --lite` for a clean Lite test. The desktop self-test uses a temporary profile and writes `smoke-*.png` to its working directory. Set `CURE8_TEST_SET` to a local example project to exercise that import through the worker. `node tests/model.mjs` exercises the bundled engine directly.

## Build on Linux and macOS

See [native builds and playback checks](docs/desktop-builds.md) for target architectures, system requirements and packaging commands. Run the tests on the target platform before sharing a build.

## Model and dependency updates

The [update workflow](docs/ai-updates.md) checks supported models, upstream releases, licenses and hashes. Changes go through review and testing before inclusion in a release. Dependabot checks npm, Python and GitHub Actions.

## Test scope

The Windows 0.15.0 CLI checks cover both installers, offline PCM, frozen tracks, MIDI round-trips, transcription, permission boundaries, revision conflicts, and external agents. Use `node --test tests/cli-*.test.js` for the source CLI. Set `CURE8_TEST_CLI` to the absolute launcher path to exercise an installed build with `node --test tests/cli-e2e.test.js`.

See the [performance notes](docs/performance.md) for local measurements.

See [project browser validation](docs/validation-0.5.md) and [previous Windows validation](docs/validation-0.4.md) for measurements, limits and reproduction. The [command catalog](docs/commands.json), [example manifest](docs/example-manifest.json), [decision panel](docs/decisions.png) and [stem results](docs/stem-results.png) are included in the Tools ZIP.

The 0.13.0 run covered 418 browser, automation, agent, music, notation, audio and format tests and 12 plug-in checks. The supplied Proteus VX ZIP and EXB yielded identical sets of 1,024 presets. The original unsigned DLL was scanned statically. Synthetic VST2 instruments exercised editor launch, audition, MIDI bank selection, stereo output and cancellation. Playback from the actual Proteus instrument remains unverified. Theory checks cover 12 roots, 13 scales, range and collision handling, opt-out, pitch snapping, drag and drop, inserted voicings, undo, and assistant context. Recording tests use a synthetic input through the microphone worklet, compare exported WAV bytes, read exported MIDI, open guitar TAB, check an alternate staff and reload the four versions from a native project. Transport tests exercise dragging, reverse renders against reference audio, clock direction, clip splits, scale-locked recording and zoom. Visual checks exercise the oscillator and sample playback paths, a 440 Hz pitch estimate, view switching, Hold, animation and snapshot capture, an HTTP harness and local Qwen. Desktop checks also measure linear and equal-power fades, seek into a MIDI envelope, compare freeze and WAV levels, and exercise dragging, undo, cancellation and audition. The Python service has 29 tests, plus eight model adapter tests. The live Windows check used a local synthetic test file. SAM Audio and MuScriptor adapters were tested with simulated model responses. In earlier checks the official MCP SDK client exercised discovery, reading, a four-step project edit and readback. The test profiles covered both the installed and optional CPU engine paths using Qwen3. Format checks have covered 392 Live files, 33 FL Studio files, 13 Logic packages, 47 LMMS files and three independent MIDI files. The two packaged builds each opened a Logic, FL Studio and Live project and saved and reopened all three as native projects. These checks count parsed material and validate MIDI data. They do not compare mixes against the source DAWs. Desktop checks exercise startup, note editing, playback clock, stereo samples, undo, all 11 printed parts, live score refresh, chord detection, progression and melody insertion, assistant edits, MIDI capture with simulated key input and recovery with embedded media. Real microphones, physical MIDI keyboards, commercial VST collections and every Windows configuration remain unverified.
