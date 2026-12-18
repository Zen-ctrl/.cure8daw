"""Set up the optional CPU worker. This is called only by **Install Laya**."""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import urllib.request
import venv

HERE = Path(__file__).resolve().parent
REVISION = 'ed6524f5ce8961e6b8dbd25004fa9b8ac8e80ec5'
ROOT = f'https://huggingface.co/convaiinnovations/laya/resolve/{REVISION}/'
FILES = {
    'encoder/config.json': (2083, 'bf3ab80598fdccf414855a2ce80f22859e4492d06ca8a62ddd1cfb63972f8979'),
    'rl_agent_config.json': (745, 'ae287b56bbcf5f8c4f4541ae9dfd00c914c4c48b940b8398c3058af37ba92bbd'),
    'tokenizer/tokenizer.json': (3583228, '6c8aaa9a542084f2457eab775d4eeb51f92a70c0fd9de28d5edb0ddec3c08d30'),
    'tokenizer/tokenizer_config.json': (308, '50044de60daaa73df97d262e15a40d4faf0160e7d742df64b377877a1320dd12'),
    'model.safetensors': (842609210, '891102d372688fc2a094dac56a384bc537b87c63f21f9f3dac0be2b7cbc8d86c'),
}


def report(message: str) -> None:
    print(json.dumps({'status': message}), flush=True)


def valid(file: Path, length: int, sha: str) -> bool:
    if not file.is_file() or file.stat().st_size != length:
        return False
    with file.open('rb') as handle:
        return hashlib.file_digest(handle, 'sha256').hexdigest() == sha


def checkpoint(folder: Path) -> None:
    for name, (length, digest) in FILES.items():
        file = folder / name
        file.parent.mkdir(parents=True, exist_ok=True)
        if valid(file, length, digest):
            continue
        partial = file.with_suffix(file.suffix + '.part')
        try:
            with urllib.request.urlopen(ROOT + name, timeout=90) as source, partial.open('wb') as dest:
                if not source.url.startswith('https://'):
                    raise ValueError('Redirected outside HTTPS.')
                size = 0
                while chunk := source.read(1024 * 1024):
                    size += len(chunk)
                    if size > length:
                        raise ValueError('Unexpected file size.')
                    dest.write(chunk)
                    if size % (16 * 1024 * 1024) == 0:
                        report(f'Laya weights · {size * 100 // length}%')
            if not valid(partial, length, digest):
                raise ValueError('Model integrity check failed.')
            os.replace(partial, file)
        finally:
            partial.unlink(missing_ok=True)


def install(folder: Path) -> None:
    if sys.version_info[:2] != (3, 12) or sys.platform != 'win32' or platform.machine() != 'AMD64':
        raise RuntimeError('Use Windows x64 Python 3.12.')
    folder.mkdir(parents=True, exist_ok=True)
    (folder / 'ready.json').unlink(missing_ok=True)
    report('Preparing isolated Python environment')
    venv.EnvBuilder(with_pip=True).create(folder)
    python = folder / 'Scripts' / 'python.exe'
    report('Installing verified CPU libraries')
    subprocess.run([
        str(python), '-I', '-B', '-m', 'pip', '--isolated', '--disable-pip-version-check', 'install',
        '--index-url', 'https://pypi.org/simple', '--only-binary=:all:', '--require-hashes',
        '--no-cache-dir', '--no-compile', '-r', str(HERE / 'requirements-win-py312.txt')
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    report('Downloading and verifying Laya')
    checkpoint(folder / 'LayaModel')
    report('Testing offline inference')
    check = subprocess.run([
        str(python), '-IB', '-X', 'utf8', str(HERE / 'decide.py'), str(folder / 'LayaModel')
    ], input=json.dumps({'id': 1, 'mode': 'laya', 'steps': ['Play music']}) + '\n',
        capture_output=True, text=True, encoding='utf8', timeout=150, check=True)
    if json.loads(check.stdout).get('choice') not in ('A', 'B'):
        raise RuntimeError('Test inference did not produce a decision.')
    (folder / 'ready.json').write_text(json.dumps({'revision': REVISION}), encoding='ascii')
    report('Laya is ready')


if __name__ == '__main__':
    try:
        install(Path(sys.argv[1]).resolve())
    except Exception as exc:
        # Keep installer output free of personal paths, generated URLs and tokens.
        report('Setup failed · ' + type(exc).__name__)
        sys.exit(1)
