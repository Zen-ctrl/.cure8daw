# Music theory aids

Select a pitched MIDI clip and open **Clip → Theory aids**. You can also press **Ctrl+K** and search for **Music theory aids**. The guide starts closed. Opening it leaves the notes and snap settings alone.

## Hear the difference in Half Light

Open the included **Half Light** project with **Ctrl+O**. Click the first clip on **Melody**, open **Theory aids** and press **Space**. The two four-bar phrases have the same backing. Only two melody notes change.

- **A** uses a G♭ between G and F in bar 1. Later, E natural leads up to F in bar 4. Use **Next outside** to visit both.
- **B** replaces those notes with A♭ and E♭. Click the second clip to confirm that all 22 notes fit F natural minor.

To see what a different scale changes, choose **F harmonic minor**. E natural now belongs to the scale, and E♭ falls outside it. The MIDI stays the same. Return to **F minor** when you finish.

## Try it on a melody

1. Set the key and scale in **Theory**. In **Clip** or **Stacked**, open **Theory aids**. The numbered keys show positions in that scale. The home note is 1. Click any tone at the top of the guide to hear it.
2. Click a note. The guide shows its name, degree and interval from the previous attack. If multiple voices started together, it uses the nearest pitch at that attack. **Fits** lets you hear chords that contain the selected pitch.
3. For a note in the scale, choose a harmony and press the play button beside the menu. **Add** writes that second note at the same time and velocity. The menu skips pitches that already overlap the note.
4. Diagonal stripes mark pitches outside the scale. **Next outside** visits them in time order and wraps around. Listen to the nearby pitches, then choose **Use** to move the selected note or leave it as written. **Ctrl+Z** undoes a change.

![Piano roll showing the degree of A-flat, a harmony above it and two striped notes outside F minor](aid-notes.png)

In this example, A♭ is degree 3 of F minor. Adding C above it gives you a major third. Later, G♭ can work as a passing note from G to F. Keep it if you like the tension.

**Scale lock** in the piano roll and Theory share a setting. Pick the root and scale beside the lock. Turn it on to guide new notes, vertical moves, computer keyboard and MIDI input. Use **Fit clip** to correct existing notes without merging overlapping voices. [See how it works](transport.md#keep-a-melody-or-harmony-in-key). Moving a note horizontally or changing its length preserves pitch. Drum lanes retain their kit mappings.

## Try a new chord

Choose **Theory → Theory aids** or **Chord ideas** in the note guide. Try a progression preset, or start with an empty sequence. Three choices update after each chord. Press the chord name to hear it. Use **+** to append it, or drag the name onto the timeline. The suggestions keep voices close to the preceding chord where the scale permits.

![Three next-chord options beside the circle of fifths, with a local assistant answer](aid-chords.png)

**Sevenths** switches chord size. **Chord palette** brings back all scale chords and the existing MIDI analysis. Use **Preview** to hear the sequence and **Insert progression** to write it to the project before saving. The working sequence is temporary.

## Keep the guide quiet

Click **Tips on** in either view to switch tips off. You can also change this in **Studio settings**. This preference stays on this computer across projects. The guide uses inline text only. It never opens a pop-up or sends a question on its own. All controls remain available with tips off. Close the guide with **×** to hide the markings.

## Ask about the current selection

**Ask** prepares a question in the assistant. Edit it or send it when ready. Existing draft text is preserved.

- “How does my selected note fit the scale?” uses the DAW’s pitch and interval calculations with the built-in local options.
- “What chord should I try next?” lets the local model choose among three calculated options. The DAW supplies the chord spelling and explanation. With AI off, you get all three choices.
- Both editions support this guide offline. Full includes Qwen3 0.6B. Lite needs no model for the guide and can connect a model later.

Connected servers and harnesses receive a `theoryAids` field with the usual project context when invoked. It includes the scale, clip counts, selected pitch and interval, possible harmonies, progression and next chords. An external model can produce its own interpretation. The existing `theory` command accepts `op` values `aids`, `nextOutside` and `chordIdeas`. These operations only change the view or selection when called on their own.

## What the markings mean

The guide uses the project’s selected key and the focused clip. It skips zero-velocity notes and notes beyond the trimmed clip. Ghost notes in **Stacked** belong to other tracks. Convert audio to MIDI or unfreeze a track before inspecting it. On pentatonic and blues scales the numbers count positions within the chosen collection. A chord label is one possible reading of the notes sounding in that clip at the selected note’s start. Chord ideas follow the working progression. They cannot account for every voice in an arrangement.
