# Record one performance as audio and MIDI

Use **Mic · Audio + MIDI** in the project bar. In a narrow window the button reads **Mic**. Press **Ctrl+K** (**Cmd+K** on Mac) and search for **Record microphone** if the button is out of view.

![Mic recording options](take-setup.png)

## Before you play

1. Set the tempo, choose where to begin on the arrangement and plug in headphones. A backing track can leak back into the mic through speakers.
2. Choose your microphone or line input. To see input names, use **Audio settings → Detect devices**. The raw microphone signal stays out of the speakers.
3. Leave **Suggest from the sound** selected, or choose the instrument and staff you want. The suggestion uses pitch range, attack, decay and pitch movement. Voices and sustained instruments can sound similar. You can change the suggestion.
4. Pick a recording mode. Click **Start recording**, sing or play, then press **Space** or **Stop & save**.

| Recording mode | What happens |
| --- | --- |
| Audio + live MIDI | Keeps the stereo WAV and follows a single voice or instrument with CURE8, or captures notes from one selected MIDI input. The monitor below the timeline shows the latest pitch, level and recent notes. |
| Audio + MIDI after recording | Starts transcription after the mic stops. Pick Melody for single lines, Harmony for simple sustained chords, or Drums for kick, snare and hats. The piano and drum presets initially select this mode. |
| Audio only | Captures the WAV without running pitch detection. Select its clip later and choose **Review take → Create MIDI**. |
| Voice sketch | Separates a mixed vocal performance or records one part at a time. Choose **Review take → Voice sketch** to process an existing microphone take or voice import. |

![Live note and waveform monitor during a synthetic performance](take-live.png)

The original recording is stored first as 16-bit stereo PCM at the audio context's sample rate. A mono input is duplicated to both channels. The app requests that the browser disable automatic gain, echo cancellation and noise suppression. Your input device or operating system may still process the signal. The live estimate has some delay. Note times come from sample positions, so the visual refresh rate does not determine their placement. If the live worker falls behind, the app can analyze the saved recording after you stop. Short input gaps are filled with silence to keep later notes in time. A longer dropout ends the take and preserves audio already received.

## Build a song with your voice

1. Set the project tempo and move the playhead to the first beat. In **Mic → Voice sketch**, choose **Beatbox + one voice**. Try a soft boom, a sharp pf and a short ts between hummed notes. **Beat sensitivity** controls how many hits the detector accepts. **Snap beats** aligns just the drum notes to the project grid.
2. Choose **Start recording**, then Space to finish, or **Import voice**. Processing runs locally after the take. Both editions work without a model, network connection or separation service.
3. In **Review take**, preview a row or switch the take between **Original**, **Audio parts** and **MIDI parts**. New tracks start muted, so your mix sounds the same until you choose. Use the WAV and MID buttons to export individual parts. Choose **Edit** to adjust timing or **Open score** to work on the selected MIDI part.
4. For a second pass choose **Layer from start → Harmony**. Wear headphones and sing a different line over the first. Recording and import both start on the earlier take's starting beat. The new take has its own WAV and editable notes. Repeat with **Beats** or **Melody** to add layers.

### What gets separated

Mixed modes retain your original and create **Pitched voice** and **Mouth percussion** WAVs using complementary time-frequency masks. Only recorded sound goes into those audio tracks. No synthesizer, voice model or generative audio enters the split. They are separate from the optional six-stem service for finished music.

**Beatbox + one voice** follows one lead line. **Stacked vocals + beatbox** estimates the highest overlapping note as melody and sends lower simultaneous notes to harmony. Both create separate kick, snare and hi-hat MIDI tracks for detected sounds. A single melody does not imply a harmony. **Beatbox only**, **Melody only** and **Harmony line only** keep the source WAV and transcribe the chosen part directly.

### Limits and recovery

Use mono or stereo recordings of at least 150 ms. A take can be up to five minutes at 44.1 or 48 kHz, or two and a half minutes at 96 kHz. Longer takes stay on the timeline as audio. For large arrangements, save the original before adding more parts. A .cure8 project can hold up to 512 MiB.

Short vowels, pitched pops, simultaneous consonants and room noise can leak across parts. For difficult harmonies or overlapping beat sounds, use separate passes. Very close mouth rolls can merge. No live separation is needed while recording. Cancel during analysis to leave only the source, or undo the creation of all derived parts in one step. Running the split again adds new tracks. If versions are ambiguous or tracks are soloed, use the individual timeline mutes.

## Import an existing vocal

Open **Mic**, choose your tracking settings and click **Import voice**. Choose an audio file to place it at the playhead. Import uses the file without starting microphone capture. Choose **CURE8 · microphone** as the note source if a MIDI port is selected. Live mode settings, including the optional voice instrument, apply to the file after import. **Audio only** skips transcription.

The app keeps the original bytes for supported RIFF WAV files. It converts other supported formats to 16-bit stereo WAV for the project. The source file on disk stays untouched.

## Reduce noise on a copy

**Noise reduction** starts off. Turn it on before recording or importing to add a muted **Clean WAV** alongside the original. Processing runs locally and reduces low rumble and quiet background noise between phrases. It cannot isolate a voice from backing music. In **Review take**, compare the two WAVs and click **Use** on the version you prefer.

For an import or transcription after recording, **First MIDI** uses the clean copy when available. If live tracking already captured notes, **First MIDI** and **Voice instrument** keep that performance. **New analysis** shows the result of tracking the clean copy. External MIDI notes stay independent of audio cleanup.

## Follow a vocal line

Choose **Audio + live MIDI → Note source → CURE8 · microphone**. Select **Voice** under **Instrument & score** to start with a D2 through C6 range. Expand **Pitch tracking** to fine-tune the detector.

- **Response** defaults to Balanced. Choose Fast runs for short phrases with distinct notes. Choose Steady for held notes with wide vibrato. Steady waits longer to confirm pitch changes.
- **Note range** limits which notes the detector accepts. Voice helps reject low electrical hum. Use Full range for bass or notes outside the vocal range.
- **Noise gate** affects the notes only. Try Room or Loud for unwanted quiet notes, or Quiet if the beginnings of soft notes are missing.

These controls are also available for **Melody** after recording and under **Review take**. Use **Analyze again** to compare a new pass without changing the first MIDI or WAV.

## Play an instrument with your voice

In Full or Lite, choose **Audio + live MIDI → CURE8 · microphone** and turn on **Play an instrument with your voice**. Start with headphones. Try **Pad → Triads in key**, click **Try live** and sing one note. In F minor, singing F4 plays F4, A♭4 and C5.

![A sung F4 playing an F minor chord in the microphone dialog](take-voice.png)

**Try live** lets you listen for up to 90 seconds without saving audio or starting playback. **Stop preview**, a setting change or closing the dialog releases the input. Start preview again to hear new settings. The live sounds are lightweight previews of the selected instruments.

- **As sung** follows the detected semitones. **Snap to key**, **Triads in key**, **Triad + bass** and **Sevenths in key** use the project key and scale shown above the controls. Set the key in the transport before opening Mic.
- **Octave** shifts the instrument up or down by up to two octaves. **Fix register at C4** puts notes in the octave beginning at middle C before shifting. In **Triad + bass** a low note follows the singer's scale note and stays below the upper chord.
- Under **Expression & MIDI output**, **Centered** holds a steady pitch, **Gentle bend** softens small pitch variations and **Follow pitch** keeps more vibrato. Pitch movement within a note is limited to one semitone in either direction.
- **MIDI out** starts off. Select a device and a dedicated channel to play an external instrument. Match the receiver's bend range. **Level → CC11** sends expression from the mic level. **Mute local sound** lets you hear only the external instrument. These controls apply to the current setup. Opening a saved project never starts sending notes.

Click **Start recording** to keep the original WAV, **First MIDI** melody and **Voice instrument** part together. The two MIDI tracks start muted. Preview them separately in **Review take**, or mute the WAV and unmute the instrument in the arrangement. The instrument clip uses the finalized melody, so a brief pitch that settles into a different note may be corrected. Timing, velocity and notes are editable. Live bends and expression are not recorded as automation.

## Check a melody with AI

Choose the project key and scale first. With CURE8 live tracking or post-recording melody analysis selected, enable **AI correction after recording** for one take or import. The checkbox starts off. You can also choose **AI correction** in **Review take** when a **First MIDI** melody is available. The displayed assistant model reviews the original melody, even if you are listening to a generated chord part. The review starts after local pitch detection and leaves live monitoring alone.

CURE8 looks for brief out-of-key notes between nearby notes in the key. For each candidate it sends the selected model a short sequence of MIDI pitch numbers, allowed replacements, note length, key and scale. The request excludes audio, filenames, project names and other tracks. If there are no candidates, CURE8 skips the request. **Cancel** or close the review to stop a pending correction.

Accepted suggestions appear on a new muted **AI correction** track. Compare it with **First MIDI** before unmuting it. Intentional chromatic notes can sound better in the original. The corrected copy keeps timing and velocity. Use **Edit** to change pitches, **MID** to export the copy, or close the review and undo to remove the last change. If the model suggests no changes or the request fails, the saved versions remain available.

## Record a virtual MIDI port alongside the mic

1. Open your voice controller and enable its MIDI output. Use a shared microphone driver if both applications need the same device. The controller and its drivers are separate installations.
2. In **Mic**, select the audio input, choose **Audio + live MIDI**, then select the controller under **Note source**. If the port is missing, check **Audio settings → Detect devices** and reopen Mic. A MIDI input on its own can also record to an armed instrument track without a mic.
3. Choose a score and record. The WAV and the muted MIDI clip start at the same project beat. Incoming notes can overlap. Velocity, repeated attacks, releases and sustain affect the resulting notes. Channel numbers, pitch bends and controller automation are not stored in the clip. An external tracker can add its own detection delay.
4. If the port disconnects, held notes end and audio capture continues. If no notes arrived, use **Create MIDI** to analyze the WAV with CURE8. The note source selection applies to one take.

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

- Pitch tracking, noise reduction and **Clean MIDI** run locally without a model. Only optional **AI correction** sends note excerpts to the displayed model. The assistant can open setup and review using the reviewed recording commands. It can also edit the resulting MIDI with the usual track controls.
- CURE8’s built-in live detector follows a single clear line. Vibrato, fast slides, chords, overlapping instruments, noise or room reflections can cause missed or extra notes. Use separate close-mic takes or try **Stems & MIDI** for a full mix. Automatic instrument hints are estimates. External MIDI capture supports up to 100,000 note attacks per take.
- Harmony and drum analysis support up to ten minutes per pass. The mic has an approximately 250 MB PCM limit. The native project size limit is 512 MB including all saved recordings. A cleaned WAV takes additional space.
- For a cut or reversed recording, use **Audio to MIDI** on the edited clip. Review cleanup and reanalysis use a whole recording.

### Try it without a microphone

Open the release file ending in **Mic-Take.cure8**, select the original audio clip and choose **Review take**. This is a synthetic pitched test signal sent through the app's mic worklet. The project contains the original audio, its first note transcription, a cleaned waveform and cleaned MIDI. The separate WAV and MID files are the original exports. The test does not evaluate a physical input device or instrument recognition in a room.

## Compare a melody with its recording

Hum a few bars with **Audio + live MIDI**, then press Space. Open the MIDI clip and change two notes in the roll or [write on the staff](score-editing.md). In **Review take**, choose the MIDI version and click **Play together**. The preview starts both clips together for up to 30 seconds. It leaves track mute settings and the recorded WAV untouched. Use **Stop both** to finish early. The MIDI plays an instrument. This workflow does not clone a singing voice.
