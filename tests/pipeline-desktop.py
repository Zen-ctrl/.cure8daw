"""Exercise Windows editor imports against a completed tests/pipeline-live.mjs job."""

import asyncio
import os
import secrets
import socket
import subprocess
import sys
from pathlib import Path

import uvicorn

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from pipeline.server import JOB, create_app


async def run(folder):
    assert JOB.fullmatch(folder.name) and (folder / ".cure8-job").is_file()
    token = secrets.token_hex(32)
    app = create_app(root=folder.parent, token=token)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        server = uvicorn.Server(uvicorn.Config(app, access_log=False))
        task = asyncio.create_task(server.serve(sockets=[sock]))
        try:
            while not server.started and not task.done():
                await asyncio.sleep(0.1)
            assert server.started
            env = dict(
                os.environ,
                CURE8_PIPELINE_TOKEN=token,
                CURE8_PIPELINE_PORT=str(port),
                CURE8_TEST_JOB=folder.name,
            )
            completed = await asyncio.to_thread(
                subprocess.run,
                [ROOT / "node_modules/electron/dist/electron.exe", ".", "--self-test"],
                check=False,
                env=env,
                cwd=ROOT,
                timeout=240,
                creationflags=subprocess.CREATE_NO_WINDOW,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
            )
            sys.stdout.buffer.write(completed.stdout)
            sys.stdout.buffer.flush()
            completed.check_returncode()
            assert b"Live stem and MIDI imports passed" in completed.stdout
        finally:
            server.should_exit = True
            await task


if __name__ == "__main__":
    asyncio.run(run(Path(sys.argv[1]).resolve(strict=True)))
