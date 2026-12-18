# E-MU Proteus VX

Full and Lite have the same offline instrument workflow. Start with **Plug-ins → E-MU Proteus VX**, the menu on a MIDI track, or **Ctrl+K** and search for Proteus. A reviewed assistant request with `{"action":"plugin","op":"proteus"}` opens the panel. Plug-in trust and bank loading stay under your control.

![Searching the actual Composer bank in cure8daw](Proteus-VX.png)

## Browse before installation

Use **Open EXB or ZIP** and select a local copy of [ProteusVX.zip](https://archive.org/details/proteus-vx_202103). Search by name or preset number and bookmark useful sounds. The bookmark button next to search filters the list. **Archive** opens the source page in the system browser.

ZIP preview checks the 68,339,935-byte archive against SHA-256 `74756b2791d0acef0668c15926d883ee7cacb48e139124ce2f1c63573fe778ca`. It reads the EXB directory in memory. Other ZIP revisions should be opened via an installed, supported EXB bank. A matching archive hash identifies a particular copy and provides no assurance of publisher identity. Selecting an EXB or ZIP never runs its contents.

## Play a sound and render

1. Use a trusted local installation of the 32-bit VST2 instrument and the matching Composer bank with its **SamplePool** directory. Review Creative’s agreement in the original package before installing. The application supplies neither installer nor sounds.
2. Choose a MIDI track with notes. If needed, unfreeze it. Scan the default plug-in folders or use **Locate DLL** to choose `ProteusVX.dll`. One common location is `C:\Program Files (x86)\Steinberg\VstPlugins\E-MU`.
3. Choose a MIDI channel, normally **1**. Select **Choose in the VX editor** to set the sound by hand. Alternatively click a preset in the library to fill in the bank and program values. You can adjust the three numbers independently.
4. If using an installed EXB, click its copy icon. **Open editor** asks you to trust the selected native DLL. In the separate VX window choose **File → Open**, then paste the path or choose the installed Composer bank. A factory bank may be a file **inside a folder of the same name**, both ending in `.exb`. A ZIP preview cannot supply the installed samples.
5. Set the same VX channel to stereo outputs 1–2. For bank/program mode, enable **Receive Program Changes** in VX preferences. The host sends CC0, CC32 and Program Change before the first note. The editor mode sends no program override. See [Creative’s VX setup instructions](https://files.creative.com/manualdn/Manuals/TSD/11671/0x37995542/tracker_manual%20EN.pdf#page=32) and the manual in the archive.
6. **Audition** plays a short note on the default Windows output when available. **Render** makes a new stereo audio track beginning at the song origin, with 2.5 seconds for the release. The MIDI stays editable and is muted. **Ctrl+Z** removes the print and restores the original state. To use the sound in a project without the plug-in installed, save the project with the rendered track.

## Limits and checks

- The file browser understands E5B0 banks with a TOC2 directory. Composer v2.0.1 exposed 1,024 instruments. The pool check verifies companion filenames, not the audio in them.
- This is an offline render, one channel and one stereo pair per pass. Load the bank for each fresh helper instance. There is no continuous live insert, full module emulation or automatic plug-in recall.
- A failed load, silent render or cancellation leaves the source alone. Check the bank, samples, channel and output routing if you hear silence. The helper can time out after 20 minutes plus the render allowance.
- A separate process contains many crashes but runs with the same Windows permissions. The DLL in the referenced archive is unsigned. Original-file testing compared every ZIP and EXB preset, and identified the DLL statically as x86 VST2. Native audio, audition control, MIDI address, window and cancel tests used synthetic plug-ins. Actual sound from the vendor DLL on this system is unverified.
- The Creative installer, PDF, DLL, EXB, sample pool and preset list are excluded from distribution. Only local favorites by number are kept in the app profile.
