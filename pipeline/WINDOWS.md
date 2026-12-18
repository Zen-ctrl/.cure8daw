# Stems & MIDI for Windows

The setup is optional and identical in both editions. It installs an authenticated local FastAPI service, the mask workers, FFmpeg and Basic Pitch. Qwen and Laya are independent. The Windows helper leaves the gated research models disabled. For SAM Audio, Judge, MuScriptor and Docker use the [worker guide](WORKERS.md). Read the [model and recording terms](WORKERS.md) before running a job.

## First start

Use a 64-bit installation of CPython 3.12 with its Python launcher. Open **Stems & MIDI → Setup guide**, then open a PowerShell terminal in the folder containing this file and `windows.py`. In the Tools ZIP, extract the archive first and use the `pipeline` folder. Choose one of these installations. The initial setup can take several minutes and downloads packages from PyPI, PyTorch and GitHub. No administrator account or global pip installation is needed.

**CPU** is the portable option. Allow 12 GB of disk space plus room for your audio.

```powershell
py -3.12 windows.py setup
py -3.12 windows.py serve
```

**NVIDIA** uses PyTorch for CUDA 12.8 and ONNX Runtime GPU. Use a current compatible NVIDIA driver. Allow 25 GB free during installation. The Torch wheel alone is roughly 3.5 GB. Basic Pitch remains on CPU. CUDA readiness is checked at setup.

```powershell
py -3.12 windows.py setup --cuda
py -3.12 windows.py serve --cuda
```

Use the same flag on every command. Specify `--folder "D:\cure8-workers"` if you want a different location. Use an empty directory on a local drive for each installation. To test a previous install, use `check` in place of `serve`. If a port is already in use, supply `--port 38928` with `serve` and use that port in the DAW. Run one service per folder. If the console reports a startup error, do not enter the token.

## Use the service

1. Wait for “Application startup complete”. Keep the terminal open. The private token changes at every start. Copy it only into **Stems & MIDI**, leave port 38927 unless changed, then choose **Connect**. The token grants access to all jobs held in this service folder. Keep it out of prompts and support screenshots.
2. Set your project tempo first. Try a short recording that you have permission to process. Click **Choose source audio** to start. Primary separation downloads a roughly 700 MB model on first use. Vocal refinements and Demucs request additional checkpoints as needed. Fixed SHA-256 checks run before these models load. The initialization cost is considerable on short clips.
3. The six masks are vocals, drums, bass, guitar, piano and other. Compare the null residual with and without Demucs before using the ensemble. The optional vocal tracks are alternatives to the original vocals. Playing all vocal variants together doubles some content.
4. Choose **Reconstruct MIDI** for bass, piano and guitar. The vocal option adds a dry lead part. Tracks with no detected notes can be empty. Pitch bends survive in exported MIDI. Use the service with the research profile if you need drum MIDI or explicit instrument guides.
5. Reopen the panel in the same tab to see progress. **Add track** inserts one result at the start of the project. Use **Save all & manifest** for an independent folder including all verified outputs. Direct import is limited to 128 MiB per WAV and 16 MiB per MIDI file. Large outputs can still be saved. Save results before switching to a new job or closing the tab. The project file retains imported tracks. Service connection details and job identifiers stay outside it.
6. Use **Cancel job** to stop processing. Closing the panel or disconnecting leaves the local job running. Stop the service with Ctrl+C when finished. On subsequent starts run only the `serve` command.

## Storage and troubleshooting

- The default CPU directory is `%LOCALAPPDATA%\cure8daw\StemWorkers-v1`. The CUDA directory is `%LOCALAPPDATA%\cure8daw\StemWorkers-cu128-v1`. The folders `service`, `masks` and `pitch` contain isolated Python environments. Model caches live under `models` and `torch-home`. The service keeps verified results and status under `jobs`. The upload and intermediate files are removed when the job exits. An interrupted job is cleaned on the next startup.
- To reclaim space, first save every result you want to keep. Stop the service. Remove only finished job folders you recognize, or remove the dedicated installation folder to uninstall these workers. Separate pip caches can remain. A DAW update leaves this folder intact. Run setup again if the worker requirements change.
- The model runtime is pinned to Torch and TorchAudio 2.8.0. Demucs uses the repository's tensor API with explicitly installed dependencies. Basic Pitch uses its ONNX graph. Startup notices for missing TensorFlow, CoreML or TFLite are normal. A user installation of FFmpeg is unnecessary. The setup checks the x64 FFmpeg binary from imageio-ffmpeg 0.8.2.
- On installation failure, check internet access, available space, Python architecture and the printed error. Use a short custom folder if Windows reports a path-length issue. If CUDA cannot initialize, check the driver and free VRAM or set up the CPU version separately. Never disable the digest checks to load a different model.
- The service accepts recordings up to 512 MiB and 30 minutes. Real limits depend on RAM, VRAM and disk. Use short excerpts first. The processing time and instrument accuracy on full songs have not been established.

See [the service contract and architecture](README.md) for configuration, authentication, job states and how the audio export boundary works.
