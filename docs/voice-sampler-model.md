# Playing a sample with your voice

1. Open **Sampler** and load the sound you want to hear. Trim a section up to 15 seconds, then choose **Play it with your voice**.
2. For a single pitched sound, set **Root** to the note in the sample, choose one slice and try **Loop**. For a break or longer sound, try four slices. Click a pad to hear the cut. Drag a divider to change it.
3. Choose **Open guide** to use a file, **Project guide** for a timeline recording, or **Record** to sing, hum or beatbox up to 30 seconds. Headphones help prevent feedback with **Live** on. Live plays short sample hits as you perform. Finishing the take runs a separate analysis that can change the first estimate.
4. Start with **As sung**. Try **Melody** if consonants trigger extra hits, or **Beatbox** if a kick sounds like a low note. Use **Voice + hits** for both. Lyrics count as part of the performance. Try a single clear line first. Overlapping voices, background noise and soft attacks can cause missed or extra notes.
5. Click any trigger to change its slice, pitch, timing, level or direction. If two sounds came through as one, click **Split** and edit the second half. **Add bass + drums** follows detected kicks and sung pitches. Without mouth percussion it builds a beat from the first attack. **Repeat** extends all parts while they fit the 30-second pattern.
6. Use **Preview** to check the result. **Keep voice** saves the guide on a muted track. Choose **Add audio + MIDI** to place the played sample and editable trigger notes together. Backing parts go to their own tracks. **Align with guide** uses the project clip position or the point when recording started during forward playback. Turn it off to place the part at the playhead instead.

Each new sung pitch takes the next slice, cycling from the beginning when needed. Repeated notes return to their original cut. Kick, snare and hi-hat use pads 1, 2 and 3 in that order, wrapping when there are fewer pads. Hits play at the original sample pitch. Timing and pitch controls affect the pattern, leaving the recorded voice intact.

## Revising the pattern

**Follow** and **Timing** rebuild the pattern from the current guide. Use **Undo** to return to your edits. If you switch to Beatbox with a melody-only recording or Melody with only drum hits, the current pattern stays in place and the next recording uses your new choice. Save any work you want to keep with **Add audio + MIDI** before loading a different guide or closing the panel.

**Find root** estimates the dominant note of a steady sound. **Match sound** compares the attack and tone of each voice event with the available slices. Use it with at least two slices before changing timing or repeating the phrase. Check the results by ear. Short, noisy attacks can be hard to distinguish.

Leave **Keep sound** on to save the trimmed sample. To revise a print, edit the muted **Voice cuts** clip in the piano roll. Select **Sampler · Sound** and open **Sampler → Use selected audio → Play it with your voice → Load edited MIDI**. You can also load a different sound. Check playback and envelope settings when reprinting. This adds a new version alongside the first. Mute the older print to compare.

## Optional model suggestions

The live response, finished transcription, cutting and basic accompaniment work locally without a model. Browser Studio uses those tools. On desktop Full or Lite, connect a model in **AI connections** before opening the sampler. Use **Suggest edit** after you have a pattern. On Windows, **Dictate** can put a spoken direction into the text field. **Finish & dictate** ends the musical performance first. Check the text before sending.

Turn on **Suggest after take** to request a preview after recording or opening each guide. Enter the direction before starting. With an empty field the sampler asks for a gentle timing correction. Dictating turns off automatic requests so you can check the text. The model never applies a suggestion by itself.

Try one change at a time with the bundled model.

| Request | What to listen for |
| --- | --- |
| “Reverse the last cut.” | The ending plays backward. |
| “Retune my melody.” | The model chooses nearby pitches for up to eight out-of-key sung notes in its excerpt. Set your project key first. |
| “Tighten all the notes.” | Attacks move halfway toward sixteenth notes. |
| “Add syncopated bass and drums.” | Lower notes and a beat follow the phrase. |
| “Repeat this phrase.” | The phrase plays a second time. |

A model can misread a direction. Use **Preview** and **Hear original** to compare patterns, then **Use suggestion** or **Discard**. **Hear guide** plays your actual recording. You can still undo a suggestion in the sampler before adding tracks.

**Suggest edit** sends the selected model a direction of up to 500 characters, musical settings and a short MIDI excerpt. The excerpt covers up to 24 sample triggers and eight notes each for bass and drums, split between the start and end of long lanes. The request omits audio, filenames and project names. A connected service can forward whatever it receives. Use a service you trust.

## Model connection formats

A local chat completions server receives the direction, excerpt and edit instructions in its messages. Return the edit proposal as the text of `choices[0].message.content`. A custom harness receives a version 1 `ask` with `prompt`, `context.voiceSampler` and an empty `tools` object. Send its response as JSON with an `answer` string.

```js
const edits = [{ op: 'set', lane: 'events', index: 0, reverse: true }]
const response = { answer: JSON.stringify({ edits }) }
```

In the model excerpt, each lane has `total` and `rows`. Rows contain the original zero-based note index, MIDI pitch, start in beats, duration in beats and velocity. Trigger rows append slice, reverse and unpitched. Excerpt times and velocities are rounded to three decimals. Omit values you want to preserve at full precision.

## External agents over MCP or HTTP

1. Start the [desktop bridge](bridge.md#let-your-agent-call-cure8daw) and connect a trusted client.
2. In the sampler, prepare a pattern and enable **Share pattern with MCP / HTTP**. This shares the draft's full note arrays, musical options and cut times in seconds alongside the usual project state. Raw recordings stay in the app.
3. Call `cure8_state` or authenticated `GET /v1/state`. Wait for `voiceSampler` to appear. Use the current `revision` and `voiceSampler.token` for one `voiceSampler` command in `cure8_execute` or authenticated `POST /v1/execute`. The draft token is separate from the bridge credential.
4. A `review` response means a preview awaits the musician. Only the musician can accept or print it. Read state again after a change. Disable sharing to stop sending the current pattern.

```js
const proposal = {
  revision: state.revision,
  commands: [{
    action: 'voiceSampler',
    token: state.voiceSampler.token,
    edits: [
      { op: 'set', lane: 'events', index: 0, reverse: true },
      { op: 'backing', style: 'syncopated' }
    ]
  }]
}
```

### Edit reference

Send 1–64 edits in a single proposal. They run in order on a copy. Invalid edits reject the whole proposal. Note indices and slice indices **start at zero** in the protocol. The sampler displays pad numbers starting at one. A removal shifts later indices immediately. Added notes append to their lane. The finished proposal is sorted by start time.

| Operation | Fields |
| --- | --- |
| `set` | `lane`, `index` and the fields to change |
| `add` | `lane`, `pitch`, `start`, `duration`, `velocity` and any optional trigger fields |
| `remove` | `lane` and `index` |
| `backing` | `style` of `pulse`, `syncopated`, `sparse` or `none` replaces both backing lanes |
| `repeat` | Optional integer `transpose` from −24 to 24 semitones. Drum and fixed-pitch hits keep their pitch. |
| `play` | `target` of `all`, `first`, `last` or `alternating` and a `change` below |

Lanes are `events`, `bass` and `drums`. Use integer MIDI pitches 0–127, nonnegative starts and positive durations in beats, and velocities from 0 to 1. Only `events` can have a slice index, `reverse` and `unpitched`. These default to `slice: 0`, `reverse: false` and `unpitched: false`. Keep at least one trigger. Each lane allows 1,024 notes and 16 simultaneous notes. All notes must end by 30 seconds. One-shot tails can extend beyond the pattern.

Allowed `play` changes are `keep`, `reverse`, `next cut`, `raise octave`, `lower octave`, `louder`, `softer`, `staccato`, `tighten`, `swing`, `roll` and `vary`. They affect sample triggers. Alternating starts on the second trigger. A roll splits a trigger into two hits. Vary shifts pitches toward nearby scale notes or cycles beatbox hits to another cut.
