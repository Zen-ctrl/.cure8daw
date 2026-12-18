"""Opt-in CPU or NVIDIA setup for 64-bit Windows with Python 3.12. See WINDOWS.md."""

from __future__ import annotations

import argparse
import hashlib
import os
import secrets
import shutil
import subprocess
import sys
import venv
from pathlib import Path

HERE = Path(__file__).resolve().parent
WORKERS = HERE / "workers"
DEMUCS = "https://github.com/facebookresearch/demucs/archive/e976d93ecc3865e5757426930257e200846a520a.zip"
FFMPEG_SHA256 = "3256173f3f8bffd7df12227c68adf68025edb1832273a9530688a7bb1ed8edec"


def run(python, *args, **opts):
    return subprocess.run(
        [str(python), *map(str, args)], cwd=HERE.parent, check=True, **opts
    )


def paths(folder):
    return {
        k: folder / k / "Scripts" / "python.exe" for k in ["service", "masks", "pitch"]
    }


def setup(folder, cuda):
    folder.mkdir(parents=True, exist_ok=True)
    marker = folder / (".cure8-cu128" if cuda else ".cure8-cpu")
    if not marker.exists() and any(folder.iterdir()):
        raise SystemExit("Choose an empty folder for setup.")
    marker.touch()

    def install(python, *args):
        run(python, "-I", "-m", "pip", "--disable-pip-version-check", "install", *args)

    envs = paths(folder)
    for key, python in envs.items():
        print(f"Preparing {key}", flush=True)
        if not python.is_file():
            venv.create(folder / key, with_pip=True)
        install(python, "-U", "pip", "setuptools<81", "wheel")
    install(envs["service"], "-r", HERE / "requirements.txt")
    mask = envs["masks"]
    channel = "cu128" if cuda else "cpu"
    ort = "onnxruntime-gpu" if cuda else "onnxruntime"
    install(
        mask,
        "--timeout",
        "120",
        "--index-url",
        "https://download.pytorch.org/whl/" + channel,
        "-r",
        WORKERS / "base.txt",
    )
    install(
        mask,
        "-r",
        WORKERS / "separator.txt",
        "-r",
        WORKERS / "demucs.txt",
        "-c",
        WORKERS / "base.txt",
        ort + "==1.23.2",
        "imageio-ffmpeg==0.8.2",
        "setuptools<81",
    )
    install(mask, "--no-deps", DEMUCS)
    install(envs["pitch"], "-r", WORKERS / "basic-pitch.txt")
    install(envs["pitch"], "--no-deps", "basic-pitch==0.4.0")
    path = run(
        mask,
        "-I",
        "-c",
        "import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())",
        capture_output=True,
        text=True,
    ).stdout.strip()
    ensure_ffmpeg(Path(path))
    shutil.copyfile(path, folder / "ffmpeg.exe")
    check(folder)
    print("Ready. Run the serve command to start your private session.")


def ensure_ffmpeg(path):
    with path.open("rb") as data:
        if hashlib.file_digest(data, "sha256").hexdigest() != FFMPEG_SHA256:
            raise SystemExit(
                "Unexpected FFmpeg binary. Check the pinned Windows x64 package."
            )


def environment(folder):
    p = paths(folder)
    if (
        not all(f.is_file() for f in p.values())
        or not (folder / "ffmpeg.exe").is_file()
    ):
        raise SystemExit("Run setup first with the same folder.")
    ensure_ffmpeg(folder / "ffmpeg.exe")
    env = os.environ.copy()
    env.pop("PYTHONPATH", None)
    env.pop("PYTHONHOME", None)
    env.pop("HF_TOKEN", None)
    env.pop("CURE8_SAM_PYTHON", None)
    env.pop("CURE8_MUSCRIPTOR_PYTHON", None)
    env.update(
        CURE8_SEPARATOR_PYTHON=str(p["masks"]),
        CURE8_DEMUCS_PYTHON=str(p["masks"]),
        CURE8_BASIC_PITCH_PYTHON=str(p["pitch"]),
        CURE8_FFMPEG=str(folder / "ffmpeg.exe"),
        PATH=str(folder) + os.pathsep + env["PATH"],
        PYTHONNOUSERSITE="1",
        PYTHONDONTWRITEBYTECODE="1",
        CURE8_PIPELINE_ROOT=str(folder / "jobs"),
        AUDIO_SEPARATOR_MODEL_DIR=str(folder / "models"),
        TORCH_HOME=str(folder / "torch-home"),
        NUMBA_CACHE_DIR=str(folder / "numba"),
        OMP_NUM_THREADS=env.get("OMP_NUM_THREADS", "4"),
    )
    return env


def check(folder):
    env = environment(folder)
    for key, imports in {
        "service": "pipeline.server, mido, soundfile",
        "masks": "torch, torchaudio, audio_separator.separator, demucs.api, onnxruntime",
        "pitch": "basic_pitch.inference, onnxruntime, pretty_midi",
    }.items():
        run(paths(folder)[key], "-c", f"import {imports}", env=env)
        print(f"{key} imports passed.")
    if (folder / ".cure8-cu128").exists():
        run(
            paths(folder)["masks"],
            "-c",
            "import torch, onnxruntime as ort; assert torch.cuda.is_available(), 'CUDA unavailable';"
            "assert 'CUDAExecutionProvider' in ort.get_available_providers();"
            "print('CUDA', torch.version.cuda, torch.cuda.get_device_name(0), torch.ones(1,device='cuda').item())",
            env=env,
        )


def serve(folder, port):
    env = environment(folder)
    token = secrets.token_urlsafe(36)
    env["CURE8_PIPELINE_TOKEN"] = token
    print(
        f"\nStems & MIDI on 127.0.0.1 port {port}\nPrivate session token (keep local)\n{token}\n"
        "Wait for the server to start. Use Ctrl+C to end the session.",
        flush=True,
    )
    try:
        run(paths(folder)["service"], "-m", "pipeline.server", "--port", port, env=env)
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["setup", "check", "serve"])
    parser.add_argument("--folder", type=Path)
    parser.add_argument(
        "--cuda",
        action="store_true",
        help="Use the separate NVIDIA CUDA 12.8 installation.",
    )
    parser.add_argument("--port", type=int, default=38927)
    args = parser.parse_args()
    if os.name != "nt" or sys.version_info[:2] != (3, 12) or sys.maxsize < 2**32:
        parser.error("Use py -3.12 on Windows x64.")
    if not 1024 <= args.port <= 65535:
        parser.error("Choose a local port between 1024 and 65535.")
    name = "StemWorkers-cu128-v1" if args.cuda else "StemWorkers-v1"
    folder = (
        args.folder or Path(os.environ["LOCALAPPDATA"]) / "cure8daw" / name
    ).resolve()
    if args.command == "serve":
        serve(folder, args.port)
    elif args.command == "setup":
        setup(folder, args.cuda)
    else:
        check(folder)
