# CURE8 Trace 0.1.0 Beta

Turn a solo voice, humming or a single-note instrument into note events while
the original stereo signal passes through. Trace runs locally. It needs a
desktop VST3 host that can route event output from an audio effect to a MIDI
or instrument track.

## Record the notes

1. Choose the ZIP for your host architecture and unpack it. Copy the complete
   **VST3/CURE8 Trace.vst3** bundle into the folder below. Rescan your plug-ins.
2. Insert **CURE8 Trace** on a stereo track containing your recording, or route
   a mic to that track and enable input monitoring. Trace also reads a mono
   signal on just one side. Use headphones to avoid mic feedback.
3. Set a separate MIDI or instrument track to receive **CURE8 Trace** events
   on channel 1. Arm it to record the incoming notes. Leave the source track
   enabled while playing or recording. For a mic, arm the source as well if
   you want to keep the take.
4. Play one pitch at a time. Leave a short gap between repeated notes and
   allow a moment of silence at the end so the last note can turn off.
   Stop recording and check the resulting MIDI against the source.

| Platform | Destination |
| --- | --- |
| Windows x64 | `C:\Program Files\Common Files\VST3` |
| macOS 11+ Intel or Apple silicon | `~/Library/Audio/Plug-Ins/VST3` |
| Linux x64 | `~/.vst3` |

Windows builds are unsigned. Mac builds are signed ad hoc and lack Apple
notarization. Some systems may block them. Use the build matching the host,
including when running an Intel host under translation on Apple silicon.

## Tune the detector

Use the host's standard plug-in parameter panel.

- **Gate** starts at −48 dB. Raise it to ignore quiet sounds or lower it for
  soft singing. This changes detection only. Audio passes at its original level.
- **A4** starts at 440 Hz. Set it to the reference pitch of your recording.
- **Stability** starts at 18 ms. Increase it to reduce stray notes or lower it
  to follow fast changes.
- **Transpose** shifts the outgoing notes by up to two octaves either way.

Trace works best with a clear single pitch around 65–1,100 Hz. It uses the
stronger stereo channel and a short pitch history. The dry path has zero
added delay. At the default settings, tracking a new note takes roughly
30–55 ms plus host buffering. Align recorded MIDI by ear if necessary.
Chords, noisy sources, extreme vibrato or fully mixed songs can cause
incorrect notes. This version outputs note on, note off and velocity.
It does not retune the audio or transmit continuous pitch bends.

Some hosts accept only audio from VST3 effects. If you cannot select the event
output, use the integrated **Trace** editor in CURE8 instead. The file picker,
recording workflow, editable notes and optional model review live in the
CURE8 application and Browser Studio. The VST3 is a separate live detector
with no model, network connection, standalone window or file storage.

## Build and tests

From the matching [CURE8 source](https://github.com/Zen-ctrl/.cure8daw),
with Node 24 and a native C++17 toolchain, run the following on Linux.

```sh
git clone https://github.com/DISTRHO/DPF.git ../dpf
git -C ../dpf checkout --detach 4238e1c7f0351bbe488d79f0899c540543ac7583
node trace-plugin/build.mjs --target linux-x64 --dpf ../dpf
```

Use `macos-arm64` or `macos-x64` on Mac with Xcode, and `windows-x64`
with `--zig path/to/zig.exe` on Windows with Zig 0.13.0. The build script
checks the pinned DPF revision. It stages wrapper changes for hosts with no
event or automation output queues and marks the monophonic note ID as
unspecified. It compiles, loads and tests the bundle with a local test host
without opening a playback device. Build files live under `build-cache/trace`
or the directory selected by `CURE8_TRACE_BUILD`. Package only the platform
subdirectory after a successful clean build.

CURE8 Trace is distributed under GPL-3.0-or-later. See LICENSE and notices/
for framework and runtime terms. VST is a trademark of Steinberg Media
Technologies GmbH.
