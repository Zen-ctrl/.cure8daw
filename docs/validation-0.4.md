# Windows validation for cure8daw 0.4.0

This preview was tested on Windows x64. The installer payloads were extracted into temporary folders, compared against their build outputs and launched with fresh test profiles. This avoids changing an existing installation. The Windows installer wizard, shell associations and in-place updates still need manual verification.

## Editor and integration checks

| Scope | Observed result |
| --- | --- |
| Desktop and file-format test suite | 144 passed, including an actual Laya decision, offline Freefall and a synthetic Windows dictation utterance |
| Plug-in helpers | Eight fixture checks passed |
| Service and MIDI merge | 29 passed with real FFmpeg and MIDI I/O. Neural model doubles covered routing, failures, cancellation and cleanup. |
| Worker interfaces | Eight passed with Torch installed. Gated model calls used test doubles. |
| Windows status regression | With the new status-file lock, six repeats of four polling, access and recovery checks passed. One test overlaps 600 reads with 100 writes. |
| Full and Lite payloads | Both passed in temporary profiles. Full loaded bundled Qwen3. Lite contained no GGUF or inference runtime, then loaded and removed the optional engine in the test profile. |
| Editor with real service | Read nine WAV and five MIDI entries. Imported and undid a bass WAV and merged MIDI. Tested both directions of cross-project drag, independent undo, paste, selection and closing. |
| Bridge and local review | 49 actions in the shared catalog. Checked local approval of destructive edits, workspace commands and stale revisions. English Laya held a deletion for approval. |
| Large arrangement | On a 48-track fixture with 3,841 clips and 104,160 notes, selecting a clip took 4.9 ms, the arrangement redraw 7.3 ms and a full redraw 29.7 ms in one benchmark run. |

No test used personal recordings. No test covered live microphone quality or physical MIDI input. An Ableton Live 12 Suite demo parsed into 15 tracks and 64 clips. Exact replay, all file versions, commercial plug-in collections and live VST insertion remain outside the demonstrated capabilities.

## Model runs

The DAW client submitted local synthetic inputs over authenticated loopback HTTP. All three runs below used the six-way BS-RoFormer-SW split, 50% Demucs drum and bass blending, the two vocal masks and Basic Pitch. The NVIDIA paths used CUDA 12.8 with an RTX 3060 for the mask stack. Basic Pitch always used CPU ONNX. Each run saved nine WAVs, four MIDI parts, merged MIDI and a manifest. The dry lead MIDI part was empty and explicitly flagged. Each WAV was from Track A. No guide audio was published.

| Test signal | Separation | Transcription | Service total | Null residual |
| --- | ---: | ---: | ---: | ---: |
| 2 s vibrato, Windows CPU | 50.53 s | 9.99 s | 60.62 s | −13.85 dBFS |
| 2 s vibrato, Windows NVIDIA | 29.59 s | 21.79 s | 51.80 s | −13.85 dBFS |
| 8.94 s original four-bar mix, Windows NVIDIA | 48.51 s | 12.42 s | 61.12 s | −42.15 dBFS |

Times include startup and weight loading. Storage caches, other work on the PC and model initialization varied. They are single runs on very short signals. Do not extrapolate to full songs. The [example manifest](example-manifest.json) records the four-bar mix. Its measured level was −15.7 LUFS. The direct Basic Pitch test on the isolated test tone recovered note 57 with 163 pitch bends. The four-bar merged file contains 59 note starts and 634 pitch-wheel messages. The nonzero residual means summing the six output masks does not exactly reconstruct the input. Blending was optional because it can increase this error.

The four-bar example contains synthetic piano, bass, plucked notes and drums at 108 BPM. A stem filename describes the model's estimate. Expect bleed and silent parts. No drum MIDI is produced in the Basic Pitch fallback. Note counts verify the presence of MIDI events. They do not measure transcription accuracy. The editor currently imports note timing and velocity. Keep exported MIDI files to preserve pitch bends.

## Reproduction

- Run the [desktop checks](../README.md) and the [agent checks](agents.md).
- From the repository root, use the service environment and `python -m pytest pipeline/tests -q` with [test dependencies](../pipeline/requirements-test.txt). Run `python -m unittest pipeline.workers.test_workers` from the mask environment.
- To submit a synthetic test to all standard workers, follow the [service configuration](../pipeline/README.md). Also set `CURE8_SERVICE_PYTHON` to the service interpreter, `CURE8_TEST_AUDIO` to the source and `CURE8_LIVE_OUTPUT` to a private scratch folder. Run `node tests/pipeline-live.mjs`. It starts a temporary authenticated service, checks download hashes, rejects an invalid token and confirms scratch removal. The private results folder is retained.
- On Windows with Electron installed, run `python tests/pipeline-desktop.py <completed-job-folder>` under the service interpreter. Use only the dedicated synthetic test root. The script checks editor import and undo, then stops the temporary service.

The real SAM Audio, Judge and MuScriptor models require separate approvals. Their adapters and cleanup paths were checked with simulated model outputs. The Docker profiles were reviewed and parsed, with no Docker engine available for an image build or launch. See [licensing and deployment](../pipeline/WORKERS.md) before use.
