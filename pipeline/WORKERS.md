# Audio model workers

The DAW sends a recording and a job configuration to the [local service](README.md). Its queue starts one trusted model process at a time. FFmpeg and the Python environments run outside the DAW's playback thread. The input file stays local. Dependency and checkpoint downloads require network access on a new installation.

## Windows

Use 64-bit Python 3.12 and run from the folder containing `pipeline`. The [Windows helper](windows.py) sets up three environments, a private cache and a verified FFmpeg executable. The server prints a new token for each session. Enter it in **Stems & MIDI**.

```powershell
py -3.12 pipeline/windows.py setup
py -3.12 pipeline/windows.py check
py -3.12 pipeline/windows.py serve
```

For a supported NVIDIA driver and GPU, append `--cuda` to **each** command. The helper keeps the CPU and CUDA installations in separate folders. See [Windows setup](WINDOWS.md) for storage and launch options. Windows installs neither gated worker.

| Native directory | Docker interpreter | Duties |
| --- | --- | --- |
| `service` | `/opt/server/bin/python` | FastAPI, FFmpeg supervision, NumPy, soundfile, mido and the artifact allowlist |
| `masks` | `/opt/separator/bin/python` | `audio-separator==0.49.1`, NumPy 2.2.6, librosa 0.11, ONNX Runtime 1.23.2 CPU or GPU |
| `masks` | `/opt/demucs/bin/python` | [Demucs tensor API at e976d93](https://github.com/facebookresearch/demucs/tree/e976d93ecc3865e5757426930257e200846a520a), optional `htdemucs_ft` |
| `pitch` | `/opt/pitch/bin/python` | [Spotify Basic Pitch](https://github.com/spotify/basic-pitch) 0.4.0, packaged ONNX graph, CPU ONNX Runtime 1.19.2 and NumPy 1.26.4 |
| Research only | `/opt/muscriptor/bin/python` | [MuScriptor](https://github.com/muscriptor/muscriptor) 0.4.0, medium variant |
| Research only | `/opt/sam/bin/python` | [SAM Audio at bb4c699](https://github.com/facebookresearch/sam-audio/tree/bb4c6999d2677c7402360e426afc01ddfad6dce0), TorchCodec 0.7.0, Transformers 4.57.3, optional Judge |

Windows shares the Torch environment between the two mask backends. Docker uses Python 3.11 on Debian Bookworm and a separate venv per backend. Torch workers share the [PyTorch 2.8.0, TorchAudio 2.8.0 and TorchVision 0.23.0](https://pytorch.org/get-started/previous-versions/#v280) installation. Basic Pitch and the service have independent package trees. Basic Pitch uses its ONNX graph directly to avoid TensorFlow dependencies. The pinned Demucs commit uses its tensor API with explicitly installed dependencies because upstream metadata predates this TorchAudio version.

## Docker and CUDA

From the repository root, set a random private session token and start one profile. For example, in a POSIX shell with Python 3 and recent Docker Compose installed, use

```sh
export CURE8_PIPELINE_TOKEN="$(python3 -c 'import secrets; print(secrets.token_hex(32))')"
docker compose -f pipeline/compose.yaml --profile cpu up --build -d
curl -fsS -H "Authorization: Bearer $CURE8_PIPELINE_TOKEN" http://127.0.0.1:38927/health
```

Wait for startup before the health check. That endpoint checks the interpreter paths and FFmpeg, so run a short audio job to verify real inference. The API binds to host loopback port 38927. Only the `pipeline` directory enters the build context, filtered by [the Docker ignore file](.dockerignore). No access token is needed at build time.

| Compose profile | Build target and runtime | Storage |
| --- | --- | --- |
| `cpu` | `studio`, CPU PyTorch and ONNX Runtime | `model-cache` at `/cache`, `masked-projects` at `/jobs` |
| `gpu` | `studio`, CUDA 12.8 PyTorch and [GPU ONNX Runtime](https://onnxruntime.ai/docs/execution-providers/CUDA-ExecutionProvider.html) for the separator environment. Basic Pitch stays on CPU. | Same named volumes as `cpu` |
| `research` | `research`, GPU base plus isolated SAM Audio and MuScriptor environments | Separate `research-cache` at `/cache`. Memory-backed `/jobs` up to 12 GiB and `/tmp` up to 1 GiB |

For GPU profiles, use a driver compatible with CUDA 12.8, a Compose installation that supports [GPU devices](https://docs.docker.com/compose/how-tos/gpu-support/), and [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html) on Linux. Confirm device access before starting long jobs.

```sh
docker compose -f pipeline/compose.yaml --profile gpu run --rm gpu /opt/separator/bin/python -c \
  'import torch, onnxruntime as ort; print(torch.cuda.get_device_name(0), ort.get_available_providers())'
```

### Research-only MIDI processing

1. Obtain approved access to the models you plan to use. The gated repositories include [SAM Audio Base](https://huggingface.co/facebook/sam-audio-base), [SAM Audio Judge](https://huggingface.co/facebook/sam-audio-judge) for reranking, and [MuScriptor Medium](https://huggingface.co/MuScriptor/muscriptor-medium). Check dependency access and licenses too.
2. Set a scoped read-only `HF_TOKEN` in the host environment using a secret manager. Keep it separate from `CURE8_PIPELINE_TOKEN`. Only the research profile passes it at runtime. The server forwards it only to the two gated worker processes. Docker administrators can inspect container environments.
3. Use `--profile research` in the start command. Enable `midi_mode`, `allow_noncommercial` and the desired `use_muscriptor` and `use_sam` flags on each research job. Research modules default to off even in this profile.
4. Save results before stopping the research container. Stopping it discards the entire job store. Size the memory limit for the upload, normalized PCM, mask bank, temporary copies and the final results. Use short excerpts first. Host swap and crash dumps can retain memory contents. Account for them when handling sensitive recordings.

## Guarantees and limits

**Track A** accepts only the six labels returned by BS-RoFormer-SW, with optional ensemble replacement for drums and bass. The vocal branch runs the karaoke mask on `vocals.wav`, treating the residual as backing vocals. A second mask removes reverberation from the lead. Bleed and imperfect separation are possible. The null test uses only the six primary stems. A nonzero residual quantifies reconstruction error. The service never synthesizes a correction signal.

**Track B** reads a private copy of one locked stem. The SAM adapter downmixes to mono and resamples to the processor rate. It uses 16-second blocks with up to two seconds of context per side, localizes positive time spans and trims the context against the source clock. It sets `predict_spans=True`. [The pinned upstream model](https://github.com/facebookresearch/sam-audio/blob/bb4c6999d2677c7402360e426afc01ddfad6dce0/sam_audio/model/model.py) gives explicit anchors priority when they overlap a block. With `reranking_candidates` above one, the text ranker is Meta's Judge. More candidates increase GPU usage. Only the ranked target reaches `tmp/midi_guides/guide_NN/sam/guide.wav`. Alternatives and residuals stay in memory. A failed write removes partial output. The orchestrator purges each guide tree immediately after transcribing it, including error and cancellation paths.

**Track C** emits MIDI only. MuScriptor preserves source time with tempo detection off. Basic Pitch preserves single-note pitch bends and avoids overlapping channel bends. The server rebuilds MIDI on the requested tempo grid and tags direct and guide sources. Without MuScriptor it uses Basic Pitch for piano and guitar and omits drum MIDI. See [the service contract](README.md) for example requests and cold-start recovery.

### Model integrity

The repository carries [eleven SHA-256 digests](workers/SHA256SUMS.txt). The workers verify each cached file before loading it. Downloads are bounded, verified in a temporary directory and atomically moved into place. A mismatched file aborts the step. Investigate the source and move the bad file out of the cache before retrying. Never substitute a new digest solely to clear an error.

| Source | Cache | First use |
| --- | --- | --- |
| [audio-separator model release](https://github.com/nomadkaraoke/python-audio-separator/releases/tag/model-configs) | `AUDIO_SEPARATOR_MODEL_DIR`, Docker `/cache/masks` | Primary checkpoint and YAML about 699 MB. Optional karaoke and de-reverb checkpoints and YAMLs about 1.83 GB more. |
| [Demucs hybrid transformer files](https://github.com/facebookresearch/demucs/blob/e976d93ecc3865e5757426930257e200846a520a/demucs/remote/files.txt) | `TORCH_HOME/hub/checkpoints`, Docker `/cache/torch/hub/checkpoints` | Four `.th` files totaling about 337 MB for `htdemucs_ft` |
| [Basic Pitch wheel](https://pypi.org/project/basic-pitch/0.4.0/) | `nmp.onnx` inside the pitch environment | Installed with the wheel |

The gated research artifacts use upstream Hugging Face loaders and their own cache at `HF_HOME`, Docker `/cache/hf`. They are outside the eleven pinned digests. Review and pin approved snapshots separately before production use. Keep the interpreter, job root and model caches under a trusted account. Process isolation handles conflicting dependencies. All workers run with the same local filesystem permissions.

## Licensing and distribution

| Component | Boundary |
| --- | --- |
| [audio-separator](https://github.com/nomadkaraoke/python-audio-separator/blob/main/LICENSE) and [Demucs](https://github.com/facebookresearch/demucs/blob/main/LICENSE) | MIT source licenses. Check the independent permissions for each checkpoint, including BS-RoFormer-SW, karaoke and de-reverb, before distributing weights or offering commercial inference. Hosting on a release page alone does not establish permission. |
| [Basic Pitch](https://github.com/spotify/basic-pitch/blob/main/LICENSE) | Apache 2.0. Preserve applicable copyright, license and notice files when redistributing. |
| [MuScriptor code](https://github.com/muscriptor/muscriptor/blob/main/LICENSE) and [medium weights](https://huggingface.co/MuScriptor/muscriptor-medium) | MIT source. The weights require CC BY-NC 4.0 and additional conditions, including rights to transcribe the recordings. Keep the worker disabled for commercial jobs pending separate authorization. |
| [SAM Audio and Judge](https://github.com/facebookresearch/sam-audio/blob/main/LICENSE) | Gated models under Meta's SAM License. Review redistribution, research attribution, use and other conditions. This integration conservatively places the entire stack in the research profile because of separate dependencies, including [ImageBind's CC BY-NC-SA 4.0 terms](https://github.com/facebookresearch/ImageBind/blob/main/LICENSE) and the [Perception Models research license declaration](https://github.com/facebookresearch/perception_models/blob/e72b6810b1133e1c879f2cc965d276eb73803f1f/setup.py). |
| [FFmpeg](https://ffmpeg.org/legal.html) | Terms depend on the binary and linked libraries. The Windows binary tested here reported `--enable-gpl --enable-version3`. Review corresponding source, notices and configuration obligations before redistributing that build or a container image. |

A commercial deployment should omit the research image, its worker paths and HF credentials, and separately verify rights to the remaining checkpoints, dependencies and recordings. The opt-in flags record intent. They do not grant a license.

## Verification

From the repository root in a worker environment with NumPy and soundfile, run `python -B -m unittest pipeline.workers.test_workers -v`. Torch and TorchAudio enable the additional tensor test. Tests make no network requests. The gated model calls use test doubles. Use [the service tests](README.md) to check cancellation, the export allowlist and MIDI alignment.

A two-second synthetic signal exercised real Windows CPU inference through BS-RoFormer-SW, both vocal masks, all four Demucs checkpoints and the Basic Pitch ONNX model. Each expected stem had 88,200 stereo frames. Basic Pitch transcribed the source vibrato as MIDI note 57 with pitch-wheel events. This is a functional smoke test. A representative music corpus is still needed to assess audio quality and performance. The Docker image build, gated model weights and GPU research path require separate validation.
