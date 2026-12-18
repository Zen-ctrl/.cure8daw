# cure8daw 0.6.0

## Try the new tools

| Goal | How to do it |
| --- | --- |
| Find something | Press **Ctrl+K** or click **Find anything**. Try a track name, “C5”, “guitar”, “kick”, “reverb” or “harmonic minor”. Choose a category, use ↑ or ↓ and press Enter. Esc closes the search. |
| Write a chord | Open **Theory**. Click a key to change key. Drag a key to place its major or minor triad without changing the session key. Drag a chord from the palette, the sequence or **From MIDI** to reuse it. |
| Place a progression | Click chords or pick a preset. Choose the length per chord and whether to include sevenths. Drag **Drag all** in the center of the wheel to a lane, split pane, or project tab. Busy sections, drums and audio lanes get a new piano track. Undo with Ctrl+Z. |
| Record a vocal | Press **Mic**, choose an input and use **Start recording**. The button displays level and elapsed time. Press Space or Stop. Use headphones to avoid recording the backing track. For an existing audio lane, arm it with **R**, then press **R** to start. |
| Turn sound into notes | Select a recording and choose **Audio to MIDI**. Use **Melody** for one lead, **Harmony** for simple chords, or **Drums** for kick, snare and hi-hat. Check the grid option for snapped timing. The aligned MIDI draft starts muted. Mute the original and unmute the new lane to audition. |
| Reduce instrument load | Select a MIDI instrument and choose **Freeze**. This renders its dry sound. The mixer, filter and sends remain live. Choose **Unfreeze** before editing notes or envelopes. Project saves retain the MIDI. Changing tempo and copying across projects restore the source automatically. |
| Add a loop during playback | Open **Web** and allow agent access for this project. In **Edit**, ask “Find a free loop on Freesound matching the project BPM and key”. Then try “Pick an 8-bar arpeggio from these Freesound results and open it”, “Download link 1” and “Import download 1”. Check each proposed action before clicking **Apply**. |

Search runs locally across open tabs, instruments, clips, pitched notes, drum names, downloads, chat, settings, commands and scanned plug-ins. It jumps to the first sounding instance of a matching pitch per clip. Searching and selecting within the current session preserve playback. Switching to a different project pauses the old one. Complete an active recording or close an open dialog before searching.

The mic recorder writes stereo 16-bit PCM WAV at the current audio sample rate. It duplicates a mono source to both channels and does not monitor through the speakers. One take is limited to roughly 250 MB. Device latency depends on the selected interface. Use shorter clips of up to ten minutes for local conversion. Silence can return no notes, overlapping instruments can introduce extra notes and simultaneous drum hits can merge. Use the separate **Stems & MIDI** tools for model-based separation and transcription. Freeze accepts MIDI-only built-in instrument lanes up to 30 minutes and 256 MiB per render.

## Live sample checks

| Session | Public CC0 preview | Placement | Musical check |
| --- | --- | --- | --- |
| Glasshouse | [Arp Synth in Fm 120bpm by ShortBusMusic](https://freesound.org/people/ShortBusMusic/sounds/444926/) | Bar 12, 8 bars | 16 seconds at 120 BPM. F minor was the strongest detected key. The original pitch was retained. |
| Afterimage | [Circuit 17 – Synth 5 by Doctor Dreamchip](https://freesound.org/people/Doctor_Dreamchip/sounds/541096/) | Bar 10, 8 bars | 17.778 seconds at 108 BPM. Despite its metadata, the synth measured closest to A minor. The test selected **Fit −4 st**. The imported copy had 96% of measured pitch energy in F minor, with relative A♭ major the strongest profile. |

Both test fixtures were F minor. The tempo check compares file length against whole bars at the session BPM. It cannot prove the downbeat, groove or tempo of a freely timed performance. The key estimate is a pitch-class heuristic. Review by ear. The downloads were public MP3 previews. The original uploads were not requested.

Installed Google Chrome ran the Qwen-generated search in a clean headless profile. Google presented a traffic check, so the test used Freesound directly. Chrome found four eligible cards at 120 BPM and eleven at 108 BPM. A separate Chrome for Testing 159.0.8154.112 profile loaded the unmodified extension and sent the search URL through its authenticated handoff function. This exercised pairing and the DAW confirmation, excluding a physical toolbar click. No regular browser profile was paired.

The live test used the bundled Qwen3 0.6B Q8 model and four prompted steps. It chose a result from the shared list using its title and bar length. The harness approved each request. The DAW verified the source page and public CC0 file, downloaded it through the integrated browser and scheduled it on the next available bar. Both runs kept the same playback timer, clock anchor and existing audio graph. The new channels produced audio and the clips played to completion. Neither recorded master stream had a silence of 40 ms or more below −65 dB. The first workflow check also revealed a model intent error and a playback restart on download insertion, both fixed.

## Local verification

- 207 JavaScript checks and 8 Windows plug-in checks passed.
- Both installer payloads were extracted, their packaged files compared against the builds and their desktop self-tests run in fresh profiles. The tests verified the bundled model in Full, optional local setup in Lite and 52 editor actions.
- A generated 440 Hz media stream exercised the recording path without capturing the room. The resulting WAV produced A4 in melody mode. Freezing that MIDI part, decoding its stored float WAV and comparing a one-second stereo render produced zero relative RMS difference in this fixture. Unfreezing restored the original notes. Physical microphone sound quality and latency were not measured.
- The live browser tests ran against the development editor. The packaged tests use an isolated local browser fixture. Public results and the availability of samples can change.

To repeat the live checks from a prepared source checkout, run `npm run smoke -- --live-sample` and add `--second-song` for Glasshouse. The optional `--test-handoff` expects Chrome for Testing via `CURE8_CHROME_TEST` and Playwright via `CURE8_PLAYWRIGHT` or the normal Node module search path. Tests use temporary profiles and write the project, JSON trace and master recording under `build-cache/live-sample`. The checks depend on live search results, network conditions and the local inference engine.
