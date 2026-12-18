"""Local single-device job server. Run with python -m pipeline.server."""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import os
import re
import secrets
import threading
import time
import uuid
from contextlib import asynccontextmanager, contextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import ValidationError
from starlette.datastructures import UploadFile

from .audio import regular
from .execution import PipelineError, health
from .orchestrator import Orchestrator, cleanup, remove_tree
from .schema import MAX_UPLOAD, Job, PipelineConfig

JOB = re.compile(r"[0-9a-f]{32}")
LIMIT = 4


@contextmanager
def exclusive(root: Path):
    """Never sweep temporary files from another running service."""
    root.mkdir(parents=True, mode=0o700, exist_ok=True)
    with (root / ".cure8-pipeline.lock").open("a+b") as lock:
        lock.seek(0)
        if os.name == "nt":
            import msvcrt

            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


class Queue:
    def __init__(self, root: Path, orchestrator: Orchestrator):
        self.root = root.resolve()
        self.device = asyncio.Semaphore(1)
        self.tasks: dict[str, asyncio.Task] = {}
        self.orchestrator = orchestrator
        # Status requests can run in FastAPI threads while a worker publishes.
        # Windows cannot replace an open destination without delete sharing.
        self.status_lock = threading.Lock()
        self.unsaved: dict[str, Job] = {}

    def write(self, job: Job):
        folder = self.root / job.id
        tmp = folder / "status.tmp"
        with self.status_lock:
            tmp.write_text(job.model_dump_json(), encoding="utf-8")
            for attempt in range(6):
                try:
                    os.replace(tmp, folder / "status.json")
                    self.unsaved.pop(job.id, None)
                    return
                except PermissionError:
                    if attempt == 5:
                        raise
                    # Short, bounded backoff for a file indexer or virus scanner.
                    time.sleep(0.005 * 2**attempt)

    def get(self, key: str) -> Job:
        folder = self.root / key
        if not JOB.fullmatch(key) or folder.resolve() != folder:
            raise HTTPException(404)
        try:
            with self.status_lock:
                if key in self.unsaved:
                    return self.unsaved[key].model_copy(deep=True)
                data = (folder / "status.json").read_bytes()
            job = Job.model_validate_json(data)
        except (OSError, ValueError):
            raise HTTPException(404) from None
        if job.id != key:
            raise HTTPException(404)
        return job

    def recover(self):
        for folder in self.root.iterdir():
            if (
                not JOB.fullmatch(folder.name)
                or not folder.is_dir()
                or folder.resolve() != folder
                or not (folder / ".cure8-job").is_file()
            ):
                continue
            cleanup(folder)
            try:
                job = self.get(folder.name)
            except HTTPException:
                continue
            if job.status in ("running", "queued"):
                job.status, job.error = (
                    "failed",
                    "The pipeline stopped before finishing. Submit the file again.",
                )
                self.write(job)

    async def run(self, job: Job, config: PipelineConfig):
        folder = self.root / job.id

        def update(stage, manifest):
            job.stage, job.manifest = stage, manifest
            self.write(job)

        try:
            async with self.device:
                job.status = "running"
                result = await self.orchestrator.run(folder, config, update)
                job.status, job.stage, job.manifest = "completed", "completed", result
        except asyncio.CancelledError:
            job.status, job.stage = "cancelled", "cancelled"
        except PipelineError as exc:
            job.status, job.error = "failed", str(exc)
        # Preserve queue availability on unexpected decoder / model exceptions.
        except Exception as exc:  # noqa: BLE001
            job.status = "failed"
            job.error = f"Processing failed during {job.stage} ({type(exc).__name__}). Check the local environment."
        finally:
            try:
                cleanup(folder)
            except OSError:
                job.status, job.error = (
                    "failed",
                    "Temporary data removal failed. Check service storage and restart.",
                )
            try:
                self.write(job)
            except OSError:
                # A full disk or a permanent lock must not leave clients polling
                # a stale "running" job forever. Keep any sealed results readable.
                job.status = "failed"
                job.error = "Could not persist job status. Check disk space and permissions."
                with self.status_lock:
                    self.unsaved[job.id] = job.model_copy(deep=True)

    async def add(self, upload: UploadFile, config: PipelineConfig) -> Job:
        if len(self.tasks) >= LIMIT:
            raise HTTPException(429, "The device queue is full.")
        job = Job(id=uuid.uuid4().hex)
        folder = self.root / job.id
        folder.mkdir(mode=0o700)
        (folder / ".cure8-job").touch(exist_ok=False)
        try:
            size = 0
            with (folder / "source.bin").open("xb") as output:
                while chunk := await upload.read(1024 * 1024):
                    size += len(chunk)
                    if size > MAX_UPLOAD:
                        raise HTTPException(413, "Maximum upload size is 512 MiB.")
                    output.write(chunk)
            if not size:
                raise HTTPException(400, "Upload a non-empty audio file.")
            if len(self.tasks) >= LIMIT:
                raise HTTPException(429, "The device queue is full.")
            self.write(job)
            task = asyncio.create_task(self.run(job, config))
            self.tasks[job.id] = task
            task.add_done_callback(lambda _: self.tasks.pop(job.id, None))
            return job.model_copy()
        except BaseException:
            remove_tree(folder)
            raise

    async def cancel(self, key: str) -> Job:
        job = self.get(key)
        task = self.tasks.get(key)
        if task and not task.done():
            if not task.cancelling():
                task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            job = self.get(key)
            # A task cancelled before its first coroutine step never runs finally.
            if job.status == "queued":
                cleanup(self.root / key)
                job.status, job.stage = "cancelled", "cancelled"
                self.write(job)
        return job


def create_app(
    *, root: Path | None = None, token: str | None = None, orchestrator: Orchestrator | None = None
) -> FastAPI:
    secret = token or os.environ.get("CURE8_PIPELINE_TOKEN", "")
    if not re.fullmatch(r"[A-Za-z0-9._~-]{32,256}", secret):
        raise RuntimeError("Set CURE8_PIPELINE_TOKEN to an independent, random 32-256 character token.")
    base = root or Path(
        os.environ.get("CURE8_PIPELINE_ROOT") or Path.home() / ".cure8-pipeline" / "jobs"
    )
    queue = Queue(base, orchestrator or Orchestrator())

    @asynccontextmanager
    async def lifespan(app):
        with exclusive(queue.root):
            queue.recover()
            try:
                yield
            finally:
                await asyncio.gather(*(queue.cancel(k) for k in list(queue.tasks)))

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    @app.middleware("http")
    async def guard(req: Request, call_next):
        header = req.headers.get("authorization", "").encode("latin1")
        if not secrets.compare_digest(header, ("Bearer " + secret).encode()):
            return JSONResponse({"detail": "Unauthorized"}, 401)
        if req.method == "POST":
            size = req.headers.get("content-length", "")
            if not size.isascii() or not size.isdigit() or len(size) > 12:
                return JSONResponse({"detail": "Provide Content-Length."}, 411)
            if int(size) > MAX_UPLOAD + 65536:
                return JSONResponse({"detail": "Upload too large."}, 413)
        response = await call_next(req)
        response.headers["Cache-Control"] = "no-store"
        return response

    app.get("/health")(health)

    @app.post("/jobs", status_code=202)
    async def submit(req: Request) -> Job:
        async with req.form(max_files=1, max_fields=1, max_part_size=16384) as fields:
            raw, file = fields.get("config", "{}"), fields.get("file")
            if not isinstance(file, UploadFile) or not isinstance(raw, str):
                raise HTTPException(400, "Expected multipart file and config JSON.")
            try:
                config = PipelineConfig.model_validate_json(raw)
            except ValidationError as exc:
                raise HTTPException(422, exc.errors()[0]["msg"]) from None
            return await queue.add(file, config)

    @app.get("/jobs/{key}")
    def status(key: str) -> Job:
        return queue.get(key)

    @app.delete("/jobs/{key}")
    async def cancel(key: str) -> Job:
        return await queue.cancel(key)

    @app.get("/jobs/{key}/files/{name}")
    def download(key: str, name: str):
        report = queue.get(key).manifest
        if report is None:
            raise HTTPException(404)
        track = next((item for item in report.audio_stems if item.name == name), None)
        folder = "stems" if track else "midi"
        if not track:
            track = next((item for item in report.midi_tracks if item.name == name), None)
        if not track:
            raise HTTPException(404)
        path = queue.root / key / folder / track.name
        try:
            regular(path, queue.root)
            fp = path.open("rb")
        except (OSError, PipelineError):
            raise HTTPException(404) from None
        try:
            if hashlib.file_digest(fp, "sha256").hexdigest() != track.sha256:
                raise HTTPException(409, "Output integrity verification failed.")
            fp.seek(0)
        except BaseException:
            fp.close()
            raise

        def chunks():
            with fp:
                yield from iter(lambda: fp.read(1024 * 1024), b"")

        return StreamingResponse(
            chunks(),
            media_type="audio/wav" if folder == "stems" else "audio/midi",
            headers={
                "Content-Length": str(track.bytes),
                "Content-Disposition": f'attachment; filename="{track.name}"',
            },
        )

    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", choices=("127.0.0.1", "0.0.0.0"), default="127.0.0.1")
    parser.add_argument("--port", type=int, default=int(os.environ.get("CURE8_PIPELINE_PORT", "38927")))
    args = parser.parse_args()
    uvicorn.run(create_app(), host=args.host, port=args.port, access_log=False, proxy_headers=False)
