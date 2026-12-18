# Record one performance as audio and MIDI

Use **Mic · Audio + MIDI** in the project bar. In a narrow window the button reads **Mic**. Press **Ctrl+K** and search for **Record microphone** if the button is out of view.

![Mic recording options](take-setup.png)

## Before you play

1. Set the tempo, choose where to begin on the arrangement and plug in headphones. A backing track can leak back into the mic through speakers.
2. Choose your microphone or line input. To see input names, use **Audio settings → Detect devices**. Input monitoring is off.
3. Leave **Suggest from the sound** selected, or choose the instrument and staff you want. The suggestion uses pitch range, attack, decay and pitch movement. Voices and sustained instruments can sound similar. You can change the suggestion.
4. Pick a recording mode. Click **Start recording**, sing or play, then press **Space** or **Stop & save**.

| Recording mode | What happens |
| --- | --- |
| Audio + live MIDI | Records stereo WAV and follows one note at a time. The current note, cents from pitch, level and recent notes appear below the timeline. A change to the next sustained pitch can start a note without silence between them. |
| Audio + MIDI after recording | Starts transcription after the mic stops. Pick Melody for single lines, Harmony for simple sustained chords, or Drums for kick, snare and hats. The piano and drum presets initially select this mode. |
| Audio only | Captures the WAV without running pitch detection. Select its clip later and choose **Review take → Create MIDI**. |

![Live note and waveform monitor during a synthetic performance](take-live.png)

The original recording is stored first as 16-bit stereo PCM at the audio context's sample rate. A mono input is duplicated to both channels. The app requests that the browser disable automatic gain, echo cancellation and noise suppression. Your input device or operating system may still process the signal. The live estimate has some delay. Note times come from sample positions, so the visual refresh rate does not determine their placement. If the live worker falls behind, the app can analyze the saved recording after you stop.

## Compare versions

The **original WAV** and **first MIDI** are separate clips starting at the same beat. The audio plays by default. The new note track starts muted to prevent doubling. The take review opens after either MIDI mode. From the timeline, select any linked version and press **Review take** to reopen it.

![Original recording, initial MIDI and cleaned copies](take-review.png)

- Click the round play button on a row to listen to that version alone. MIDI previews use a built-in patch for up to 30 seconds. Unmute a MIDI track in the arrangement to hear it in the mix.
- **Clean audio** adds a separate WAV. It reduces very low rumble, lowers room noise in quiet gaps and adjusts level within limits. It cannot remove bleed behind a singer or recover a clipped input. Use **Use** on either WAV row to switch between dedicated audio tracks. If a track contains several clips, switch with the mixer instead.
- **Clean MIDI** adds an editable copy of the selected notes. It filters very short glitches and repairs small gaps. Tick **Snap to grid** to nudge notes near the current grid. Leave it off to retain the timing feel.
- Choose **First MIDI** to get back to the initial detection. **Analyze again** creates a new transcription using the method you choose. When there is a clean WAV you can choose it as the analysis source. The original WAV and first MIDI stay on the timeline.
- **WAV** saves the entire source recording without mix effects, including portions outside later timeline trims. **MID** exports that version's notes starting at the beginning of the take. Save the entire arrangement with **Ctrl+S** to keep all versions together in a native project.

## Open a score

Choose the MIDI row, choose **Instrument & score**, then click **Open score** or **Open tabs**. Guitar and bass include tablature. Saxophone parts use written transpositions. Voice defaults to concert treble. **Edit** opens the piano roll to correct any note. Changing notation does not retune a recording. Use **Analyze again** to switch between melody, harmony and drum detection.

![Standard guitar staff and tablature from the test phrase](take-tabs.png)

### Limits and privacy

- Pitch tracking and cleanup run locally. These paths use signal processing and do not require an AI model or send microphone audio to the assistant. The assistant can open setup and review using the reviewed recording commands. It can also edit the resulting MIDI with the usual track controls.
- Live mode follows a single clear line. Vibrato, fast slides, chords, overlapping instruments, noise or room reflections can cause missed or extra notes. Use separate close-mic takes or try **Stems & MIDI** for a full mix. Automatic instrument hints are estimates.
- Harmony and drum analysis support up to ten minutes per pass. The mic has an approximately 250 MB PCM limit. The native project size limit is 512 MB including all saved recordings. A cleaned WAV takes additional space.
- For a cut or reversed recording, use **Audio to MIDI** on the edited clip. Review cleanup and reanalysis use a whole recording.

### Try it without a microphone

Open the release file ending in **Mic-Take.cure8**, select the original audio clip and choose **Review take**. This is a synthetic pitched test signal sent through the app's mic worklet. The project contains the original audio, its first note transcription, a cleaned waveform and cleaned MIDI. The separate WAV and MID files are the original exports. The test does not evaluate a physical input device or instrument recognition in a room.
