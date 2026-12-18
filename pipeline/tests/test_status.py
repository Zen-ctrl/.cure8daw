"""Regression checks for concurrent Windows status reads and atomic replacement."""

import asyncio
import os
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from pipeline.orchestrator import Orchestrator
from pipeline.schema import Job, PipelineConfig
from pipeline.server import Queue


def fixture(tmp_path):
    queue = Queue(tmp_path, Orchestrator())
    job = Job(id="a" * 32)
    (tmp_path / job.id).mkdir()
    queue.write(job)
    return queue, job


def test_status_replace_retries_transient_lock(tmp_path):
    queue, job = fixture(tmp_path)
    job.stage = "separation"
    original = os.replace
    busy = [True, True]

    def replace(source, destination):
        if busy:
            busy.pop()
            raise PermissionError("temporarily in use")
        original(source, destination)

    with patch("pipeline.server.os.replace", side_effect=replace):
        queue.write(job)
    assert queue.get(job.id).stage == job.stage


def test_continuous_status_reads_see_complete_revisions(tmp_path):
    queue, job = fixture(tmp_path)

    def poll():
        for _ in range(120):
            assert queue.get(job.id).id == job.id

    with ThreadPoolExecutor(max_workers=5) as executor:
        futures = [executor.submit(poll) for _ in range(5)]
        for revision in range(100):
            job.stage = str(revision)
            queue.write(job)
        for future in futures:
            future.result()
    assert queue.get(job.id).stage == "99"


def test_persistent_failure_stops_polling(tmp_path):
    queue, job = fixture(tmp_path)
    with patch("pipeline.server.os.replace", side_effect=PermissionError):
        asyncio.run(queue.run(job, PipelineConfig()))
    saved = queue.get(job.id)
    assert saved.status == "failed" and "persist" in saved.error
