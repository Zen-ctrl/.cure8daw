"""Track A seals a finite mask-only bank. B and C may publish Standard MIDI only."""

from __future__ import annotations

import asyncio
import re
import shutil
from collections.abc import Callable
from contextlib import contextmanager
from pathlib import Path
from time import perf_counter

from . import audio
from .execution import PipelineError, Workers
from .merge import align
from .schema import (
    PRIMARY,
    STEM_FILES,
    VOCAL,
    AudioStem,
    Manifest,
    MidiTrack,
    PipelineConfig,
)


def remove_tree(folder: Path) -> None:
    if folder.is_symlink():
        folder.unlink()
    elif folder.exists():
        shutil.rmtree(folder)


def cleanup(job_dir: Path) -> None:
    # Purge guide scratch first on every exit, including interrupted jobs.
    remove_tree(job_dir / "tmp")
    (job_dir / "source.bin").unlink(missing_ok=True)


def _directory(folder: Path) -> Path:
    folder.mkdir(mode=0o700)
    return folder


async def threaded(fn, *args):
    # Do not race a pending file operation against cancellation cleanup.
    task = asyncio.create_task(asyncio.to_thread(fn, *args))
    try:
        return await asyncio.shield(task)
    except asyncio.CancelledError:
        await asyncio.gather(task, return_exceptions=True)
        raise


async def _metadata(folder: Path, key: str, job_id: str, kind: str) -> dict:
    name = key + (".wav" if kind == "stems" else ".mid")
    path = folder / name
    audio.regular(path, folder)
    return {
        "name": name,
        "url": f"/jobs/{job_id}/files/{name}",
        "bytes": path.stat().st_size,
        "sha256": await threaded(audio.digest, path),
    }


class Orchestrator:
    """One invocation runs in a fresh, private job directory with source.bin as its only input."""

    def __init__(self, workers: Workers | None = None):
        self.workers = workers or Workers()

    async def _separate(self, job_dir: Path, config: PipelineConfig, frames: int):
        tmp = job_dir / "tmp"
        source = tmp / "normalized.wav"
        primary = _directory(tmp / "primary")
        await self.workers.run("primary", source, primary)
        ensemble = vocals = None
        if config.ensemble_mode:
            ensemble = _directory(tmp / "ensemble")
            await self.workers.run("demucs", source, ensemble)
        if config.split_vocals:
            audio.check(primary / "vocals.wav", tmp, frames)
            vocals = _directory(tmp / "vocals")
            await self.workers.run("vocals", primary / "vocals.wav", vocals)
        pending = _directory(tmp / "mask_bank")
        score = await audio.mask_bank(
            source, frames, primary, ensemble, vocals, pending, config.demucs_weight
        )
        names = PRIMARY + (VOCAL if config.split_vocals else ())
        # No directory discovery, passthrough files or fallback to a generated stem.
        artifacts = []
        for name in names:
            model = "BS-RoFormer-SW"
            if name in VOCAL:
                model = "vocal masks"
            elif config.ensemble_mode and name in ("bass", "drums"):
                model = "BS-RoFormer-SW + htdemucs_ft"
            artifacts.append(
                AudioStem(**await _metadata(pending, name, job_dir.name, "stems"), model=model)
            )
        pending.rename(job_dir / "stems")
        for folder in [primary, ensemble, vocals]:
            if folder is not None:
                remove_tree(folder)
        source.unlink()
        return artifacts, score

    async def _midi(
        self, job_dir: Path, config: PipelineConfig, frames: int, manifest: Manifest, report: Callable
    ):
        tmp = job_dir / "tmp"
        raw = _directory(tmp / "transcriptions")
        scores: list[tuple[str, str, Path]] = []
        tags: dict[str, tuple[str, str]] = {}
        locked = {s.name: s for s in manifest.audio_stems}

        async def copy_mask(name: str, dest: Path) -> Path:
            key = name + ".wav"
            if key not in STEM_FILES or key not in locked:
                raise PipelineError("Requested source is outside the locked mask bank.")
            source = job_dir / "stems" / key
            audio.regular(source, job_dir)
            target = dest / key
            await threaded(shutil.copyfile, source, target)
            if await threaded(audio.digest, target) != locked[key].sha256:
                raise PipelineError("Stem hash changed after separation.")
            return target

        async def transcribe(
            name: str, label: str, path: Path, engine: str, provenance: str, work: Path
        ):
            out = _directory(work / "midi")
            await self.workers.run(engine, path, out, instrument=label)
            result = out / "result.mid"
            audio.regular(result, work)
            with result.open("rb") as data:
                if data.read(4) != b"MThd":
                    raise PipelineError("Transcriber returned invalid MIDI.")
            score = result.rename(raw / (name + ".mid"))
            scores.append((name, label, score))
            tags[name] = (provenance, engine)

        prompts = config.clarify_instruments.copy()
        level = manifest.null_test.other_dbfs
        if config.use_sam and not prompts and level is not None and level > config.other_threshold_dbfs:
            prompts = ["synth lead"]
            manifest.warnings.append(
                "Other exceeded its RMS threshold. Requested an automatic synth lead guide."
            )
        if prompts:
            if any(stop > manifest.duration for _, stop in config.clarify_spans):
                raise PipelineError("Requested guide span exceeds the source duration.")
            guides = _directory(tmp / "midi_guides")
            try:
                for index, prompt in enumerate(prompts, 1):
                    name = f"guide_{index:02d}"
                    work = _directory(guides / name)
                    try:
                        with report("clarification"):
                            source = await copy_mask(config.sam_target, work)
                            out = _directory(work / "sam")
                            await self.workers.run(
                                "sam",
                                source,
                                out,
                                prompt=prompt,
                                spans=config.clarify_spans,
                                predict_spans=True,
                                reranking_candidates=config.reranking_candidates,
                            )
                            guide = out / "guide.wav"
                            audio.check(guide, work, frames, channels=1)
                        with report("transcription"):
                            engine = "basic_pitch" if config.is_mono(prompt) else "muscriptor"
                            await transcribe(name, prompt, guide, engine, "sam_guide", work)
                    finally:
                        # Never wait for a second guide or even for MIDI alignment.
                        remove_tree(work)
            finally:
                remove_tree(guides)

        direct = [("piano", "muscriptor"), ("guitar", "muscriptor"), ("drums", "muscriptor")]
        if not config.use_muscriptor:
            direct = [("piano", "basic_pitch"), ("guitar", "basic_pitch")]
            manifest.warnings.append(
                "MuScriptor disabled. Basic Pitch estimated piano and guitar. No drum MIDI."
            )
        direct.append(("bass", "basic_pitch"))
        if config.split_vocals:
            direct.append(("lead_vocal_dry", "basic_pitch"))

        with report("transcription"):
            for name, engine in direct:
                work = _directory(tmp / "direct")
                try:
                    source = await copy_mask(name, work)
                    await transcribe(name, name.replace("_", " "), source, engine, "track_a", work)
                finally:
                    remove_tree(work)

        with report("alignment"):
            destination = _directory(tmp / "aligned")
            warnings = await threaded(align, scores, destination, config.bpm, manifest.duration)
            manifest.warnings.extend(warnings)
            artifacts = []
            for name, label, _ in [*scores, ("merged", "All tracks", None)]:
                provenance, engine = tags.get(name, ("merged", "merge"))
                artifacts.append(
                    MidiTrack(
                        **await _metadata(destination, name, job_dir.name, "midi"),
                        source=provenance,
                        instrument=label,
                        transcriber=engine,
                    )
                )
            destination.rename(job_dir / "midi")
            manifest.midi_tracks = artifacts

    async def run(
        self,
        job_dir: Path,
        config: PipelineConfig,
        progress: Callable[[str, Manifest | None], None] | None = None,
    ) -> Manifest:
        job_dir = job_dir.resolve(strict=True)
        # A caller using this class directly must supply an unoccupied job directory.
        if any(
            (job_dir / key).exists() or (job_dir / key).is_symlink() for key in ("tmp", "stems", "midi")
        ):
            raise PipelineError("Use a new job directory for every request.")
        if not re.fullmatch(r"[\w-]{1,128}", job_dir.name):
            raise PipelineError("Use a simple identifier as the job directory name.")
        config = PipelineConfig.model_validate(config.model_dump())
        started = perf_counter()
        timings = {
            key: 0.0
            for key in (
                "preprocessing",
                "separation",
                "clarification",
                "transcription",
                "alignment",
                "cleanup",
            )
        }
        manifest = None

        @contextmanager
        def report(stage):
            if progress:
                progress(stage, manifest)
            start = perf_counter()
            try:
                yield
            finally:
                timings[stage] = round(timings[stage] + perf_counter() - start, 6)
                if manifest is not None:
                    manifest.timings = timings.copy()

        try:
            with report("preprocessing"):
                tmp = _directory(job_dir / "tmp")
                source = job_dir / "source.bin"
                audio.regular(source, job_dir)
                frames, lufs = await audio.prepare(source, tmp / "normalized.wav")
            with report("separation"):
                stems, score = await self._separate(job_dir, config, frames)
            manifest = Manifest(
                audio_stems=stems,
                null_test=score,
                timings=timings.copy(),
                duration=frames / audio.RATE,
                lufs=lufs,
                bpm=config.bpm,
            )
            if progress:
                progress("audio_locked", manifest)
            if config.midi_mode:
                await self._midi(job_dir, config, frames, manifest, report)
            return manifest
        finally:
            start = perf_counter()
            try:
                cleanup(job_dir)
            finally:
                if manifest is not None:
                    timings["cleanup"] = round(perf_counter() - start, 6)
                    timings["total"] = round(perf_counter() - started, 6)
                    manifest.timings = timings
