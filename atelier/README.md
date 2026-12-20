# CURE8 Atelier 0.1.0 beta

Twenty original instruments in one bank. All sound comes from the included synthesis engine. The browser version and native modules share the oscillators, filters, envelopes and drum models. Each voice is computed locally. No sample libraries, accounts or background services.

[Download Atelier](https://cure8.media/extensions#instruments) · [Source for this release](https://github.com/Zen-ctrl/.cure8daw/tree/atelier-v0.1.0/atelier)

## Native hosts

See [native installation and builds](native/README.md). Choose Sound in your host's parameter editor. Native controls use the host's appearance. For example, a normalized control value of 1 selects Hotwire and 0 selects Ember. The native instrument has 48 voices.

## Browser instrument

Use Chrome, Brave or Edge 140 or later. Unzip the Chromium download into a permanent directory. Turn on Developer mode at `chrome://extensions`, `brave://extensions` or `edge://extensions` and select Load unpacked. Choose the folder with manifest.json. In Firefox 140 or later, unzip the Firefox download and use **This Firefox → Load Temporary Add-on** at `about:debugging`. Choose manifest.json. This build is unsigned and must be loaded again after restarting Firefox.

Pin the instrument and click its toolbar icon to open a tab. Choose a sound and press Play. Edit a one-bar loop on the grid or play the keyboard directly. Z and X change the octave. Click Connect MIDI for optional external note input in browsers that support it. Esc releases notes and stops the sequence. The local instrument has 32 voices and uses the browser's audio device.

Edits and controls are kept locally per sound. Export before updating, moving or removing the extension. WAV includes the release tail. MIDI includes the tempo. The .cure8 download contains an audio print with muted, editable notes on a separate track. It works in CURE8 desktop or Browser Studio. Unmute the notes to hear them on the assigned instrument. The live keyboard is for playing and auditioning. Exports use the grid.

## Source and tests

From the source repository root use Node 24 and `npm ci`. Set ATELIER_ZIG to the path of Zig 0.13.0. Run `node atelier/build.mjs` and `node --test atelier/tests/*.test.js`. Archives, source artwork and unpacked extension directories are written below build-cache/atelier-web. The browser engine uses local WebAssembly in an AudioWorklet. It requires no native plug-ins or browsing permissions.

To exercise an actual Chromium profile, install `playwright-core@1.62.1` as an optional local testing dependency, set CURE8_TEST_CHROMIUM to the executable path for Chrome for Testing, Brave or Edge and run `node atelier/tests/chromium.mjs`. For Firefox set CURE8_TEST_FIREFOX to the executable path and run `node atelier/tests/firefox.mjs`. These tests open disposable muted profiles and invoke the extension launcher programmatically.

CURE8 contributors 2026. Licensed under GPL-3.0-or-later. The browser package includes the Geist font license. See the native packages for framework notices.
