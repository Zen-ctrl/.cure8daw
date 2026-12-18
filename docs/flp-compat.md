# Opening FL Studio projects and scores

Use **Open** on a copy of an `.flp`, an `.fsc` piano-roll score, or a ZIP project. Save the recovered session as a new `.cure8` file. Check the import warnings before relying on the arrangement. The source files stay unchanged.

## How the reader chooses a layout

- The reader checks chunk sizes and every event boundary, then uses version and playlist flags to prioritize candidate layouts. A version string can appear late or be absent. The [FLP variations](https://fileformats.org/audio/music-project/flp/) have different text encodings and record sizes. [Extended events](https://fileformats.org/audio/music-project/flp/fl26/events/) with known size classes are skipped safely.
- Early projects can use [16 pulses per quarter note](https://fileformats.org/audio/music-project/flp/fl1/header/), byte-level channel controls, [step pitches and volumes](https://fileformats.org/audio/music-project/flp/fl1/event-reference/patterns/), and one playlist event per placed pattern. The reader also handles the [change in channel level scaling](https://fileformats.org/audio/music-project/flp/fl6/) and the text transition to UTF-16LE.
- Each note event must fit a known 20- or 24-byte layout. A playlist event must align to 28-, 32-, 60-, 80-, or [88-byte items](https://fileformats.org/audio/music-project/flp/fl26/playlist-items/). The reader checks fields at every proposed record boundary. A pattern with a loop flag and explicit length can repeat through a trimmed placement. A score's pattern ID can be zero.
- When an unfamiliar payload has a trustworthy outer boundary, the importer warns and can keep other usable clips. Without a playable playlist, it lays out recovered patterns consecutively. This loses the original placements. Broken event framing, unsafe expansion or an unknown layout with no recoverable clips produce an error.

Check bass, pitch, drum substitutions, note velocities, trimmed loops and sample links. One arrangement is recovered. FL-specific slides, controller data, third-party sounds, automation, routing, effects, clip fades, project meter changes and sample stretching are outside this conversion. Earlier audio offsets are approximate. Keep the original DAW for exact rendering and export stems for essential sounds.

## Verification

Run `node --test tests/flp-compat.test.js src/imports/test.js`. The generated cases exercise missing and conflicting version hints, legacy step data, zero-based scores, ambiguous record lengths, partial recovery, corrupt framing and bounded loop expansion. A simulated future version exercises known records under an unfamiliar version tag.

For the separate local fixture test set `CURE8_FLP_FIXTURES` to a directory with [PyFLP test assets](https://github.com/demberto/PyFLP/tree/f937126b888ce94271bfea631b89166c74056530/tests/assets) under `PyFLP/tests/assets`, [node-flp projects](https://github.com/andrewrk/node-flp/tree/ba5fe0a4e8d85a43820aaf598873606a8ccfe0a0/test/flp) under `legacy-flp/test/flp`, and three [flpdiff projects](https://github.com/dawhubapp/flpdiff/tree/HEAD/tests/corpus/re_base) under `external` (`automation_resaved.flp`, `base_one_channel.flp`, `base_one_pattern.flp`). Run the same command again.

The local check opened 21 FLP projects from releases 9, 11, 20, 25 and 26, including templates. Of 12 FSC files from 20.8.4, 11 yielded playable notes and the empty score stayed empty. The six corrupt controls failed as expected. The earliest and simulated future layouts are synthetic checks. These results cover import structure and MIDI export availability. Fidelity still depends on the original session and its plug-ins.
