# Project import and MIDI export

Use **Ctrl+O** to open a project file or ZIP. Use **Ctrl+Shift+O** for a Logic package or folder containing one project. Read **Import report** and choose **Save as .cure8** to make an editable copy. Start a native session with **Ctrl+N** and save with **Ctrl+S**.

See the [Live](../../docs/ableton-compat.md), [FL Studio](../../docs/flp-compat.md) and [Logic Pro](../../docs/logic-compat.md) guides for tested layouts and version coverage. The importer reads source files without rewriting them. A successful open means cure8daw recovered editable material. Third-party instrument programs, mixer graphs and automation can change the result substantially. For a mix that depends on those settings, export stems from the original DAW and bring them in as audio.

| Format | Recovered material | Important limits |
| --- | --- | --- |
| Ableton Live .als and .alc | Track names, initial tempo, common scale metadata, static volume, pan and mute, clip positions, looped MIDI notes, velocities and local audio references | Arrangement View takes priority. Session-only sets become consecutive scenes. Disabled clips and take lanes are skipped. Warp markers estimate source offsets. Audio plays at source speed. |
| FL Studio .flp, piano roll score .fsc and ZIP projects | Channel names, conventional tempo and mixer defaults, step events in older projects, pattern notes, playlist positions and trims, project-local audio | Selects one nonempty arrangement, preferring the active one. With no playable playlist, patterns are placed consecutively. Slides, automation, sampler programs, fades and mixer effects do not transfer. Legacy audio trims and channel levels are approximate. |
| Logic Pro .logicx packages, ZIPs and recognized .logic and .lso data | One alternative, supported MIDI notes, audio regions, local media, initial key and tempo | Unreadable arrangements may yield a media-only recovery. No Audio Units, Flex, take folders or automation. |
| LMMS .mmp, .mmpz and .mpt | Instrument tracks, names, tempo, notes, beat/bassline placements, initial mix settings, local sample clips and pattern sample lanes | Instruments are approximated, including one-shot drums. Embedded samples, effects and reversed playback are omitted. Both older and newer XML clip names are recognized. |
| MIDI .mid, .midi, .kar and RIFF .rmi | Standard MIDI types 0, 1 and 2, labels, velocity, sustain, program-family mapping, initial key and tempo, SMPTE division | Type 2 sequences play consecutively. Later tempo changes, pitch bends, lyrics and most controllers are omitted. Export writes type 1 at 960 PPQ, 4/4, with a tempo map containing one tempo and a major/minor key signature when available. Audio stays out of MIDI export. |

The engine uses quarter notes and a single tempo. Imported time signatures, custom tunings, probability, virtual instrument internals, vendor-specific preset formats and copyrighted sound libraries are outside this conversion. The source DAWs are still required for faithful rendering of projects using those features.

For an LMMS bundle, keep the project and its `resources` folder together or put both in the same ZIP. The reader resolves `local:` references within that folder layout. It uses the source meter when expanding pattern repetitions. A partial last bar of an instrument pattern includes its remaining silence, and sample lanes follow that repeat length. The destination score still uses 4/4. See [LMMS PatternStore](https://github.com/LMMS/lmms/blob/846fa2d8305cf054cd6f813b7fe5e8aa17572a64/src/core/PatternStore.cpp) and [LMMS DataFile](https://github.com/LMMS/lmms/blob/846fa2d8305cf054cd6f813b7fe5e8aa17572a64/src/core/DataFile.cpp).

## File handling

- The app calls the parser inside a worker. It bounds project input at 128 MiB, expanded XML at 192 MiB, decoded tracks at 512, clips at 40,000 and notes at 300,000. Loop expansion has a separate limit.
- A sample must resolve inside the project folder or a recognized installed Ableton Core Library folder. External locations, Windows device names, links and unsupported extensions remain offline. Use the source DAW's collect-and-save command before importing. At most 2,048 unique audio references are checked. The app also limits memory used by loaded audio.
- ZIP imports prefer a project over loose clips and MIDI. When several projects exist the shortest entry name wins and a warning identifies it. Only referenced audio can be written to the application cache. Files use names based on their SHA-256 hash. Limits are 10,000 entries, 128 MiB per sample and 256 MiB of cached audio per archive. Encrypted entries are unsupported.
- The parser ignores device state and never runs a plug-in from an imported path.

## Verification

Run the self-contained parser suite from the repository root with `node --test src/imports/test.js`. Its generated files exercise Live loops, Session View and scales, LMMS old and new structures, five FL playlist widths, step data, ZIP media, MIDI round trips, sustain, malformed input and external-path handling.

The Windows development checks also read these files locally. The repository excludes commercial demos and external fixtures.

| Source | Results |
| --- | --- |
| Installed Ableton Core Library plus public sets | 42 Live Sets across Live 8, 9, 10, 11 and 12, and 350 Live Clips were parsed. The Live 12 Suite demo produced 15 tracks, 64 arrangement clips and 9,657 notes at 167 BPM with its local audio linked. |
| LMMS examples | 38 compressed projects, 3 XML projects and 6 templates opened. The songs generated 136,901 notes. |
| FL Studio parser fixtures | 21 valid files from versions 9, 11, 20, 25 and 26 opened, including empty templates and instrument tests. 12 piano roll scores opened, including one empty score. All 6 intentionally damaged fixtures were rejected. FL 7, 21 and 24-style widths are additionally exercised by constructed records. |
| Logic packages | 13 packages including one empty session. A mixed project recovered seven regions and three audio assets both from its package and from a ZIP. |
| Independently generated MIDI | Three files from Mido 1.3.3 covering types 0 through 2 opened. Mido read 426 MIDI exports from the combined checks and confirmed track counts, tempo within 0.01 BPM, 960 PPQ and 263,624 matching note-on/off pairs. |

These are parsing and data checks. They include projects without notes, missing third-party sample libraries, and a large reference catalog with offline clips. They do not establish that every version or file type works or that the audio matches the original.

### Import and export performance

Local measurements on Windows using Node 24.19.0 compared the previous and updated readers on the same files. Times exclude app launch, audio decoding and disk writes for MIDI export. All 426 MIDI exports in the corpus matched the previous files byte for byte.

| Operation | Median before | Median after | Runs per version |
| --- | ---: | ---: | ---: |
| Resolve and parse the Live sample catalog with 2,682 clips | 2,744 ms | 1,133 ms | 3 |
| Read 47 LMMS projects and templates | 460 ms | 467 ms | 3 |
| Export the 41 loaded LMMS songs to MIDI | 40.3 ms | 13.9 ms | 7 |
| Export one synthetic 100,000-note track to MIDI | 57.1 ms | 10.7 ms | 7 |

The reader now checks up to eight audio references concurrently. ZIP extraction stays sequential to preserve its shared memory budget. The MIDI writer packs event times and note data before sorting and writes the bytes directly to a buffer. LMMS parsing time was essentially unchanged.

## Implementation references

- The original JavaScript readers use [LMMS DataFile](https://github.com/LMMS/lmms/blob/846fa2d8305cf054cd6f813b7fe5e8aa17572a64/src/core/DataFile.cpp), [note-range migration](https://github.com/LMMS/lmms/blob/846fa2d8305cf054cd6f813b7fe5e8aa17572a64/src/core/UpgradeExtendedNoteRange.cpp), [MIDI import](https://github.com/LMMS/lmms/blob/846fa2d8305cf054cd6f813b7fe5e8aa17572a64/plugins/MidiImport/MidiImport.cpp) and the [historical FLP importer](https://github.com/LMMS/lmms/blob/v1.1.3/plugins/flp_import/FlpImport.cpp) as implementation references for compression, pitch migration, timing, channel splitting and legacy event interpretation.
- The FLP record layouts were cross-checked with [PyFLP](https://github.com/demberto/PyFLP/tree/f937126b888ce94271bfea631b89166c74056530/pyflp), [extended FL events](https://fileformats.org/audio/music-project/flp/fl26/events/) and [playlist item widths](https://fileformats.org/audio/music-project/flp/fl26/playlist-items/). Live loop semantics were compared with [AlsMidi](https://alsmidi.utilpop.com/).
- Test inputs came from the local Core Library, [LMMS](https://github.com/LMMS/lmms/tree/846fa2d8305cf054cd6f813b7fe5e8aa17572a64/data/projects), [PyFLP](https://github.com/demberto/PyFLP/tree/f937126b888ce94271bfea631b89166c74056530/tests/assets), [node-flp](https://github.com/andrewrk/node-flp/tree/ba5fe0a4e8d85a43820aaf598873606a8ccfe0a0/test/flp), [flpdiff](https://github.com/dawhubapp/flpdiff/tree/HEAD/tests/corpus/re_base), [als2mid](https://github.com/twobob/als2mid/tree/HEAD/testfiles), [ableton-inspector](https://github.com/owenbush/ableton-inspector), [ofxAbletonLiveSet](https://github.com/satoruhiga/ofxAbletonLiveSet), [alsd](https://github.com/andrewcb/alsd), [als-parser](https://github.com/ununu-p2p/als-parser) and [live-sets](https://github.com/craffel/live-sets).
