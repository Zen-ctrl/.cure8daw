# Find a beat and work in scale

Grab the marker on the ruler, or drag the line itself. The arrangement, piano roll and stereo waveform follow the same song position. The tooltip shows the bar, beat and elapsed song time. The waveform ruler shows time inside the clip.

![The same playhead at bar 3 in the arrangement and piano roll](cue-timeline.png)

## Move and zoom

- Drag in either direction. Playback goes quiet while you position the line. Release to continue in the same direction. If you started paused, the song stays paused.
- Use **Grid**, **Smart** or **Free** above the arrangement. Hold **Alt** while dragging to bypass snapping. With Alt already down, use the ruler handle or waveform. Alt-clicking the narrow line over notes or clips selects the material underneath.
- Drag past the left or right edge to scroll. Press **Esc** mid-drag to put the line back where it started.
- Hold **Ctrl** and turn the wheel over the arrangement, piano roll or waveform. The beat under the pointer anchors the zoom until you reach a boundary. The panels have separate zoom levels. Use **Fit** in the audio editor to see the whole clip.

## Hear a clip in reverse

Right-click a clip or its waveform and choose **Reverse**, or select it and press **Ctrl+R**. The header shows **REV** and the editor shows **Reversed**. Press the shortcut again to restore forward playback. This works on the current trimmed region and follows splits, copies, saves and exports. The source recording stays intact. Unfreeze a frozen track before editing its source.

![Reversed stereo plucks with a playhead in the waveform](cue-wave.png)

## Listen to a mix backwards

Press **Shift+Space** or click the left-facing triangle beside Play. At the start of the song the preview begins at the last audible clip boundary. Elsewhere it begins at the playhead. The first play prepares a stereo render with effects. Click again to cancel preparation or pause the preview. Space resumes. Click Play to switch to forward playback. Stop returns to the beginning.

This preview supports up to 10 minutes at 44.1 kHz. It uses one stereo mix, so per-track meters and metronome clicks are unavailable during reverse playback. Music edits invalidate the preview. **Export → Stereo mix** renders the normal arrangement, including any individually reversed clips.

## Keep a melody or harmony in key

Select a pitched MIDI clip. Choose the root and scale beside **Scale lock** above the piano roll. These are the project's key settings. Turn the lock on to guide the pencil, vertical moves, computer keyboard and MIDI input. Timing snap is independent. Horizontal moves preserve the original pitch. Drum and audio lanes bypass the lock.

For existing notes, open **Theory aids** and use **Next outside** to inspect striped notes. **Fit clip** moves out-of-scale notes to nearby available scale tones in one undoable edit. It prefers the higher note in a tie. It leaves a note alone if both neighboring pitches overlap other voices. Click **Tips** to hide suggestions without losing the guide.
