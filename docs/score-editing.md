# Write MIDI on the staff

Select a MIDI clip, open **Score**, choose **Clip** and turn on **Write**. Turn **Roll** off if you want the full editor height for notation. Turn **Write** off to audition and navigate without adding notes.

1. Choose a note length and place the pointer over a line or space. The green head previews the pitch, and the lower edge of the score shows the sounding note and time.
2. Click to insert a note. Click another line or space at the same beat to build a chord. Click an existing head to select and audition it.
3. Drag a head vertically to change pitch or horizontally to move its start. Moving a tied note moves the underlying MIDI note. Press Escape to cancel a drag.
4. Shift-drag to set the end, or choose a length and Shift-click an existing head to apply it. Note entry stops at the clip edge.
5. Right-click a head to erase it. You can also select it and press Delete or Backspace. Each change goes into the project's normal undo history.

The writing grid sets the placement interval. Selecting a shorter note length can refine the grid. Choose fewer bars per page or zoom in for dense parts. **Track** combines clips for reading only. Finish recording or unfreeze a track before editing.

## Pitch and parts

**In key** follows the written key signature. **Flat**, **Natural** and **Sharp** override it. The piano roll's scale lock also applies when writing pitched notes. Turn it off to enter chromatic material.

- Piano divides the two staves at middle C. The pitch decides which staff displays the new head.
- Guitar and bass use the pitched staff for writing. The tablature updates from the MIDI, tuning and capo.
- Saxophones show written pitch. For example, entering A4 on alto sax in a concert C major project produces concert C4.
- The kit uses common General MIDI drum positions. F4 places a kick, C5 a snare and G5 a closed hat. Use the roll for alternate drum sounds at the same printed position.

## Group rests

**Group rests** is initially on. It can close a gap of at most a sixteenth before the next attack when the result is an eighth, dotted eighth or quarter. Very short gates receive a staccato dot. Rests within a beat can use a dotted value. Switch it off to inspect the rests on the current display grid.

Changing the part, grid or grouping leaves the MIDI intact. The score still uses a common-time grid of eighths, sixteenths or thirty-seconds. Playback retains the original timing until you edit a note.
