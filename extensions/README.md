# CURE8 music extensions

A `.cure8ext` file describes one tool in JSON. CURE8 supplies the controls and performs the music edits. Packages contain no scripts, native binaries, external assets or network requests.

**Try Answer Back.** Open *Afterimage*, select a MIDI clip with room after it, and open **Extensions**. Review and install [Answer Back](included/packages/answer-back.cure8ext). Open it in **Installed**, set **Reply pitch** to 7 and choose **Preview**. Choose **Apply** to add a reversed reply a fifth higher. The source stays in place. Undo removes the reply.

## Try the source build

Extensions work in [CURE8 0.15.0 Beta](https://cure8.media/downloads) and later, in both Full and Lite. To try the current source with Node.js 24 and npm, run these commands in a fresh checkout.

```sh
npm ci
node node_modules/electron/install.js
npm start -- --lite
```

Open the grid icon beside the theme palette, or press **Ctrl+K** and choose **Extensions**. The same tools work in Full. The offline phrase builder and the bundled tools need no model, account, microphone or audio download. See the [desktop build instructions](../README.md) to prepare the local model and native helpers for a Full build.

- **Discover** includes the eight tools below. **Refresh from GitHub** reads the public catalog. Opening a listing checks its package against the catalog's SHA-256 digest. **Use included tools** switches back to the offline set.
- **Installed** lets you import a `.cure8ext` file, review its commands and install it. Opening an installed tool shows sliders for its settings. Click **Preview**, check the changes and choose **Apply**. The whole edit is one undo step. Disable removes the search shortcut. Removing a tool leaves its previous edits in the song.
- **Create** can use a connected model or the offline phrase builder. Try “Transpose up 7 semitones and add 20% reverb.” The AI option sends the prompt and supported actions to your provider without attaching your session. Installation and applying an edit are separate choices.
- **Developer** lets you inspect, edit and validate JSON. Use **Export** to share the definition. Change the ID in the editor before installing a fork. When replacing an existing ID, export the installed copy first if you want to keep it.

The preview lists the changes that Apply will make. The catalog accepts only named music operations. Version 1 excludes scripts, arbitrary panels, audio processors and external binaries.

## How publication works

Anyone can propose a tool. Use one pull request for the package files and generated catalog. Submit changes to the SDK or application separately. Do not attach installers, archives, links or external assets to a package. Approval to run a GitHub check is separate from approval to publish.

The catalog accepts plain JSON with a fixed set of controls and music operations. A listing’s SHA-256 digest checks that downloaded bytes match the reviewed package. It does not establish the author's identity. Review the command list even for a file a friend sends you.

The desktop’s **Refresh from GitHub** reads the [owner-approved channel](https://github.com/Zen-ctrl/.cure8daw/tree/extensions-approved/extensions). Merging a pull request alone does not update that channel. The owner checks the exact commit, reviews the changes, verifies the catalog and antivirus results, and tests the musical effect before advancing the channel. Existing installations require a separate review to update. If a tool needs to be withdrawn, remove it from the catalog and publish the reviewed correction. People who already installed it can disable or remove it locally.

Source builds and installers read their offline tools from `extensions/included/`, a separately reviewed snapshot. Leave this directory unchanged in a catalog submission. An online withdrawal cannot recall an installed or bundled copy. An updated desktop build is required to replace the bundled copy.

## Eight starting points

| Tool | Start with | What it does |
| --- | --- | --- |
| [Answer Back](packages/answer-back.cure8ext) | MIDI clip | Copies a phrase and reverses and transposes the reply. |
| [Pocket Reset](packages/pocket-reset.cure8ext) | MIDI clip | Snaps starts to sixteenths, then adds slight variations in timing and velocity. |
| [Velvet Room](packages/velvet-room.cure8ext) | Track | Pairs low-pass cutoff with reverb level. |
| [Side Light](packages/side-light.cure8ext) | Track | Pans a part and trims its level in dB. |
| [Midnight Changes](packages/midnight-changes.cure8ext) | Current bar | Writes four piano seventh chords in the project key. |
| [Glass Steps](packages/glass-steps.cure8ext) | Current bar | Generates a syncopated lead with adjustable release. |
| [Break Builder](packages/break-builder.cure8ext) | Current bar | Creates drum and bass tracks of equal length. |
| [Echo Lane](packages/echo-lane.cure8ext) | Audio or MIDI clip | Places one repeat after an adjustable gap. |

## Write your first tool

Save the following as `octave-reply.cure8ext` using UTF-8 without a byte order mark. In CURE8, open **Extensions** and import the file. Try it on a pitched MIDI clip with space for a second phrase.

```json
{
  "schema": 1,
  "id": "octave-reply",
  "name": "Octave Reply",
  "author": "Your name",
  "description": "Repeat a MIDI phrase one octave higher or lower, or keep its original pitch.",
  "version": "1.0.0",
  "category": "MIDI",
  "controls": [
    { "id": "pitch", "label": "Shift (semitones)", "min": -12, "max": 12, "step": 12, "default": 12 }
  ],
  "commands": [
    { "action": "duplicate" },
    { "action": "transpose", "value": "$pitch" }
  ]
}
```

Commands run in order. Each starts with the selection left by the previous command. Here `duplicate` selects the new copy, so `transpose` affects only that copy. A generator selects its new track and clip. Track settings after a generator affect that new track. A track setting after `duplicate` affects the whole track, including the source clip.

## Schema 1 quick reference

Use all nine package fields shown above. Additional fields are rejected. One file can contain up to 32 KiB.

- **Identity.** Use 1–48 lowercase letters or digits separated by single hyphens for each ID. Avoid reserved device names, `constructor` and `prototype`. Use three numeric version components with up to six digits each and no leading zeroes.
- **Display.** Use trimmed, single-line plain text. Limit the name to 56 characters, author to 48, description to 200 and each control label to 48. Omit links and markup. Choose `MIDI`, `Mixing`, `Writing` or `Arrangement`.
- **Controls.** Supply zero to six controls with distinct IDs. Each needs the six fields in the example. Use finite numbers, `min < max` and a positive `step` of at least 0.000001. Both `max` and `default` must lie on the grid starting at `min`, with at most 100,000 steps. Each control must be used.
- **Commands.** Include 1–12 commands. Each has an `action` and only the fields listed below. Any numeric command argument, including a single degree in an array, can be a literal number or an exact reference such as `"$pitch"`. The entire control range must be valid everywhere it is used. Integer fields require integer steps and endpoints.

| Action | Fields and behavior |
| --- | --- |
| `duplicate` | Copies the selected clip immediately after itself. |
| `move` | `value` from −128 to 128 whole bars relative to the clip. Stops at the start of the song. |
| `transpose` | `value` from −36 to 36 whole semitones. MIDI pitches stay in 0–127. |
| `quantize`, `reverse`, `humanize` | No arguments. Snap MIDI starts to sixteenths, reverse note timing, or randomize timing and velocity slightly. |
| `volume`, `setVolume` | `value` is a relative change from −72 to 72 dB or an absolute level from −60 to 12 dB, respectively. The track level stays within −60 to 12 dB. |
| `reverb` | `value` from 0 to 100 percent. |
| `setTrack` | Supply at least one of `pan` (−1 left to 1 right), `volume` (−60 to 12 dB) or an `fx` object. Allowed effects are `reverb` (0–1 fraction), `attack` (1–500 ms), `release` (10–2000 ms) and `cutoff` (80–20000 Hz). Include at least one setting inside `fx`. |
| `chords`, `pad`, `drums`, `bass`, `arpeggio` | Generate a new track at the current bar. Optional `bars` from 1 to 16, whole numbers only, defaults to 4. |
| `melody` | Same `bars` option. Optional `degrees` contains exactly eight **zero-based** steps from 0 to 13. With these steps, choose an optional `rhythm` of `straight`, `sparse`, `syncopated` or `flowing`. |
| `progression` | Add a piano track at the current bar. Supply `degrees` with 1–16 **one-based** degrees from 1 to 7 in the current scale. Optional `beats` per chord ranges from 0.125 to 128 and defaults to 4. Optional `seventh` is a boolean and defaults to false. |

The host checks the actual project when staging edits. A missing selection, a frozen clip or an unavailable scale degree can prevent the whole edit. Packages cannot specify track or clip indexes, open files, change devices, start playback or recording, access the browser or invoke plug-ins.

## SDK

The [SDK](../src/extensions/sdk.js) is an ES module with no dependencies. Pass parsed JSON and numeric settings. Invalid input throws an error.

```js
import { validateExtension, resolveCommands, permissionsFor } from './src/extensions/sdk.js'

const pkg = validateExtension(JSON.parse(source))
const permissions = permissionsFor(pkg)
const commands = resolveCommands(pkg, { pitch: -12 })
```

These calls return a validated package, a list of capabilities derived from its commands and an array of resolved edits. Omitted settings use their defaults. No call applies edits. `validateCatalog(value)` checks the structure of the [catalog](catalog.json), including unique IDs and lowercase SHA-256 digests. To verify a package, compare its exact bytes with the digest from a trusted catalog and check the package metadata against that entry. A digest alone does not establish authorship.

## Contribute a package

1. Copy an example into `extensions/packages/<id>.cure8ext`. Match the filename to the ID, use LF line endings, give credit and describe which selection the tool needs. Increase the version when updating a package.
2. From the repository root with Node.js 24, regenerate and verify the catalog, then run the tests.

   ```sh
   node extensions/catalog.mjs
   node extensions/catalog.mjs --check
   node scripts/review-extensions.mjs
   node --test tests/extensions-sdk.test.js
   ```

3. Test on a copy of a session. Review the edits at minimum, default and maximum settings. Check Undo and an incompatible selection where applicable. The automated tests also stage every catalog package on *Afterimage* and check that its original state is unchanged.
4. Submit the package and updated `extensions/catalog.json` together in a pull request. Include a short example of what to select and what to listen for. The generator sorts by filename, validates packages and hashes their exact bytes. It allows up to 256 packages and a 256 KiB catalog.
