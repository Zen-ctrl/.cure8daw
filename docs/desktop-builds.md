# Native Linux and macOS builds

Build on the operating system and CPU you intend to ship. Use Node.js 24, npm
and Git. The Intel Mac build also needs CMake and the Xcode command line tools.
The [manual workflow](../.github/workflows/desktop.yml) uses separate hosted
runners for Linux x64, Apple silicon and Intel Mac. Select a single target
to repeat just that platform or choose `all`. It can read the repository
and upload workflow artifacts. It has no release publishing step.

| Target | Full and Lite packages | Local engine in Full |
| --- | --- | --- |
| Linux x64 | AppImage | Pinned upstream Ubuntu x64 CPU build |
| macOS arm64 | DMG and ZIP | Pinned upstream Apple silicon build with CPU inference |
| macOS x64 | DMG and ZIP | CPU server compiled from the matching upstream commit |

## Build and verify

Run from the project root. Use a local graphical session for the application
checks. On a headless Linux runner, use Xvfb and a virtual PulseAudio sink
as configured in the workflow.

```sh
npm ci
npm test
node desktop.mjs --lite
node desktop/verify.mjs --lite
node desktop.mjs
node desktop/verify.mjs
```

Files and SHA256SUMS appear in
`dist/desktop/<Linux-x64|macOS-arm64|macOS-x64>/<Full|Lite>/`. For example,
`cure8daw-0.17.0-macOS-arm64-Full.dmg`. The output names follow the version
in `package.json`. Workflow artifacts are retained for seven days. Extract
the artifact before checking the sums. On Linux give the AppImage execute
permission if the artifact archive lost its executable bit.

The verifier checks the disk image, extracts the actual Mac ZIP or AppImage,
checks the bundled resources and opens the packaged application with an
isolated profile. It tests clip duplication and undo, project saving and
reopening, MIDI conversion, playback progress and non-silent stereo WAV
output. Full also starts the bundled server on loopback and requires a local
answer. Lite checks that no model or inference engine was packaged.

## Runtime and distribution

[The asset manifest](../src/ai-assets.json) pins the Qwen3 0.6B Q8_0 weights,
licenses, release archives and Intel source revision. [Native file
hashes](../src/native-files.json) cover the executable and required shared
libraries. Archive links and unrelated tools are skipped. Builds cache
verified assets in `build-cache/`. If a cached download fails validation,
replace only the affected cache entry before trying again.

- Linux targets a glibc distribution with OpenSSL 3, libgomp, GTK 3 and
  Chromium's normal desktop dependencies. The workflow uses Ubuntu 24.04.
  Offline CLI rendering loads the ALSA and PipeWire shared libraries, even
  without an audio device. On Ubuntu 24.04 these are `libasound2t64` and
  `libpipewire-0.3-0t64`. Ubuntu 22.04's stock PipeWire 0.3.48 lacks
  `pw_stream_get_time_n`, which the offline renderer requires.
  CI runs the offline CLI on Ubuntu 24.04 and verifies the same two
  AppImages by checksum on an Ubuntu 22.04 desktop runner that permits
  sandboxed user namespaces. Require both jobs to pass before publishing.
  A local verification without the CI flags runs both checks on one host.
  The AppImage requires a functioning browser sandbox. Its stock launcher
  can add a flag that disables sandboxing when user namespaces are unavailable.
  In that case CURE8 stops before opening a project or browser. Check that
  the desktop provides the `unshare` utility and supports user namespaces.
  If a security policy restricts them, ask your administrator for an
  app-specific rule. Keep host security settings enabled. The verifier checks
  both the refusal path and the sandbox status of the actual renderer.
- The Mac app uses an [ad-hoc signature with hardened runtime](https://www.electron.build/v26/docs/features/code-signing/code-signing-mac/).
  The verifier checks the signature. These test packages have no Developer ID
  or Apple notarization. Gatekeeper may block downloaded copies. Use a
  Developer ID and notarization for public distribution.
- On both systems, Full can disconnect or disable the built-in model without
  modifying the app image. Choose Lite to keep bundled weights off disk.
  Both editions can use a local model service or custom agent. Lite has an
  optional verified engine download on Linux x64 and Apple silicon. The
  pinned upstream release lacks a prebuilt Intel Mac archive, so Intel Lite
  uses connections only.
- macOS builds require Xcode command-line tools. The build compiles and signs
  a universal helper and tests VST3 instruments, effects and a test editor.
  Use a VST3 matching the app architecture. See [plug-ins](../src/plugins/README.md).
- VST2 hosting, Proteus VX, Windows speech dictation and the
  pinned Laya installer currently require Windows. Normal microphone
  recording and the optional Python Freefall review path remain separate.
  Use the existing `prepare.ps1` and `pack.mjs` workflow for Windows.
