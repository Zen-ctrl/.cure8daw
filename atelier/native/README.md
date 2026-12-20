# CURE8 Atelier · 0.1.0 beta

A stereo software instrument with 20 original synthesized sounds. Pick a sound in your host's generic parameter panel and play a MIDI track. No sample downloads or accounts are required. Native builds use the host's controls. The individual visual designs are available in the browser edition.

## Install

Quit your audio host first. Install one format per host if possible. Copy the entire .vst3 directory, including Contents, to the VST3 folder. For legacy hosts copy the .dll, .so or .vst from the VST2 folder to the plug-in directory used by your host. Rescan instruments.

| System | VST3 | VST2-compatible |
| --- | --- | --- |
| Windows x64 | `C:\Program Files\Common Files\VST3` | A custom VST2 folder selected in your host |
| Linux x64 | `~/.vst3` | `~/.vst` |
| macOS 11+ | `~/Library/Audio/Plug-Ins/VST3` | `~/Library/Audio/Plug-Ins/VST` |

On Mac choose the same architecture as your host, including Intel when using Rosetta. Windows binaries are unsigned. Mac bundles use local ad hoc signatures without notarization. Your system may block these beta builds. Building from the source is an alternative.

## Controls

* **Sound** chooses one of 20 timbres for new notes. Held notes finish with their original sound.
* **Output** smoothly changes output gain. Lower it if many notes hit the soft ceiling together.
* **Tone** rolls off treble as you turn it down.
* **Spread** fans higher notes across the stereo field. Turn it down for mono.

For hosts showing normalized controls, the first sound is 0, the second is 1/19 and the last is 1. The last two sounds are percussion kits. Try MIDI notes 36, 38, 42 and 46. The instrument supports all 16 MIDI channels, per-channel sustain and 48 simultaneous voices. Host support for incoming controllers varies. A native VST host is required. The browser edition uses its own audio path.

## Build and test

Use Node.js 22 or newer. From the source repository root, check out [DPF](https://github.com/DISTRHO/DPF/tree/4238e1c7f0351bbe488d79f0899c540543ac7583) at the pinned revision outside this repository. Submodules are unnecessary.

```sh
git clone https://github.com/DISTRHO/DPF.git ../DPF
git -C ../DPF checkout --detach 4238e1c7f0351bbe488d79f0899c540543ac7583
node atelier/native/build.mjs --dpf ../DPF --target linux-x64
node atelier/native/test.mjs --dpf ../DPF --target linux-x64
```

Use g++ on Linux. For macOS, install Xcode Command Line Tools and use `macos-arm64` or `macos-x64`. For Windows, use `windows-x64` with `--zig /absolute/path/to/zig.exe` from Zig 0.13.0. The same Zig version can cross-compile `linux-x64`. Run the tests on the target system. Optional `--format vst2` or `--format vst3` builds or tests just that format. Use a fresh build directory for each release.

Outputs are under `build-cache/atelier-native/<target>`. Source, engine and build scripts are in `atelier/native` and `atelier/dsp`. Preserve this readme, the license and all notices with the binaries.

## Credits

Copyright 2026 CURE8 contributors. GPL-3.0-or-later. See LICENSE. No warranty.
The DPF wrapper and its compatible interface definitions are credited in notices/. The build modifies the VST3 wrapper to skip logging when the host omits the optional automation output queue. VST is a trademark of Steinberg Media Technologies GmbH. No vendor endorsement is implied.
