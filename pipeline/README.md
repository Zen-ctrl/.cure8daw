# Stems & MIDI

Both cure8daw editions connect to this optional, local FastAPI service. It separates a recording into downloadable mask-based WAVs and can transcribe selected sounds to MIDI. This setup is independent of Qwen, Laya and the assistant connection. No separation models run inside the audio playback process.

## Start on Windows

Use 64-bit Python 3.12. For NVIDIA CUDA 12.8 add `--cuda` to both commands. From the folder containing `pipeline`, run the following once in PowerShell. In an installed edition this is the application's `resources` folder. The setup creates private virtual environments and downloads dependencies. Model weights are fetched separately on first use. Allow several GB of disk space.

```powershell
py -3.12 pipeline/windows.py setup
py -3.12 pipeline/windows.py serve
```

Keep that console open. In **Stems & MIDI**, enter the local port (default 38927), paste its temporary session token and click **Connect**. Choose a recording. Start with the six stems on a short excerpt. For later sessions, only run `serve`. Stop with Ctrl+C. See [Windows CPU and NVIDIA setup](WINDOWS.md) for checks, storage paths and custom folders.

- **Blend drums and bass** adds the `htdemucs_ft` estimates at a default 50% weight.
- **Lead, backing and dry lead vocals** adds three vocal layers. Reconstructing the six-stem mix uses the original vocal stem once. Mute that stem when auditioning its alternate layers.
- **Reconstruct MIDI** uses Basic Pitch on bass and available dry lead. With MuScriptor disabled, it also estimates piano and guitar. This mode omits drum MIDI. Pitch bends remain in the exported MIDI files. The DAW's MIDI importer currently reads note timing and velocity.
- **MuScriptor** processes piano, guitar, drums and polyphonic guides. **SAM Audio** optionally isolates overlapping instruments for transcription. For example, use `synth lead, brass, acoustic guitar` with both research workers. With no prompts, explicitly enabled SAM runs a synth lead probe only when the measured `other` stem exceeds the energy threshold.
- Click **+ Add track** to import a result or **Save all & manifest** for the WAVs, MIDI files and checksums. A later transcription error leaves the previously locked audio available.

## Model and license boundaries

The Windows launcher excludes the research modules. The optional Docker `research` profile enables their environments. Each research job requires explicit noncommercial opt-in and separate worker flags. A Hugging Face access token with approved model access belongs in the service environment as `HF_TOKEN`. Keep the DAW session token separate.

[MuScriptor](https://github.com/muscriptor/muscriptor) has separate code and model terms, including CC BY-NC 4.0 weights. [SAM Audio](https://github.com/facebookresearch/sam-audio) has gated model access and the SAM License. The optional dependency stack includes additional research restrictions. This integration conservatively limits both to noncommercial jobs. The operator remains responsible for permission to use the recording and each model checkpoint. Disabling these modules does not automatically clear the other model licenses. See [worker sources, setup and licensing](WORKERS.md).

## Service architecture

```text
pipeline/
  server.py          authenticated local API, single-device queue and restart cleanup
  schema.py          PipelineConfig, Job, typed WAV and MIDI manifest entries
  orchestrator.py    stage sequencing, isolation, locks and cleanup
  execution.py       subprocess supervision, environment filtering, cancellation
  audio.py           FFmpeg, WAV validation, blend and null measurement
  merge.py           MIDI message filtering and timeline conversion
  workers/           separator, Demucs, SAM, MuScriptor, Basic Pitch and dependency pins
  windows.py         optional native CPU and NVIDIA setup
  Dockerfile         isolated Python environments for CPU, CUDA and research
  compose.yaml       one local service per selected profile
  tests/             service, firewall and alignment tests

<CURE8_PIPELINE_ROOT>/<32 hex digits>/
  status.json                       durable state and manifest
  stems/                            6 or 9 locked mask-derived WAVs
  midi/                             sanitized parts and merged.mid, if enabled
  source.bin                        private upload removed on exit
  tmp/                              removed on exit
    normalized.wav                  44.1 kHz float32 stereo
    primary/ ensemble/ vocals/      mask worker scratch
    mask_bank/                      validated PCM before atomic publication
    midi_guides/guide_01/sam/       one ephemeral guide.wav at a time
    direct/ transcriptions/         private worker inputs and raw MIDI
    aligned/                        prepared MIDI before atomic publication
```

A single Uvicorn process accepts up to four active and queued requests. One job at a time holds the device. State is persisted by atomic replacement. A per-directory process lock prevents two services from operating on the same job root. The service keeps completed jobs until the owner removes them. Stop the server before deleting old job folders. Do not point the job root at untrusted or shared storage.

1. FFmpeg decodes one local audio stream to 44,100 Hz stereo PCM float. This normalizes the format while preserving source gain. Duration uses decoded frame count. Integrated loudness comes from the EBU R128 filter.
2. The separator loads BS-RoFormer-SW. Optional Demucs and vocal masking run before the lock. The service checks the exact output names, frame count, rate, channel count, data type and finite samples. It writes new WAVs from PCM only, computes SHA-256, and publishes the complete mask bank by directory rename. No generated correction signal is added.
3. The null measurement sums the six final primary stems, subtracts that sum from the decoded input and reports residual mean square, RMS and dBFS across both channels. Zero RMS is represented by `dbfs: null`. A nonzero residual is expected with many real models. It measures reconstruction error, not perceived separation quality.
4. MIDI workers receive private copies of locked stems. SAM operates only inside `tmp/midi_guides`. Its text prompts are lowercased, its input spans are in seconds, automatic span prediction stays on, and multiple candidates enable Judge ranking. Each guide is deleted as soon as its individual MIDI has been returned. The same cleanup runs on cancellation or failure. A restart sweeps interrupted scratch and marks those jobs failed. A hard crash can leave disk scratch until restart. For sensitive research use the memory-backed Docker research profile and save exports before stopping it.
5. Only permitted MIDI messages are rebuilt onto a common tempo at 960 PPQ. The merger preserves wall-clock timing, leading silence, expression, bends and percussion routing. It bounds messages to the source duration, closes hanging notes and pedals, strips SysEx, lyrics and arbitrary metadata, and uses extra MIDI ports if needed. Choose the project tempo before submitting. This service does not infer a tempo map.
6. There is no static file server. A download must match an allowed manifest name, a regular nonlinked file and its original digest. The independently typed audio list cannot contain a guide or arbitrary filename. The MIDI list tags direct parts as `track_a` and ephemeral-guide parts as `sam_guide`. `merged.mid` is tagged `merged`. The service never adds generated audio to the public bank.

The filesystem boundary assumes trusted worker code, local machine and model artifacts. A Python environment isolates package dependencies and process lifetime. It does not sandbox malicious native code running under the same account. Keep workers and model caches private.

## Docker and manual startup

With Compose installed, select exactly one profile. From the folder containing `pipeline`, generate a random session token and use it in the DAW. Avoid sharing the console or saving its token in a project.

```powershell
$env:CURE8_PIPELINE_TOKEN = (py -3.12 -c "import secrets; print(secrets.token_hex(32))")
Write-Host $env:CURE8_PIPELINE_TOKEN
docker compose -f pipeline/compose.yaml --profile cpu up --build
```

Choose `gpu` for the CUDA 12.8 build with PyTorch, GPU ONNX Runtime for the separator and a separate CPU ONNX Runtime for Basic Pitch. For `research`, also set `HF_TOKEN` in the environment before starting. Only localhost is published. Research jobs and scratch use temporary storage. The model cache persists separately. The GPU profiles require an NVIDIA GPU, compatible driver and container runtime. See [WORKERS.md](WORKERS.md) for the exact model environments.

For a custom installation, install `pipeline/requirements.txt` in a dedicated Python 3.11 or 3.12 venv. Set the session token, optional `CURE8_PIPELINE_ROOT` and `CURE8_PIPELINE_PORT` and run `python -m pipeline.server` from the folder containing `pipeline`. Provide FFmpeg on PATH or specify `CURE8_FFMPEG`. Point each enabled variable at an absolute Python executable in a prepared environment.

| Variable | Purpose |
| --- | --- |
| `CURE8_SEPARATOR_PYTHON` | Mandatory primary split and optional vocal masks |
| `CURE8_DEMUCS_PYTHON` | Optional bass and drum blend |
| `CURE8_BASIC_PITCH_PYTHON` | ONNX expressive transcription |
| `CURE8_MUSCRIPTOR_PYTHON` | Optional gated polyphonic transcription |
| `CURE8_SAM_PYTHON` | Optional gated CUDA guide isolation |

The orchestrator invokes `python -m pipeline.workers.<module>` without a shell, with one JSON request on stdin, an absolute source path and an empty worker output directory. Subprocesses receive a filtered environment. Only the gated modules receive `HF_TOKEN`. Model logs and local paths stay out of API errors. Separate processes release model memory after each invocation, at the cost of repeated startup overhead.

## API and configuration

Every request needs `Authorization: Bearer <session-token>`. The token must be 32–256 characters using letters, digits, dot, underscore, tilde and hyphen.

| Method and route | Response |
| --- | --- |
| `GET /health` | API version, FFmpeg status, worker interpreter availability and presence of an HF token. Availability does not test weights or GPU access. |
| `POST /jobs` | Multipart `file` plus optional `config` JSON string. Include Content-Length. Returns 202 with an ID and queued state. |
| `GET /jobs/{id}` | Current stage, status, optional error, and manifest after the audio lock |
| `DELETE /jobs/{id}` | Cancel pending or running processing. Published outputs remain available. |
| `GET /jobs/{id}/files/{name}` | Verified WAV or MIDI listed in the manifest |

The API accepts up to 512 MiB of input and 30 minutes of decoded audio. Real processing may be limited by RAM, disk or VRAM. A 30-minute stereo float file is roughly 606 MiB and several copies may coexist during separation. Start with a short clip. A timed-out model process is terminated after two hours. Use one service instance per private job root.

Minimal config `{}` requests six stems. Example for a fully provisioned noncommercial research environment follows.

```json
{
  "bpm": 114,
  "ensemble_mode": true,
  "demucs_weight": 0.5,
  "split_vocals": true,
  "midi_mode": true,
  "allow_noncommercial": true,
  "use_muscriptor": true,
  "use_sam": true,
  "sam_target": "other",
  "clarify_instruments": ["synth lead", "brass", "acoustic guitar"],
  "monophonic_instruments": ["synth lead"],
  "clarify_spans": [[12.2, 15.8], [31, 35]],
  "reranking_candidates": 2,
  "other_threshold_dbfs": -28
}
```

The API accepts up to eight prompts and 32 positive spans. Spans apply to all prompts and must end within the recording. Remove them when unnecessary. The explicit mono list can route additional labels to Basic Pitch. Common single-voice terms such as lead, flute and bass are detected automatically. Other prompts require MuScriptor.

The job response contains `id`, `status`, `stage`, `error` and `manifest`. The manifest contains `duration`, `lufs`, `bpm`, `audio_stems`, `null_test`, `midi_tracks`, `timings` in seconds and `warnings`. Each artifact records a display filename, service-relative URL, byte size, SHA-256 and origin. A `failed` or `cancelled` job can still contain a valid mask bank. The desktop export replaces URLs with relative file paths.

## Validation

Run from a source checkout with a separate service venv. Tests use real FFmpeg and MIDI I/O with deterministic worker doubles for prompts, failures and cleanup.

```powershell
python -m pip install -r pipeline/requirements-test.txt
python -m pytest -q pipeline/tests
```

A separate Windows CPU integration run used a two-second synthetic signal, real six-way separation, Demucs, vocal refinement and Basic Pitch. It produced nine WAVs, four individual MIDI files and one merged MIDI file in approximately 77 seconds. An empty dry-lead transcription was explicitly reported. This is a wiring test on synthetic material. A separate end-to-end DAW client run completed on the same Windows PC with the NVIDIA CUDA 12.8 installation, including the three mask models, Demucs and CPU Basic Pitch. Separation took 29.59 seconds, with 51.80 seconds total. These times include model startup and are specific to the short synthetic test. SAM Audio, MuScriptor, Judge and Docker require separate deployment validation.
