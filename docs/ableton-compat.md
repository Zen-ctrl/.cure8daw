# Opening Ableton Live projects

Open a Live Set (`.als`) or Live Clip (`.alc`) from the file menu, or drop the file on cure8daw. Use **Collect All and Save** in Live first when possible. Keep the Samples directory beside the set. Save your changes as a new `.cure8` project.

## What carries over

The reader checks the XML structure after optional gzip decompression. An unfamiliar or missing creator string, edition or version number does not block import. A newer file still needs recognizable track and clip structures. Raw UTF-8 XML under a supported extension works, including a bare `LiveSet` and a `LiveClip` wrapper containing a direct MIDI or audio clip. These fragments have separate regression tests.

- The reader takes initial tempo, volume, pan and track activation from modern manual controls or legacy mixer events at or before beat zero. A manual control takes priority. A missing or out-of-range tempo produces a warning and a 120 BPM fallback.
- Track and group mute and solo states carry over. The main fader, clip placement, loop lengths, velocity and recognized project scales also carry over. Numeric scale identifiers follow [Live’s scale index](https://github.com/nathanturczan/Scale-Awareness-Bridge#scale-class-indexing-scale-navigator-vs-ableton). The distinction between textual and numeric identifiers is documented in these [Live XML notes](https://github.com/Ka1-S/LYNX-SHARE/blob/main/docs/analise/ALS_FORMAT.md).
- The reader resolves both modern sample paths and the older folder-by-folder references. It looks for files within the project and recognized Core Library directories. Unavailable files stay offline. [File limits and ZIP handling](../src/imports/README.md) still apply.
- Arrangement clips take priority. For a Session-only set, each occupied scene starts after the previous scene’s longest clip. Disabled clips, disabled notes and zero-probability notes are skipped. Other probability values play deterministically. Clips that cross the start of the song are trimmed at beat zero.
- For unwarped audio, the reader converts loop lengths from seconds at the initial tempo. Warp markers estimate source offsets. Audio plays at its original speed. Instrument substitutions, missing media, automation, tempo changes, take lanes, plug-ins and routing can all affect the result. Render important sounds in Live if they need to sound identical.

## Validation

The local check opened 35 sets and 350 clips from the [existing corpus](../src/imports/README.md). Each file went through the public importer and project normalizer. MIDI export was checked for projects containing notes. The seven extra public sets below ran in memory through decompression, XML conversion and normalization. Those checks did not fetch the audio referenced in those sets. No third-party projects or original media are distributed with these tests.

| Live generation | Sets | Live Clips | Examples |
|---|---:|---:|---|
| 8 | 4 | 0 | The [8.2.7 demo](https://github.com/liamja/Live-Inspector/blob/HEAD/demo.als) retained 110 BPM and the first channel’s −10 dB level. The [8.3.4 Jnana set](https://github.com/colinsullivan/Jnana/tree/HEAD/Jnana-Ableton-Demo) yielded 150 BPM, three tracks, nine Session clips and 155 note events within the playback windows. The [8.2.6 fixture](https://github.com/mgarriss/guard-live-set/tree/HEAD/spec) and [WebcamInstruments](https://github.com/timmb/WebcamInstruments) checked clip-empty tracks. |
| 9 | 5 | 0 | The additional [Jo party set](https://github.com/craffel/live-sets/tree/HEAD/DJ%20Sets) supplied a 98 BPM manual tempo. |
| 10 | 3 | 0 | Two additional [als-parser fixtures](https://github.com/ununu-p2p/als-parser/tree/HEAD/test/res) recovered a nested `Samples/Recorded` path and 12 scheduled notes in the drums test. |
| 11 | 4 | 0 | 234 clips and 43,569 scheduled notes across the sets. |
| 12 | 26 | 350 | Suite demo at 167 BPM with 15 tracks, 64 clips, 9,657 scheduled notes and nine linked audio clips. All 350 individual Live Clips contained MIDI. |

The 392 files include 13 sets with no supported clips. In the 385-file local corpus, 2,209 audio clip references resolved and 854 remained offline. These counts include repeated references. A successful parse cannot establish audible parity, universal version support or successful plug-in restoration. No real sets before 8.2.6 or after 12.4 were checked.

Run `node --test tests/ableton-compat.test.js src/imports/test.js` to exercise the offline regression fixtures.
