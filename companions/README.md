# CURE8 Companions 0.1.0 Beta

Eight independently loadable native plug-ins bring the musical ideas behind the included
CURE8 extensions to other hosts. These versions render stereo audio. For editable MIDI,
track creation or clip duplication, run the matching .cure8ext command in CURE8.

## Install

1. Choose the architecture of your host. The Windows and Linux archives are x64.
   The two macOS 11+ archives target Intel and Apple silicon respectively.
2. Extract the ZIP. Copy individual plug-ins from VST3 into your host's VST3 folder.
   Copy each complete .vst3 directory, including Contents. Hosts using the older
   VST2-compatible format can use the files or bundles under VST2 instead.
3. Rescan and search for **CURE8**. Open the host's standard parameter editor.
   Load instruments on MIDI tracks and effects on stereo audio tracks.

| Host | VST3 folder | VST2-compatible |
| --- | --- | --- |
| Windows | `C:\Program Files\Common Files\VST3` | Add the extracted DLL folder to your host's scan list. |
| macOS | `~/Library/Audio/Plug-Ins/VST3` | Copy .vst bundles to `~/Library/Audio/Plug-Ins/VST`. |
| Linux | `~/.vst3` | Copy .so files to `~/.vst` or a host scan folder. |

The Windows files are unsigned. Mac bundles are signed ad hoc and have no Apple
notarization. Your OS or host may block installation. A compatible native host is
required. The archive has no browser plug-in, AU or standalone executable.

## Play the instruments

The five instruments embed CURE8 Atelier voices. You can use them without installing
Atelier. They receive MIDI and produce stereo audio with up to 32 concurrent voices
and no MIDI output. Note velocity sets the accent. Transport jumps clear live
sequences when the host reports position. Tempo follows the host from 20 to 400 BPM,
with a fallback of 120 BPM. One beat means a quarter note throughout.

* **Answer Back** — Set Phrase to four beats, play a short phrase and leave the next
  four beats free. Each capture starts at the first played note. It stores up to 64
  onsets. The reply starts on the capture boundary, plays the last note first and
  mirrors the intervals between onsets. Shift transposes the answer by up to an
  octave in either direction. Reply sets its relative velocity. The call and
  response use short, fixed articulations. Leave room at the end of the render.
* **Break Builder** — Hold a root note for a looping bar of kick, snare, hats and
  bass. Each pitch class selects a bass root starting at MIDI 36. Adjust Drums and
  Bass in dB and delay the offbeat sixteenths with Swing. Both parts share one
  stereo output.
* **Glass Steps** — Hold a tonic for a syncopated one-bar lead. Minor switches
  from major to natural minor. Release sets how long each step rings before its
  release tail. Swing changes the offbeat placement.
* **Midnight Changes** — Hold C4 to play Dm7, G7, Cmaj7 and Fmaj7 with close
  voicings. The key you play sets the tonic. Hold sets one to eight beats per chord.
  Minor switches to the natural minor scale. Spread pans chord tones across the
  stereo field.
* **Pocket Reset** — Play drum notes such as MIDI 36, 38 and 42. Each hit snaps
  to the next available sixteenth. Live input can land up to one step later.
  Swing offsets the offbeat steps, and Human adds repeatable timing variation
  up to 12 ms and velocity changes up to 15%. Kit selects Lowline or Hotwire.
  The clock uses host beat phase in quarter-note meters when available and
  otherwise counts from activation.

Break Builder, Glass Steps and Midnight Changes restart from the most recent
note-on. Release that note to stop scheduling. Allow triggered sounds to decay.
Answer Back and Pocket Reset respond to onsets. They can queue up to 64 events.
All channels feed a single instrument. MIDI CC 120 silences it immediately.

## Process stereo audio

* **Echo Lane** — Steps sets a repeat time of 1 to 32 sixteenths capped at eight
  seconds. At 120 BPM, 16 steps is two seconds. Return feeds up to 85% of the delay
  back into the line. Wet ranges from dry input to delayed audio only. Set Return
  to zero for a single repeat. Extend the bounce to capture the tail.
* **Side Light** — Adjust stereo balance with Pan and attenuate with Trim. Width
  controls side gain from mono at 0% to normal stereo at 100% and double width at
  200%. Leave headroom when widening.
* **Velvet Room** — Cutoff softens the source before the reverb. Room blends in
  stereo reflections from four coupled delays. Decay sets the approximate
  low-frequency decay time in seconds. Higher frequencies fall away sooner.

## Build and test

Use a full source checkout, Node.js 24, Git and a clean checkout of
[DPF at 4238e1c](https://github.com/DISTRHO/DPF/tree/4238e1c7f0351bbe488d79f0899c540543ac7583).
On Linux use GCC with C++17 support. On macOS use Xcode command line tools. On
Windows use Zig 0.13.0 and append `--zig <absolute-path-to-zig.exe>` to both Node
commands. Substitute your matching target for linux-x64.

```sh
git clone https://github.com/DISTRHO/DPF.git ../dpf
git -C ../dpf checkout --detach 4238e1c7f0351bbe488d79f0899c540543ac7583
node companions/build.mjs --target linux-x64 --dpf ../dpf
node companions/test.mjs --target linux-x64 --dpf ../dpf
```

Targets are windows-x64, linux-x64, macos-x64 and macos-arm64. For a single
format add `--format vst2` or `--format vst3` to both commands. Start with an
empty output directory for packaging. Builds use `build-cache/companions` unless
`CURE8_COMPANIONS_BUILD` points to a dedicated scratch folder. The staged DPF copy
skips a diagnostic when a VST3 host omits the output parameter queue. The source
checkout stays unchanged. The tests run DSP regression checks and load the freshly
built plug-ins into the CURE8 offline test host. No playback device is opened.

CURE8 Companions is distributed under GPL-3.0-or-later. See LICENSE and notices/
for framework and runtime terms. The VST2-compatible target uses the DPF
compatibility implementation. VST is a trademark of Steinberg Media Technologies GmbH.
