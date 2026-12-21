# Offline plug-ins on Windows

On Windows the Electron broker scans PE export tables without loading the modules. It searches common system VST folders, the per-user VST3 folder and user-selected folders or files. A VST3 bundle is resolved through Contents/x86_64-win. Selecting a plug-in to inspect or freeze starts a dedicated helper.

Windows users can choose **Scan drives** in Plug-ins or Circuit and confirm the search. This checks standard VST locations on ready local fixed and removable drives and any previously saved folders. The search skips network shares, does not save new locations and never walks an entire volume. The Windows scanner has a 25,000-entry limit and descends at most 12 levels. For a custom installation or a very large collection, choose **Folder** or **Select file** directly.

After reviewing a plug-in, choose **MIDI source** for an instrument or **Effect source** for an effect. The selector highlights the matching track in the arrangement. **Render range** defaults to the whole track and can switch to one playable clip. Whole-track prints mute the source. A clip print keeps the source mute setting, writes the new audio at the original clip position and leaves other clips in place. Circuit auditions use the selected range. The dedicated Proteus VX editor retains its own MIDI-track and channel controls.

| Module | Helper | Audio and note input |
|---|---|---|
| macOS arm64 or x64 VST3 | cure8host | Matching architecture, first audio component, main and event buses, optional Cocoa editor |
| Windows 64-bit VST3 | cure8host.exe | First audio component, first main bus and event bus |
| Windows 64-bit VST2 | cure8host.exe | First stereo pair or mono, MIDI channel 1 by default, 1–16 via the broker |
| Windows 32-bit VST2 | cure8host32.exe | First stereo pair or mono, MIDI channel 1 by default, 1–16 via the broker |

Open only plug-ins you trust. The helper runs under the current Windows account. A separate process contains many plug-in crashes and allows the broker to stop an unresponsive render. It gives no protection against a malicious plug-in.

## Proteus VX

On Mac, scan the system or user Library/Audio/Plug-Ins/VST3 directory, or choose a trusted VST3 bundle. Discovery reads metadata and binary headers. Inspecting or rendering runs third-party code with your account permissions in a separate process. An Apple silicon app accepts arm64 or universal plug-ins. An Intel app accepts x86_64 or universal plug-ins. No AU, VST2 or cross-architecture bridge is included on Mac.

Select a MIDI track for an instrument or an audio track for an effect. For a plug-in with a compatible editor, choose a sound in the editor and render in the same session. Keep the original track to revise the performance. The render produces audio, without a live insert or persistent plug-in state. Test your library with a short clip first. Commercial products may require separate licensing and have not been individually verified.

The [Proteus panel](../../docs/proteus.md) can read a local EXB directory or the verified preset index from the linked ZIP without running its DLL. Only a user-confirmed VST2 helper can open the instrument editor. The native editor and the render share one instance. This does not retain the plug-in state between separate renders.

## Build

Use Zig 0.13.0 and PowerShell on Windows. The script includes the source and licenses for both helpers in the packaged resources. It uses the vendored LMMS VeSTige header and Steinberg pluginterfaces headers.

    .\src\plugins\native\build.ps1 -Zig C:\tools\zig\zig.exe

To compile six local synthetic plug-ins and run integration tests, choose an empty scratch folder outside the source tree. This test only loads the generated fixtures.

    .\src\plugins\test\build.ps1 -Zig C:\tools\zig\zig.exe -OutDir C:\scratch\cure8-fixtures

For independent checks, the [DISTRHO DPF examples](https://github.com/DISTRHO/DPF/tree/4238e1c7f0351bbe488d79f0899c540543ac7583/examples) Latency and Metronome were compiled for 32-bit and 64-bit VST2 and 64-bit VST3. The impulse stayed at sample 1024 for the 0, 0.5 and 1 second latency settings at 48 kHz. The metronome generated matching sample peaks across all three builds at two different gain settings. These examples are external tests and are excluded from distribution.

## Broker API

- scanPlugins(extraDirs) takes an optional array of paths and returns a new registry of IDs, names, paths, formats and architectures. Keep it scoped to local files selected by the user. Reset any UI trust grants on every scan.
- inspectPlugin(id) returns an instrument flag, names, normalized parameter values, units and program names. A plug-in can expose its own internal preset browser without publishing any programs to its host.
- renderPlugin(id, options) returns a stereo 16-bit PCM WAV Buffer. Accepts mono/stereo PCM16 or float32 WAV input in wav. Provide duration in seconds for instrument-only renders. The WAV sample rate takes priority over sampleRate. Set bpm as a number. Every note in notes has pitch from 0 to 127, normalized velocity, and start and duration in quarter-note beats. Set preset to a zero-based program number and parameters to an object mapping numeric IDs to normalized values from 0 to 1. Set only the parameters the user has edited when using a preset.

## Limits

Processing uses 32-bit float audio, 512-sample blocks, a fixed 4/4 transport, a constant tempo, and one module per freeze. The output duration includes any requested tail. The broker accepts 8–192 kHz and at most 67,108,864 frames per render. The host compensates up to 30 seconds of delay reported after the first block. It does not follow subsequent latency changes.

The generic control panel supports up to 8,192 parameters and 1,024 program names. The VST2 broker accepts optional channel (1 through 16), address ({msb,lsb,program} with integer values 0 through 127) and editor (true to open before rendering). The desktop exposes the editor for Proteus VX. Audition uses the Windows default output. Bank messages precede the first note. Without an address the host leaves the chosen sound alone. Editor sessions have an additional 20 minutes before the normal render timeout. Canceled or silent editor renders are rejected. There is no live insert processing, shell plug-in selection, sidechain routing, 32-bit VST3 support or multi-output mixing. Some plug-ins require a GUI, license manager, particular bus arrangement, or another runtime. Test a short freeze first.
