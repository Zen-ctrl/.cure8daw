# Instruments in CURE8 0.19.1 Beta

Open **Extensions** and choose **Atelier** or **Circuit**. Search by sound, family or instrument in Find with Ctrl+K or Cmd+K. Full, Lite and Browser Studio share the same original instruments and sampler.

## Play a sound without a plug-in

- **Atelier** has 20 original sounds. Select a patch, adjust Tone and Width, and audition your MIDI or the example. The compact [synth engine](../atelier/web/synth.cpp) loads on demand and renders in a dedicated worker. The standalone Atelier collection remains available separately.
- **Circuit** has 20 instrument panels. Select **Play a recording**, choose your own single note or drum hit (up to 15 seconds and 10 MB), and set the recorded pitch. If you recorded middle C, leave it on C4. Notes above or below it play faster or slower. A one-shot stops at the end of the recording. The panels use the same sampler. Each sound comes from your recording.
- Choose **Render to track** to create stereo audio at 44.1 kHz. Use 24-bit PCM for editing or 16-bit PCM for a third less audio data. The limit is 8,192 notes and three minutes including a 2.5 second tail. The example creates a new MIDI track and an audio track at the playhead. Your own part stays aligned to the first audible note. The source MIDI stays muted and editable. Undo restores the previous arrangement.

## Use a compatible plug-in on Windows or Mac

Windows supports VST2 and x64 VST3. On macOS choose a VST3 matching your processor or a universal bundle. Linux and Browser Studio can play the rendered audio and use the sampler. They cannot load native plug-ins. Third-party programs, licenses and sound libraries are supplied separately.

1. Choose **Scan defaults** or select up to 16 local folders. On Windows, **Add folders or drive** checks known instrument folders when you select a drive. It does not search the whole disk. **Forget folders** clears saved paths without deleting your files. A filename match cannot verify the publisher, activation or compatibility.
2. Choose the correct VST version and check the path before selecting **Review & open**. Only load a trusted installation. Scanning reads files without executing them. Opening a plug-in runs native code in a helper process with your account permissions.
3. Choose a **MIDI source** and **Program**. Find a control by name, section or parameter ID. Drag a dial, hold Shift for finer steps, or use the slider and arrow keys. **Edited** filters the changes. Reset a control with its arrow or choose **Reset edits** for all controls. Changing the program clears overrides. A value marked **Program** stays under the instrument's control.
4. **Audition** plays up to four beats beginning at the first audible note, with a short release tail. Without a selected track it plays a test pattern. Press **Stop** to end playback. Auditions leave the project unchanged.
5. **Render to track** uses the original plug-in to create stereo audio. The original MIDI remains editable and is muted after a successful render. Undo to return to the previous arrangement. A silent result leaves the MIDI untouched.

## Troubleshooting

If a plug-in is silent, confirm the sound library and preset are loaded and the part uses the expected MIDI notes. Verify the correct version and architecture if the helper cannot open it. Circuit creates a new plug-in instance for each offline render. Save the rendered audio with the project. Panel edits and native editor state do not persist between sessions.

## Included music tools

The eight reviewed tools are available offline in **Extensions**. The first upgrade from an older library can restore previously removed tools because earlier versions did not record removals. Existing custom and disabled tools are preserved. Later removals stick. Select **Restore included tools** to bring missing ones back, subject to the 128-tool library limit.
