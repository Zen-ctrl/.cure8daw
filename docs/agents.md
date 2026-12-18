# Voice, Freefall and Laya

Both Windows editions have the microphone and shield beside **Edit** in Co-producer. The extra decision checks start off. Use the shield to enable them. No AI weights or Python environment are bundled with Lite.

## Dictate a request

1. Pick an input under **Settings** or keep the Windows default. Choose **Ask** for advice or **Edit** for a proposed change.
2. Click the microphone or press **Ctrl + Shift + Space**. Say “Please open the mixer.” Click again to stop. **Esc** cancels. Dictation ends after 30 seconds.
3. Read the draft, fix recognition errors and press **Enter** when ready. Nothing executes from the recording itself.

Dictation uses the Windows desktop speech recognizer. It prefers the Windows UI language and falls back to the first installed recognizer. A compatible language pack and Windows PowerShell with System.Speech are required. Check Windows microphone permissions if capture fails. The app passes [16 kHz mono speech in memory](https://learn.microsoft.com/en-us/dotnet/api/system.speech.recognition.speechrecognitionengine.setinputtowavestream) to the recognizer. It keeps voice recordings out of tracks, exports and project saves. Sending the draft shares the text with the selected provider under your usual connection settings.

## Choose a decision engine

Install Windows x64 CPython 3.12 in Python's default per-user or all-users location and reopen the DAW. The Windows recognizer works independently.

| Shield menu | What happens |
| --- | --- |
| Standard approval settings | Uses the existing review or direct-edit preference. No Python process runs for review. |
| Freefall | Starts a small offline Python worker using the bundled [Freefall LocalDecider](https://github.com/walidboulanouar/freefall/blob/2a563a4d4ed8cb9bc462d7e97de3753e4363d534/src/freefall/decide/local.py). It checks risky language and whether dictated speech sounds addressed to the assistant. |
| Freefall + Laya | Adds a typed routine-or-review question using the [English Laya checkpoint](https://huggingface.co/convaiinnovations/laya). Click **Install Laya** first. |

Laya setup downloads about 1 GB from PyPI and Hugging Face. Reserve 3 GB of disk space. Keep cure8daw open until setup finishes. Select **Freefall + Laya**, then click **Test decisions**. The test checks two example proposals without changing your project. Choose **Standard approval settings** to stop the worker. The local installation remains available for later use.

## What Laya decides

Qwen, a replacement model or a harness proposes an edit. The DAW validates the commands and prepares a separate project revision. The decision worker receives the instruction when available and short descriptions of the proposed edits. External MCP and HTTP requests may have only the command descriptions. Offline Freefall and Laya may send a request for human review. They have no desktop, keyboard, file-operation or tool-execution interface.

- If **Review every request** is on, the user still confirms every edit.
- If **Apply trusted edits directly** is on, an enabled decision engine can hold a proposal for approval. Protected commands retain their normal review requirements. A destructive edit, a long batch or a flagged dictated request also requires review.
- Laya scores routine versus ambiguous or destructive intent. The pinned classic SDK returns choice scores. cure8daw adds review if Laya's routine score is below 0.80, its choice calls for review, or an explicit abstention is returned. This threshold is a conservative product setting. It has no measured error guarantee for music production. The upstream [model card](https://huggingface.co/convaiinnovations/laya#honest-limits) documents poor generalization on some unfamiliar tasks.
- If an enabled worker is unavailable, busy, times out or returns malformed output, the proposal needs manual review. The app rechecks the target after the decision. No assistant can use this worker to override a rejected command.

On this Windows machine, the first CPU request took about nine seconds including model loading. Subsequent requests in the same process took about 0.33–0.36 seconds. The worker exits after three minutes of inactivity. A playback instruction reached the routine path. Deleting a track and “Maybe reduce that a bit” reached review. These probes establish the integration path. They do not measure accuracy across music genres or instructions.

## Implementation and provenance

- `src/agents/panel.js` manages microphone capture, optional setup, local checks and review messages. `src/agents/dictation.js` accepts bounded mono PCM and uses a fixed recognition script. Audio is piped over stdin.
- `src/agents/main.js` owns the subprocess and the mode setting. JSON lines run over private pipes. The review worker stays separate from the audio callback, the model server and the stem pipeline. It uses offline inference settings.
- `src/agents/sidecar/freefall` contains the decider contract, shared types and local heuristic from [Freefall 0.3.0](https://github.com/walidboulanouar/freefall/tree/2a563a4d4ed8cb9bc462d7e97de3753e4363d534) under its [MIT license](../src/agents/sidecar/freefall/LICENSE). A minimal package initializer replaces the remote provider registry. Freefall's screen streaming, desktop executor and hosted providers are excluded.
- `src/agents/sidecar/install.py` creates an isolated `Laya-0.3.20` environment in the DAW's user data folder. Setup checks the Windows wheel hashes and five checkpoint files against fixed SHA-256 digests, then verifies an offline prediction before marking setup complete. [Laya 0.3.20](https://pypi.org/project/laya/0.3.20/) and the English weights use Apache 2.0. The pinned Hugging Face revision is `ed6524f5ce8961e6b8dbd25004fa9b8ac8e80ec5`. The DAW does not train or upload decisions.

## Developer checks

Run `node --test tests/agents.test.js`. With Python 3.12 installed this includes a real Freefall subprocess. Set `CURE8_LAYA_DIR` to the installed Laya environment to include the real CPU check. Set `CURE8_SYNTHETIC_SPEECH` to a 16 kHz mono 16-bit PCM WAV saying “Please open the mixer” to test Windows recognition. These checks never open a microphone. Recognition was tested with synthesized speech. Live microphone quality and other language packs remain unverified.
