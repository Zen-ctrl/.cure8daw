"""Supervise trusted, pinned worker interpreters without importing any ML libraries."""

from __future__ import annotations

import asyncio
import json
import os
import shutil
import signal
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORKERS = ("separator", "demucs", "sam", "muscriptor", "basic_pitch")
BACKENDS = {
    **{k: k for k in WORKERS if k != "separator"},
    "primary": "separator",
    "vocals": "separator",
}
GATED = {"sam", "muscriptor"}


class PipelineError(RuntimeError):
    """Safe text for the API. Never return raw process output or credentials."""


def interpreter(worker: str) -> str | None:
    value = os.environ.get(f"CURE8_{worker.upper()}_PYTHON")
    if value and Path(value).is_absolute() and Path(value).is_file():
        return value
    return None


def ffmpeg() -> str | None:
    configured = os.environ.get("CURE8_FFMPEG", "ffmpeg")
    path = shutil.which(configured)
    if path or "CURE8_FFMPEG" in os.environ:
        return path
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except (ImportError, RuntimeError):
        return None


def health() -> dict:
    return {
        "version": 1,
        "workers": {name: bool(interpreter(name)) for name in WORKERS},
        "ffmpeg": bool(ffmpeg()),
        "hf_token": bool(os.environ.get("HF_TOKEN")),
    }


def environment(folder: Path, gated: bool = False) -> dict[str, str]:
    keep = {
        "SYSTEMROOT",
        "WINDIR",
        "COMSPEC",
        "OS",
        "PATHEXT",
        "PATH",
        "HOME",
        "USERPROFILE",
        "APPDATA",
        "LOCALAPPDATA",
        "PROGRAMDATA",
        "PROGRAMFILES",
        "PROGRAMFILES(X86)",
        "COMMONPROGRAMFILES",
        "PROCESSOR_ARCHITECTURE",
        "NUMBER_OF_PROCESSORS",
        "LANG",
        "LC_ALL",
        "TORCH_HOME",
        "HF_HOME",
        "HF_HUB_CACHE",
        "HF_HUB_OFFLINE",
        "AUDIO_SEPARATOR_MODEL_DIR",
        "CUDA_HOME",
        "CUDA_PATH",
        "CUDA_VISIBLE_DEVICES",
        "NVIDIA_VISIBLE_DEVICES",
        "LD_LIBRARY_PATH",
        "OMP_NUM_THREADS",
        "OPENBLAS_NUM_THREADS",
        "NUMBA_CACHE_DIR",
        "SSL_CERT_FILE",
        "REQUESTS_CA_BUNDLE",
    }
    if gated:
        keep.add("HF_TOKEN")
    env = {k: v for k, v in os.environ.items() if k.upper() in keep}
    env.update(
        TMPDIR=str(folder),
        TEMP=str(folder),
        TMP=str(folder),
        PYTHONNOUSERSITE="1",
        PYTHONDONTWRITEBYTECODE="1",
        PYTHONUTF8="1",
        HF_HUB_DISABLE_TELEMETRY="1",
    )
    if not gated:
        env["HF_HUB_DISABLE_IMPLICIT_TOKEN"] = "1"
    return env


async def process(
    args: list[str], op: str, temp: Path, payload: bytes = b"", timeout: int = 7200
) -> bytes:
    flags = (
        {"creationflags": subprocess.CREATE_NO_WINDOW}
        if os.name == "nt"
        else {"start_new_session": True}
    )
    proc = await asyncio.create_subprocess_exec(
        *args,
        cwd=ROOT,
        env=environment(temp, op in GATED),
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.DEVNULL,
        stderr=asyncio.subprocess.PIPE,
        **flags,
    )

    # Drain model logs continuously, keeping only a small tail in memory.
    async def drain():
        assert proc.stderr is not None
        tail = b""
        while chunk := await proc.stderr.read(32768):
            tail = (tail + chunk)[-16384:]
        return tail

    reader = asyncio.create_task(drain())
    try:
        async with asyncio.timeout(timeout):
            assert proc.stdin is not None
            if payload:
                proc.stdin.write(payload)
            proc.stdin.close()
            await proc.wait()
            tail = await asyncio.shield(reader)
        if proc.returncode:
            if op == "preprocess":
                raise PipelineError("FFmpeg could not decode this file. Try a local WAV, FLAC or MP3.")
            raise PipelineError(
                f"{op} failed (exit {proc.returncode}). Check worker dependencies, weights and device."
            )
        return tail
    except TimeoutError:
        raise PipelineError(f"{op} exceeded its time limit.") from None
    finally:
        if proc.returncode is None:
            if os.name == "nt":
                # Stop the model and its helper processes before purging guide files.
                executable = Path(os.environ["SYSTEMROOT"]) / "System32" / "taskkill.exe"
                try:
                    killer = await asyncio.create_subprocess_exec(
                        str(executable),
                        "/T",
                        "/F",
                        "/PID",
                        str(proc.pid),
                        stdout=asyncio.subprocess.DEVNULL,
                        stderr=asyncio.subprocess.DEVNULL,
                        **flags,
                    )
                    await killer.wait()
                except OSError:
                    pass
            else:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
            if proc.returncode is None:
                try:
                    proc.kill()
                except ProcessLookupError:
                    pass
            await proc.wait()
        if not reader.done():
            reader.cancel()
        await asyncio.gather(reader, return_exceptions=True)


class Workers:
    async def run(self, op: str, source: Path, output: Path, **options) -> None:
        backend = BACKENDS[op]
        python = interpreter(backend)
        if not python:
            raise PipelineError(f"Configure CURE8_{backend.upper()}_PYTHON for {op}.")
        if backend in GATED and not os.environ.get("HF_TOKEN"):
            raise PipelineError(f"Grant access and configure HF_TOKEN for {op}.")
        request = {"op": op, "input": str(source), "output": str(output), **options}
        await process(
            [python, "-m", f"pipeline.workers.{backend}"],
            op,
            output.parent,
            json.dumps(request, allow_nan=False).encode("utf-8"),
        )
