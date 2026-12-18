# Windows validation for cure8daw 0.5.0

This development preview adds a project browser to both editions. The checks below ran on Windows x64. Use the [browser guide](web.md) for controls and privacy settings.

## Results

| Check | Observed result |
| --- | --- |
| Automated suite | 162 Node tests passed, with no skips. Eight separate plug-in checks passed using test fixtures. |
| Browser navigation | In the hidden desktop app, a live Google search for “circle of fifths music theory” displayed results. No personal browser profile was used. |
| Guest isolation | The test page lacked Node, app APIs and an opener. It started muted, stayed behind app dialogs, expanded and returned to split view. A new window request waited for confirmation. |
| Agent review | Browser commands required approval. Sharing started off. Scroll refreshed visible links. Changing a link after approval was requested prevented the navigation. A valid request followed the link and returned through history. Switching projects cleared the pending action. |
| Downloads and undo | The editor downloaded a generated WAV and a three-note Standard MIDI file from a local HTTPS test fixture. The MIDI download used a reviewed agent request. A simulated drag placed the WAV at beat offset eight. A reviewed import added the MIDI notes. Each operation undid in one step. The shelf stayed with its project. |
| Playback and recovery | A simulated unresponsive guest triggered the failure panel. The transport kept advancing, and reloading the page restored browsing. |
| Browser extension | Headless Edge and Chrome for Testing paired with the loopback listener in disposable profiles. A synthetic action in a test copy of the extension sent one selected URL, then pairing was forgotten. The normal Chrome build did not load via the headless test flags. A physical toolbar click remains unverified. |
| Model | Bundled Qwen3 0.6B produced the expected commands for six prompts using synthetic browser context. Deterministic shortcuts also cover common web commands. Model behavior varies with prompts. |
| Packaging | Extracted both installer payloads into separate directories. Checked archive integrity, core files, plug-in helpers, pipeline resources and all seven extension files. Confirmed no bundled engine or GGUF in Lite. Checked the bundled model digest in Full. |

## Editor stress test

The 48-track project contained 3,841 clips and 104,160 notes. In one run during packaging, the measured medians were 6.0 ms to select a clip, 10.9 ms for the arrangement, 18.3 ms for the dense piano roll, 34.9 ms for a full redraw and 0.1 ms for an undo snapshot. Extended scrolling, editing, undo and rendering checks passed. These figures measure synchronous editor work on this PC with the Web panel closed. They do not predict audio latency or the cost of a third-party webpage.

## Reproduce

Run `npm test`, `npm run smoke` and `npm run benchmark` from a prepared source checkout. The desktop self-test uses an isolated profile. The normal browser checks use a local fixture served through Electron's test session. For the additional live Google check only, set `CURE8_LIVE_WEB=1` in the development process before running `npm run smoke`. Packaged self-tests ignore that variable. Screenshots of the panel combine the editor and native page captures at their actual window bounds.

The extracted applications were exercised using `--self-test`. The installer wizard and OS file associations were outside the test. The installers are unsigned. Websites with special login, streaming, download or anti-automation requirements may behave differently. Tests of simulated failures and synthetic input do not establish universal compatibility. See the [earlier validation](validation-0.4.md) for audio ML and project-format test boundaries.
