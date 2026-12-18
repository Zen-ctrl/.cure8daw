# Live visuals in cure8daw

Open a song, press **Space** to play, then **F10** to open **Visuals**. Press F10 again to return to the previous editor. **F11** still opens the falling piano view.

![A playing arrangement with silk ribbons, a live chord and the controls](visual-both.png)

### Fly through a world

Open the release file ending in **World-Flight.cure8**. Press **Shift+F10** and **Space** to start. To bring the same look into another project, follow the steps below.

Press **Ctrl+K**, search for **3D world flight**, then press **Space**. You can also pick it from the animation list in **Controls**. The camera travels along a winding river. Your music drives the aurora, sky glow and reflections. Drag to steer. For the example below, pick **Orchid**, **Manual** and seed **7824**.

![Mountain flight beneath a ringed planet](visual-world.png)

**New world** changes the terrain, colors and motion together. For the same colors with a different route, click the shuffle icon by Seed. Click the undo arrow to return. **Keep in project** stores a small set of settings. The DAW generates the terrain, planet, sky and reflections locally. No scenery files are embedded in the saved song.

**Cinema** or **Shift+F10** fills the window. Move your pointer to reveal the controls. Press **N** for a new seed, **V** to record or finish, **Space** to play or pause, and **Esc** to return to the workspace. The controls stay out of recordings.

### Watch and play

- **Scene** shows the animation. **Fifths** shows the live circle of fifths. **Both** puts them side by side, or stacks them in a narrow stage. You can also enter from **Theory → Live**. The original Theory wheel still sets the key and lets you drag chords.
- **Full mix** follows the song after the master limiter. **Selected track** follows the selected channel. Click another track while the song is playing to switch the input. Muted tracks and tracks excluded by solo stay quiet.
- Drag the animation to steer it. Double-click it to recenter. Tap a note on the wheel to pin it. Tap again to release. Neither action changes a note in your song. With the canvas focused, arrow keys move the scene. In Fifths, left and right move the pin around the wheel. In Both, hold **Shift** with the arrows to move the pin.
- Click **Hold** to pause the image while the music continues. Click **Resume** to catch up. Use **Controls** to hide the sliders and the expand button to fill the workspace. **Esc** brings the timeline back.

### Read the colors

The wheel follows sounding pitched MIDI notes. Brightness responds to velocity and level. When enough notes are present, the middle can show a chord label. Otherwise it shows the project key. The outer ring responds to the frequency spectrum. Drum tracks contribute energy without turning kick and snare note numbers into harmony.

In passages with recorded audio and no pitched MIDI, **Estimated pitches** identifies likely notes by spectral peaks. Try isolating a melodic track. Dense harmonies, noise and strong overtones can make estimates ambiguous. The wheel uses MIDI for chord labels. It leaves the key unchanged.

![A live circle with note auras](visual-fifths.png)

### Design a look

| Control | Try this |
| --- | --- |
| **3D world flight** | Start with Detail near 0.6. Use Speed for travel and Glow for the light over the valley. |
| **Silk ribbons** | Drag across the canvas to bend the paths. Increase Glow to soften the highlights. |
| **Orbit** | Adjust Detail for more or fewer particles. Use a slow speed for a drifting constellation. |
| **Spectrum** | Watch the mirrored frequency bars and waveform during playback. A subdued preview appears while stopped. |
| **Generate** | Create a new scene variation with a different palette. The undo arrow steps back through visual changes. The crossed arrows change the seed alone. |
| **Sensitivity** and **Smoothing** | Increase sensitivity for a quiet track. Turn smoothing up for gentle transitions or down to follow transients. |
| **Manual**, **Breathe**, **Orbit center**, **Beat pulse** | Keep the center under your control, or move it in time with the song. Set a cycle of 1, 2, 4, 8 or 16 bars. Beat pulse also emphasizes each beat. |
| **Animate movement** | Turn this off to reduce motion while keeping level and pitch feedback. It starts off when Windows requests reduced motion. |

Each project tab has its own preview. **Keep in project** attaches the current settings to the song. Save with **Ctrl+S** to store them in the native **.cure8** file. After reopening the project, press **F10**. A saved look includes the palette, seed, position, movement and pin. Temporary states such as Hold and the open controls panel stay out of the file.

### Capture a performance

**Audio** renders the full arrangement to a stereo WAV. The camera saves a **PNG** of the stage. During playback click **Video** to start recording, change a palette or steer the scene, then click **Stop** in the visuals toolbar to save a **WebM**. The file includes the stage and stereo master audio. It excludes controls and other windows. Choosing a single track for the picture still records the full mix. Solo the track first for an isolated recording.

Takes record in real time at up to 30 fps. **Controls → Compact video** defaults to a 2 Mbps video target and up to four minutes. Clear the checkbox for a 5.3 Mbps target and up to one minute. Both stop near 72 MiB. Leaving the view, stopping playback or rebuilding the audio graph also ends the take. Adjust the stage dimensions before recording. Frame rate depends on the device. Keep the app visible during a take.

### Ask your assistant

Try these in **Co-producer → Edit** with the bundled Qwen or a connected model.

- “Open the 3D world flight.”
- “Set the visualizer scene to world and palette to orchid.”
- “Set the visualizer scene to spectrum and palette to glacier.”
- “Show the live circle of fifths.”
- “Give the visualizer a purple orbit with a slow pulse.”

In Review mode, inspect the change before choosing **Apply**. Commands adjust local rendering parameters. Audio analysis and rendering run in the DAW. Connected agents can receive a text summary of the current look, chord and levels through the normal session context. The visuals command cannot start a recording, save a file, load a shader or run arbitrary code.

For exact control, paste this into Edit or send it from your harness.

```json
{
  "action": "visuals",
  "layout": "both",
  "scene": "world",
  "palette": "orchid",
  "source": "mix",
  "pattern": "spin",
  "bars": 4,
  "speed": 0.65,
  "intensity": 1.2,
  "glow": 0.8,
  "density": 0.7,
  "seed": 7824
}
```

Use **source** set to **track** to follow the selected track. **focus** uses pitch classes from C = 0 through B = 11. Set it to −1 to unpin. **x** and **y** use 0 to 1. **settings**, **expanded**, **hold**, **motion**, **reset** and **generate** accept true or false. See the in-app command catalog for all ranges.
