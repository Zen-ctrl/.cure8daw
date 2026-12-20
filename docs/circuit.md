# CURE8 Circuit · 0.19.0 Beta

Circuit gives you 20 illustrated control panels for installed Roland instruments. Pick a program, hear it with your MIDI and render a new audio track. Your plug-in supplies the sound. Circuit ships without Roland software, samples or presets. CURE8 Atelier remains a separate instrument collection.

## Open the rack on Windows or macOS

Choose **Plug-ins → CURE8 Circuit**, search for **Circuit** with Ctrl+K, or open the menu on a MIDI track with notes.

## From MIDI to audio

1. Choose **Scan defaults**, select up to 16 local folders with **Add folders**, or drop a plug-in onto the rack for review. Custom folders are remembered for the session. A filename match shows **Found**. It cannot verify the publisher, activation or compatibility.
2. Choose the correct VST version and check the path before selecting **Review & open**. Only load a trusted installation. Scanning reads files without executing them. Opening a plug-in runs native code in a helper process with your account permissions.
3. Choose a **MIDI source** and **Program**. Find a control by name, section or parameter ID. Drag a dial, hold Shift for finer steps, or use the slider and arrow keys. **Edited** filters the changes. Reset a control with its arrow or choose **Reset edits** for all controls. Changing the program clears overrides. A value marked **Program** stays under the instrument's control.
4. **Audition** plays up to four beats beginning at the first audible note, with a short release tail. Without a selected track it plays a test pattern. Press **Stop** to end playback. Auditions leave the project unchanged.
5. **Render to track** uses the original plug-in to create stereo audio. The original MIDI remains editable and is muted after a successful render. Undo to return to the previous arrangement. A silent result leaves the MIDI untouched.

## Beta limits

- Circuit is an offline instrument rack inside CURE8. Each render starts a new plug-in instance. Save the rendered audio with your project. Panel edits and native editor state do not persist between sessions.
- Windows supports VST2 and x64 VST3. Compatible VST2 instruments can open their own editor for a render. The macOS implementation uses the existing native VST3 host and still needs Mac testing. Native hosting is unavailable in Browser Studio and on Linux.
- The shared feature was tested with local CURE8 test instruments in Full and Lite. Individual Roland installations, activation and sound equivalence have yet to be verified. Use your own authorized installation and any required sound libraries.
- This beta includes an adjustment to waveform resizing on smaller displays. Existing Atelier sounds, plug-ins and downloads are unchanged.
