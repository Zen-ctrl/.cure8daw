# Snap and crossfade in cure8daw

Choose **Grid** and **1/4** in the strip above the timeline. Drag the beginning of one clip over the end of another on the same track. With **Crossfade** on, the two curves show how the sound changes hands. Drag either clip again to make the transition longer or shorter. Pull them apart to remove an automatic blend.

![Audio and MIDI crossfades in the arrangement](clip-snap.png)

## Place a sound

| Choose | What happens |
| --- | --- |
| **Grid** | The clip or note starts on the nearest division, even when the original start was off the grid. Drag the right edge to snap its end. The default is 1/16. |
| **Smart** | Either end can catch the nearest division or a neighboring edge within seven screen pixels. Farther away, the pointer moves freely. Zoom in to make small adjustments easier. |
| **Free** | Move and trim without a timing magnet. Bar and beat lines stay visible. |

**Ctrl+G** switches snapping off and back on. Hold **Alt** for just one free move. If an edit looks wrong, press **Esc** before releasing the pointer, or **Ctrl+Z** after dropping.

The arrangement and piano roll share 11 intervals from one bar down to 1/64, including four triplet choices marked **T**. The spacing menu turns snapping back on. **Scale** controls pitch separately. Changing the grid leaves existing music in place. **Quantize all** is a separate edit to the notes in the selected clip.

When zoomed out, the studio skips some grid lines for clarity. The timing still uses your chosen interval. The pointer label shows the destination in bars and beats. An audio trim stops at the end of the source recording.

## Choose what an overlap does

| Overlap | When to use it |
| --- | --- |
| **Crossfade** | Try equal power for different sounds. Both sides are about 71% of their original amplitude at the midpoint. |
| **Linear fade** | Try this for closely matched takes. Each side is at 50% at the midpoint. |
| **Layer** | Keep both sounds playing together. Hold **Shift** while dragging for a one-time override, including in Avoid mode. |
| **Avoid** | If the move would land on another clip, the clip returns to its old position. You can still shorten an existing overlap. |

Automatic blends work on two overlapping ends on the same track. Fully stacked clips and sections with three sounds on top of one another stay layered. Right-click the visible clip to select a covered one. Copying to an occupied lane in another project can create a new lane to protect the destination music.

Changing the overlap menu sets the behavior for new transitions. An existing linked transition keeps its curve. To change it, select either clip and use **Fades**.

## Shape the two ends

![Waveform, linked crossfade and separate fade-out controls](clip-fades.png)

1. Hover over a clip and drag a square below its title. Move it toward the center for a longer fade. Double-click a square to reset that edge. For very narrow clips, zoom in or open **Fades**.
2. Press **Ctrl+Shift+F** or select **Fades**. Use the sliders, beat fields or preset lengths. The time alongside each field follows project tempo. At 120 BPM, two beats take one second.
3. **Listen** previews the transition on its track, then returns to the previous transport position. **Apply** records the edit as one undo step. **Cancel** discards the preview.

Manually adjusting one linked edge gives you two independent fades. The other side keeps its current length. Automatic placement respects those manual edges. To link the transition again, choose **Equal power** or **Linear** in the Crossfade row. **Clear fades** also clears the partner on any still-linked edge.

## Saving and exporting

A **.cure8** project keeps the editable fades and links. Playback, WAV export and MIDI track freeze use the clip gain before track effects. Delay and reverb can continue after the clip ends. Unfreeze to edit MIDI fades. Standard MIDI export carries notes without these audio gain envelopes. Use WAV when the transition must sound the same in another editor.

## Assistant controls

The **view** command takes **snapMode** (grid, smart or off), **grid** in quarter-note beats and **overlapMode** (power, linear, layer or avoid). **snap** controls scale locking. Use **setClip** for explicit clip edits. **fadeIn** and **fadeOut** are lengths in beats, with optional **curveIn** and **curveOut** set to power or linear. To link eligible overlaps, send **crossfade** set to power or linear in a separate edit. Use clear to remove fades. Moving a clip with an explicit command keeps the supplied position.
