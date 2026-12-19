# CURE8 headless CLI

Full and Lite run the same 40 music actions. Your agent starts one process per project and communicates over standard input and output. The CLI opens no editor or network listener, starts no model, and requires no login, audio device, or API key. It uses the desktop project reader, music commands, instruments and effects with an offline audio engine.

## Start here

Use the launcher in your installed app. Keep it beside the supporting application files. The examples use `cure8` for that launcher.

| Platform | Launcher |
| --- | --- |
| Windows x64 | `cure8.exe` next to `cure8daw.exe`. In PowerShell, use `.\cure8.exe` from that directory or `& "C:\path\to\cure8.exe"` anywhere. The installer does not edit PATH. |
| macOS | `/Applications/cure8daw.app/Contents/Resources/cure8` |
| Linux x64 | Extract the AppImage with `./your-file.AppImage --appimage-extract`. Use `./squashfs-root/resources/cure8`. |
| Source | With Node 24 in the repository, run `npm ci --omit=dev --ignore-scripts` for a CLI-only install. Use `node src/cli/index.js` in place of `cure8`. Use the normal development install if you also build the desktop app. |

Run in a writable project folder. Use fresh output names for each example.

```sh
cure8 version
cure8 tools --pretty
cure8 state --demo --track 1 --clip 1 --limit 8
cure8 demo -o start.cure8
cure8 render start.cure8 --seconds 8 -o preview.wav
cure8 midi start.cure8 -o notes.mid
```

## Connect your own agent

Choose MCP over stdio in your client. Replace the paths below with absolute paths on your machine. Create the output folder first. This example starts on the included demo. Replace `--demo` with an input path to load a real song. Omit it to compose from scratch.

```json
{
  "mcpServers": {
    "cure8": {
      "command": "C:/Apps/cure8daw/cure8.exe",
      "args": [
        "mcp", "--demo",
        "-o", "D:/Music/draft.cure8",
        "--wav", "D:/Music/preview.wav",
        "--midi", "D:/Music/notes.mid"
      ]
    }
  }
}
```

Try asking your agent to *read the key and tempo, preview a four-bar seventh-chord progression, add it on its own track, save a copy, and export the first eight seconds.*

| MCP tool | JSON-lines method | Arguments |
| --- | --- | --- |
| `cure8_tools` | `tools` | `{}` returns actions, field descriptions, limits, approved assets, edition and permissions. |
| `cure8_state` | `state` | Optional `track`, `clip`, `offset` and `limit`. Returns revision, song, selection, tracks, clips, notes and harmonic analysis. |
| `cure8_execute` | `execute` | `commands` array, optional `revision` and boolean `dryRun`. Returns action labels, selection and current revision. |
| `cure8_save` | `save` | Optional `revision`. Writes the approved `.cure8` file. |
| `cure8_export` | `export` | `format` of `wav` or `midi`. Optional `revision` and `track`. WAV accepts `seconds`. |

Start with tools and state. Preview using `dryRun: true`. Commit with the same revision. Re-read state on stale revision or an interrupted request. Save explicitly before closing stdin. A cancelled request may already have executed. Each process holds its own undo stack, selection and revision number. Reopening a saved file starts at revision zero.

The [external SDK client](../examples/mcp-agent.mjs) shows a complete request cycle. Install `@modelcontextprotocol/sdk@1` in a separate client directory and copy the example there. Run `node mcp-agent.mjs ./fresh-output /absolute/path/to/cure8`. The SDK is optional and stays outside the app.

### Local Qwen example

From a source checkout, point the [local model client](../examples/qwen-agent.mjs) at the CLI launcher and a trusted folder containing llama-server, its libraries and the default Qwen GGUF. Full includes this folder under `resources/runtime`. With Lite, supply the runtime separately. An optional fourth argument points to a different GGUF.

```sh
node examples/qwen-agent.mjs /path/to/cure8 /path/to/runtime ./fresh-song
```

The example asks Qwen for the melody only. Its script adds the backing parts and checks the proposed edit, then saves the project and exports MIDI and a WAV mix. The client starts a temporary, authenticated local model process and shuts it down after the test. The CLI stays independent of the model.

## Direct JSON over pipes

Run `cure8 stdio --name "Glass" -o glass.cure8 --wav glass.wav --midi glass.mid` and send one UTF-8 JSON object per line. This example makes music without an input file.

```jsonl
{"id":1,"method":"state"}
{"id":2,"method":"execute","params":{"revision":0,"dryRun":true,"commands":[{"action":"setProject","bpm":112,"root":"D","scale":"Minor"},{"action":"progression","degrees":[1,6,3,7],"seventh":true},{"action":"drums","bars":4}]}}
{"id":3,"method":"execute","params":{"revision":0,"commands":[{"action":"setProject","bpm":112,"root":"D","scale":"Minor"},{"action":"progression","degrees":[1,6,3,7],"seventh":true},{"action":"drums","bars":4}]}}
{"id":4,"method":"save","params":{"revision":1}}
{"id":5,"method":"export","params":{"format":"wav","seconds":8,"revision":1}}
{"id":6,"method":"export","params":{"format":"midi","revision":1}}
```

Each reply has the request ID and either `{"ok":true,"result":...}` or `{"ok":false,"error":{"code":"...","message":"..."}}`. Wait for each reply before making decisions. The process serializes edits and exports. EOF drains queued requests. Malformed requests receive an error without ending the session.

- Track, clip, note, degree and asset IDs start at 1. Song beats and page offsets start at 0. Note starts are relative to the clip. One bar is four beats.
- Submit 1–64 actions together. A failed batch leaves the project unchanged. Each committed batch advances the revision once. A musical edit creates one undo step. Run `{"action":"history","op":"undo"}` or `{"action":"history","op":"redo"}` alone. History retains 40 steps.
- To move the playhead, send `{"action":"transport","op":"seek","beat":8}` at the end of a batch. The next pattern starts on that bar.
- Request up to 512 items per state page. The transport accepts 256 KiB per request and 4 MiB per reply.

## Bring in media

Supply a file as input or pass `-i FILE`. The existing importers support .cure8, MIDI, audio, Ableton, FL Studio, Logic, LMMS and supported ZIP projects. Check import warnings and offline clips. Third-party projects can lose device settings, automation and unsupported material. Keep the originals.

```sh
cure8 import arrangement.als -o arrangement.cure8
cure8 render arrangement.cure8 --track 1 -o stem.wav
cure8 transcribe voice.wav --bpm 120 --mode melody --grid 0.25 -o take.cure8
cure8 transcribe voice.wav --bpm 120 -o voice.mid
cure8 freeze start.cure8 --track 1 -o frozen.cure8
cure8 unfreeze frozen.cure8 --track 1 -o editable.cure8
```

Add `--asset vocal.wav --asset idea.mid` to an agent session to authorize two extra inputs. `tools` lists the available IDs. The following media actions each run as their own one-command request in `execute`. They support dry runs and undo.

- `{"action":"importAsset","asset":1,"start":8}` places the first approved input on new tracks at beat 8. MIDI keeps beat positions at the current project tempo. Audio keeps its original playback speed.
- `{"action":"transcribe","track":1,"clip":1,"mode":"melody","grid":0.25}` adds a muted instrument lane aligned to the selected clip, respecting trim and reverse. The original audio stays intact. Choose melody, harmony or drums. Grid 0 disables quantization. The built-in detector is approximate and accepts 25 ms to 10 minutes.
- `{"action":"freezeMidi","track":2,"op":"freeze"}` renders an instrument to embedded audio. Use `"op":"unfreeze"` to restore it. MIDI export retains the underlying notes.

## One-shot automation

Write `edits.json` as an array of actions, a single action or a request with `commands`. Omit `-c` to pipe JSON through stdin. Successful commands print JSON on stdout. Failures print JSON on stderr and exit nonzero. Help is plain text.

```json
[{"action":"setProject","name":"Night shift","bpm":104},{"action":"setTrack","track":1,"volume":-8,"pan":-0.15}]
```

```sh
cure8 apply start.cure8 -c edits.json --dry-run
cure8 apply start.cure8 -c edits.json -o edited.cure8 --wav mix.wav --midi mix.mid
```

## Boundaries

- Launch flags set the permitted filenames. Leave off `-o`, `--wav` or `--midi` to withhold each write permission. Agent tools cannot browse disk, change destinations, execute shell commands or load arbitrary plug-ins. Treat imported names and notes as untrusted project data. Restrict shell access separately in the agent host.
- Existing destinations require `--force`. This grants replacement permission for the specified files. Prefer separate drafts. Sessions can save again to their own file. A detected change by another writer stops the save. Avoid concurrent writers. The CLI prepares requested formats before publishing them, but a disk error during a multi-file save can leave a partial set.
- `--read-only` blocks in-memory edits and project saves. Omit export flags for inspection alone. A project import can read referenced samples using the desktop importer's path checks. Use a trusted project folder.
- Each song fits in a 512 MiB project with up to 1,024 tracks and 1.5 million notes and clips. Up to 32 assets may be approved, each at most 128 MiB, up to 384 MiB total subject to the session budget. Rendered WAV is 44.1 kHz stereo 16-bit PCM, up to 30 minutes. A single-track export keeps song timing, overrides that track's mute and isolates it. `--seconds` caps the render duration.
- Headless work covers editing and offline rendering. Use the desktop for live playback, microphone or MIDI hardware, VST hosting and visual tools. The CLI uses the built-in instruments and effects. Use `freeze` for an editable instrument proxy or import bounced audio from other software.
