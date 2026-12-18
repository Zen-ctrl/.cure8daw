# Opening Logic Pro projects on Windows

Use **Ctrl+Shift+O** to choose a `.logicx` package folder or the parent folder of one project. You can also drag the package onto the app. Use **Ctrl+O** for a ZIP or a standalone project file. If you are moving a song from a Mac, first include the audio assets and compress the complete package with any accompanying **Audio Files** folder. Apple describes both [package and folder storage](https://support.apple.com/en-tm/guide/logicpro/lgcpce128e82/mac).

Read **Import report** before choosing **Save as .cure8**. Linked recordings are included in the new file when they have loaded successfully. Offline clips need their original media. The reader leaves the source intact. To start from scratch, press **Ctrl+N** and then **Ctrl+S**.

## What you get

- The reader selects the saved active alternative when present. Otherwise it uses alternative zero or the first available alternative. It imports one arrangement. Check the reported choice if you saved several.
- It looks for supported [ProjectData records](https://fileformats.org/audio/music-project/logicx/project-data/) in the [package](https://fileformats.org/audio/music-project/logicx/package/) and reads relevant binary or XML plist fields. A recognized arrangement can yield MIDI pitches, timing, velocity, region positions, names, audio references, initial tempo and key. Unfamiliar version labels can still carry readable records. Standalone `.logic` and `.lso` files are tried against these known layouts. Classic formats with different binary structures have no guaranteed reader.
- Keep **Media/Audio Files** or **Audio Files** with the project. A package can also link to an adjacent **Audio Files** folder when the package does not include its own. The added [CAF](https://developer.apple.com/library/archive/documentation/MusicAudio/Reference/CAFSpec/CAF_spec/CAF_spec.html) decoder handles packed interleaved integer PCM at 8, 16, 24 and 32 bits and floating point PCM at 32 and 64 bits. Compressed CAF and external libraries can remain offline.
- **Media recovery only** means the arrangement was unreadable. When possible, the reader recovers separate MIDI files and places audio on individual tracks at bar one. Additional audio lanes start muted. Rebuild the timing before mixing. An unsupported project without readable music gives an error.
- Check track sounds, trims, levels and tempo by ear. Audio Units, Flex, take folders, routing, automation and later tempo changes do not transfer. The destination uses a 4/4 grid. For a mix that depends on the original instruments or processing, bounce synchronized tracks from the original DAW and keep the original project.

## Validation

The local check used 13 packages. These include six [Packt projects](https://github.com/PacktPublishing/Jumpstart-Logic-Pro-10.6/tree/71b0f68d724306ae2bb8449fb1fe22bf0e42523b) from Logic Pro 10.5.1 and 10.6.1. Chapter 3 yielded 165 notes, and Chapter 15 yielded 927. The 38 recording references were tested without the external recordings to check offline handling.

Seven [LogicProFormatWriter fixtures](https://github.com/jonkubis/LogicProFormatWriter/tree/9935ca88a3fad4c4232eb9dd755149e9cc9b9b65/fixtures) covered empty, MIDI, audio and mixed sessions. The mixed package reported Logic Pro 11.2.2 in its saved metadata. Opening the same project from a Windows ZIP recovered the same seven region positions, lengths and three audio references. Saving a native copy and reopening it preserved all three WAVs byte for byte. The tempo-only project stayed empty. These tests do not establish support for every Logic release.

Run `node --test tests/logic-data.test.js tests/logic-packages.test.js tests/caf.test.js`. To include the external checks, set `CURE8_LOGIC_FIXTURES` to the folder containing the seven F-series packages and `CURE8_LOGIC_PACKT` to a folder containing the six Chapter packages. No third-party songs or fixture audio are included.
