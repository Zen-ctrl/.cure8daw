"""Track A validation and null test. This module has no generative dependencies."""

from __future__ import annotations

import asyncio
import hashlib
import math
import re
import stat
from contextlib import ExitStack
from pathlib import Path

import numpy as np
import soundfile as sf

from .execution import PipelineError, ffmpeg, process
from .schema import MAX_SECONDS, PRIMARY, VOCAL, NullScore

RATE = 44100
BLOCK = 131072


def regular(path: Path, root: Path) -> None:
    """Never follow a worker-created link or accept a shared inode."""
    try:
        item = path.lstat()
        if (
            not stat.S_ISREG(item.st_mode)
            or item.st_nlink != 1
            or path.resolve(strict=True) != path
            or not path.is_relative_to(root)
        ):
            raise PipelineError("Expected an isolated worker output.")
    except OSError:
        raise PipelineError(f"Worker did not produce {path.name}.") from None


def digest(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def check(path: Path, root: Path, frames: int | None = None, channels: int = 2) -> int:
    regular(path, root)
    info = sf.info(path)
    if (
        info.samplerate != RATE
        or info.channels != channels
        or info.format not in ("WAV", "WAVEX")
        or info.subtype != "FLOAT"
        or not (0 < info.frames <= MAX_SECONDS * RATE)
        or (frames is not None and frames != info.frames)
    ):
        raise PipelineError(
            f"Invalid or misaligned audio in {path.name}. Check duration and worker version."
        )
    return info.frames


async def prepare(source: Path, target: Path) -> tuple[int, float | None]:
    decoder = ffmpeg()
    if not decoder:
        raise PipelineError("Install FFmpeg or configure CURE8_FFMPEG.")
    # Restrict probing to local audio demuxers. Do not enable URL or playlist inputs.
    tail = await process(
        [
            decoder,
            "-nostdin",
            "-hide_banner",
            "-nostats",
            "-loglevel",
            "info",
            "-xerror",
            "-protocol_whitelist",
            "file",
            "-format_whitelist",
            "wav,flac,mp3,aac,ogg,mov,matroska,aiff,wv",
            "-i",
            str(source),
            "-map",
            "0:a:0",
            "-vn",
            "-dn",
            "-sn",
            "-map_metadata",
            "-1",
            "-t",
            str(MAX_SECONDS + 1),
            "-af",
            "aresample=44100,aformat=channel_layouts=stereo,ebur128=framelog=verbose",
            "-ac",
            "2",
            "-ar",
            str(RATE),
            "-c:a",
            "pcm_f32le",
            "-f",
            "wav",
            "-n",
            str(target),
        ],
        "preprocess",
        target.parent,
        timeout=300,
    )
    matches = re.findall(rb"\bI:\s+(-?\d+(?:\.\d+)?|-inf)\s+LUFS", tail)
    if not matches:
        raise PipelineError("FFmpeg ebur128 report missing. Check the FFmpeg build.")
    value = float(matches[-1])
    frames = check(target, target.parent)
    return frames, value if math.isfinite(value) else None


def dbfs(rms: float) -> float | None:
    return 20 * math.log10(rms) if rms > 0 else None


async def mask_bank(
    original: Path,
    frames: int,
    primary: Path,
    ensemble: Path | None,
    vocals: Path | None,
    destination: Path,
    weight: float,
) -> NullScore:
    """Read canonical mask output only. Re-encode PCM to discard ancillary WAV metadata."""
    residual_power = other_power = 0.0
    names = PRIMARY + (VOCAL if vocals else ())
    with ExitStack() as stack:

        def reader(folder: Path, key: str):
            path = folder / (key + ".wav")
            check(path, original.parent, frames)
            return stack.enter_context(sf.SoundFile(path))

        source = stack.enter_context(sf.SoundFile(original))
        streams = {k: reader(primary if k in PRIMARY else vocals, k) for k in names}
        additional = {k: reader(ensemble, k) for k in ("drums", "bass")} if ensemble else {}
        sinks = {
            k: stack.enter_context(
                sf.SoundFile(
                    destination / (k + ".wav"),
                    mode="x",
                    format="WAV",
                    channels=2,
                    subtype="FLOAT",
                    samplerate=RATE,
                )
            )
            for k in names
        }

        for start in range(0, frames, BLOCK):
            n = min(BLOCK, frames - start)
            residual = source.read(n, dtype="float64", always_2d=True)
            if residual.shape != (n, 2) or not np.isfinite(residual).all():
                raise PipelineError("Corrupt source samples.")
            for key, stream in streams.items():
                signal = stream.read(n, dtype="float32", always_2d=True)
                if key in additional:
                    part = additional[key].read(n, dtype="float32", always_2d=True)
                    if part.shape != (n, 2):
                        raise PipelineError("Truncated ensemble output.")
                    signal = signal * (1 - weight) + part * weight
                if signal.shape != (n, 2) or not np.isfinite(signal).all():
                    raise PipelineError(f"Corrupt samples in {key}.")
                sinks[key].write(signal)
                if key in PRIMARY:
                    residual -= signal
                if key == "other":
                    other_power += np.square(signal, dtype=np.float64).sum()
            residual_power += np.square(residual).sum()
            await asyncio.sleep(0)
    mean_square = residual_power / (frames * 2)
    rms = math.sqrt(mean_square)
    return NullScore(
        rms=rms,
        mean_square=mean_square,
        dbfs=dbfs(rms),
        other_dbfs=dbfs(math.sqrt(other_power / (frames * 2))),
    )
