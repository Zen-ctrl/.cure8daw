# Writing in CURE8 0.19

Search for **Writing tools** in Find. Full, Lite and Browser Studio all include local suggestions, genre starters, lessons, languages and history settings. No sign-in or model download is needed for these tools.

## Try a phrase

1. Open **Genre starters** to try one of 12 arrangements in a new tab, or select a MIDI clip and open **Clip**.
2. Write a few notes. Faded notes show a possible continuation. Select **Accept** to add the phrase as one edit, or dismiss it. Only accepted notes belong to the clip. Undo removes the whole accepted phrase.
3. In **Music suggestions**, turn automatic suggestions off for manual use or change the kind of phrase. Kit parts use drum pitches.
4. To teach the local predictor, open projects in tabs. In **Learn my style**, select the tabs and choose **Learn from selected tabs**. CURE8 remembers a statistical summary of MIDI timing, pitches and drum activity on this device. Learning replaces the previous summary. **Forget style** clears it. Audio-only tracks need transcription first.

**Ask model** is optional. Desktop sends the connected model a bounded musical context including recent MIDI notes, timing and saved style statistics. Full can use its bundled model. Lite needs a connection or your own model for this button. Browser Studio prepares a request to copy to a model of your choice. Paste the response back as JSON. Nothing is sent automatically by the browser.

For an example with a suggested range starting at beat 4, a connected assistant can return

```json
{"action":"suggestNotes","notes":[{"pitch":64,"start":4,"duration":0.5,"velocity":0.7}]}
```

Read the current `completion` context first. Times are beats within the clip. A suggestion is a single preview action, with up to 24 notes. It cannot include other commands. Users decide whether to apply it. The [command catalog](commands.json) also lists controls for arrangement, track settings, scoring, transport, lessons and export.

## Practice a technique

**Guided lessons** creates a separate practice tab with a copy of the current arrangement and an example track. Choose melody, harmony, drums, mix or score. On desktop a connected model can help choose a lesson. Use **Next step** to move between views and follow the pointer. It stays inside the editor. Use **Back to project** to compare work. Finish to save the copy, continue editing or close it. Linked audio can still depend on the original media.

## Undo, redo and defaults

Each open project starts with a limit of 240 edits and an estimated 128 MB shared between undo and redo. Set 10 to 2,000 steps and 16 to 2,048 MB under **History settings**. Memory is used as edits happen. Audio data is separate. The nearest edit stays available even if it exceeds the estimate. A lower limit may discard distant steps immediately. Editing after undo clears redo. Closing the project ends its history.

**Reset studio settings** asks before clearing the learned style, restoring defaults for suggestions, devices, rendering, interface language, appearance and history, and resetting assistant connections. Use it to get back to manual approval. It preserves saved music and installed models. It cannot recover discarded history.

Language options include English, Spanish, French, German, Brazilian Portuguese, Simplified Chinese, Japanese, Korean and Italian. Some older dialogs and system messages still use English.

## Devices and WAV

Check audio input level without recording, choose a MIDI input and channel and review available outputs. Device availability depends on OS and browser permissions. **Render options** offers mono and stereo, 44.1 to 96 kHz, 16-bit or 24-bit PCM, 32-bit float, peak normalization and an adjustable tail for effects. Dither adds a very quiet noise when reducing to integer precision. Use it once for the final integer export. Float files skip it. Keep the original level when handing tracks to another mixer.
