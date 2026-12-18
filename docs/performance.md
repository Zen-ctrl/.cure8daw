# cure8daw 0.3.1 | Windows performance and reliability

## Editor

On this PC, the largest improvement was selecting a clip in a long arrangement. A click now updates the selection and editor. Undo history starts with an actual edit. A saved revision shares the unchanged notes, so moving a clip, adjusting the mix or reviewing an agent request avoids copying every note.

| Measured operation | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| Select a short clip in a 48-track song | 187.2 ms | 4.6 ms |
| Rebuild the piano roll for a 12,000-note clip | 284.9 ms | 12.0 ms |
| Rebuild the arrangement | 89.8 ms | 7.0 ms |
| Redraw the whole editor with the long clip open | 314.4 ms | 26.1 ms |
| Capture an undo snapshot | 56.2 ms | 0.1 ms |
| Redraw the small bundled demo | 7.4 ms | 7.7 ms |

The stress project contains 48 tracks, 3,841 clips and 104,160 notes. The arranger mounted 91 clips in the initial window, down from 3,841. The long clip needed 978 note and velocity elements in the first window, down from 24,000. Scrolling loads the next set of notes. The old 20,000-note display cutoff is gone.

The Windows x64 comparison used Electron 45.8.1 at 1512 × 945 with the same synthetic fixture and timing code. The 0.3.0 baseline used commit `f9fdd02` with the benchmark entry point added. Each run warmed up once and took the median of five measurements, or nine for snapshots. The table compares one baseline run to the middle result of three release runs. For the release, selection measured 4.4–4.7 ms and the roll measured 11.6–14.7 ms. The demo saw little change. Timings include synchronous work and forced layout. Canvas painting, display presentation, audio driver latency and file I/O are outside these timings.

After timing, the test scrolled to track 48, moved clip 80, checked undo and redo, extended the take to 22,400 notes, adjusted velocity on its last note, jumped to note 12,346 and changed its pitch. It checked both note edits against undo and inspected the final arrangement canvas for pixels.

## Playback, score and files

| Operation | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| Repeated seek, 98,304 notes | 15–21 ms | 0.40–0.44 ms |
| Audio parameter writes for 1,000 pan changes | 449,000 | 1,000 |
| Sources scheduled for one second of a 64-track render | 98,304 | 512 |
| Prepare 12 uncached piano pitches | 202–220 ms | 25–26 ms |
| Retrieve a four-bar score page from 262,144 notes | 16.19 ms | 0.16 ms |
| Toggle sevenths in Theory with 65,536 notes | 16.79 ms | 0.29 ms |
| Assign guitar positions for a 512-note line | 24.95 ms | 9.43 ms |
| Parse and resolve a Live catalog with 2,682 clips | 2,744 ms | 1,133 ms |
| Read all 47 LMMS projects and templates | 460 ms | 467 ms |
| Export the 41 LMMS songs to MIDI | 40.3 ms | 13.9 ms |

The audio probe uses a simulated Web Audio graph at 44.1 kHz. Two runs measured 24 seeks each. Cold playback setup for the 64-track session remained around 43–45 ms. The score probe reports JavaScript preparation after two warmups, with seven measured samples. The first harmony analysis after an edit still took about 20–24 ms. Import checks used three reads per version and seven MIDI export runs. LMMS parsing was essentially unchanged. See the [import matrix](../src/imports/README.md) for format details.

## Fixes and checks

- Seeking into held notes and trimmed samples now uses the elapsed phase. The scheduler queues the next loop downbeat early and keeps recording beyond the loop boundary. Mix changes update only the parameters that changed.
- The score and stacked roll handle sustained notes and trimmed clips more accurately. Adjacent pages no longer trigger false fingering and sax overlap warnings. Selecting a note in the clip score brings the correct note into view in the roll.
- LMMS bundles can resolve `local:` sample paths, including pattern sample lanes. A partial pattern bar keeps its final silence. FL Studio imports can fall back from an unusable active playlist. Live harmonic-major metadata and MIDI pedal resets are handled.
- Native saves reuse the original audio buffers and write a temporary file before replacing the destination. Recovery saves complete in order. Regression tests cover a slow earlier save, an intervening write error and byte-for-byte native project compatibility.
- 133 automated tests and eight plug-in checks passed. All 47 agent command types passed proposal validation. Desktop checks exercised selected edits, review, undo, transport, MCP, REST, a local harness, MIDI and WAV round trips, and recovery with embedded audio.
- 456 valid files opened and six intentionally damaged FL fixtures were rejected. All 426 MIDI exports matched the earlier independently checked files byte for byte. These tests do not establish faithful mix reproduction across source DAWs.
- Both Windows installers are unsigned development previews. Use copies of important projects. Testing used synthetic VST2 and VST3 fixtures and simulated MIDI input. Physical controller latency, live microphone recording, commercial plug-ins and universal project compatibility remain unverified.

## Reproduce

Run these commands from a prepared Windows source checkout. The desktop checks use a temporary profile. The dedicated plug-in suite also requires the fixture build described in the repository README.

```powershell
npm test
npm run benchmark
node examples/audio-benchmark.mjs
node --expose-gc tests/notation-bench.js
npm run smoke
$env:CURE8_FIXTURES = 'C:\scratch\cure8-fixtures'
node --test src/plugins/test/host.test.js
```

## 0.14.0 WAV export

On a local Windows x64 run with a 90-second stereo signal at 44.1 kHz, median PCM16 encoding time over seven runs fell from 59.37 ms to 41.17 ms. Both encoders produced identical bytes. This measures the encoder alone, excluding rendering and disk I/O. Mix export and stem preparation also yield between chunks when the encoder is busy, so the editor can process input.
