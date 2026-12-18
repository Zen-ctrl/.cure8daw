"""Hash fixed model artifacts before any checkpoint deserialization."""

import hashlib
import os
import tempfile
import urllib.request
from pathlib import Path

_CHECKSUMS = Path(__file__).with_name("SHA256SUMS.txt").read_text("ascii")
PINS = {
    name: digest
    for digest, name in (
        line.split() for line in _CHECKSUMS.splitlines() if line.strip()
    )
}
MASK_URL = "https://github.com/nomadkaraoke/python-audio-separator/releases/download/model-configs/"
DEMUCS_URL = "https://dl.fbaipublicfiles.com/demucs/hybrid_transformer/"


def verified(path: Path) -> Path:
    if path.name not in PINS or path.is_symlink() or not path.is_file():
        raise ValueError("Missing or unrecognized model file")
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024**2), b""):
            digest.update(block)
    if digest.hexdigest() != PINS[path.name]:
        raise ValueError("Checkpoint SHA-256 mismatch: " + path.name)
    return path


def obtain(directory: Path, name: str) -> Path:
    if name not in PINS or not name.endswith((".ckpt", ".yaml", ".th")):
        raise ValueError("Unknown checkpoint")
    dest = directory / name
    if dest.exists() or dest.is_symlink():
        return verified(dest)
    base = DEMUCS_URL if name.endswith(".th") else MASK_URL
    directory.mkdir(parents=True, exist_ok=True)
    max_bytes = 1024**2 if name.endswith(".yaml") else 1024**3
    # Keep a partial file private until we have verified all bytes. A failed
    # transfer can never poison a subsequent inference or replace a good file.
    with tempfile.TemporaryDirectory(dir=directory) as temp:
        partial = Path(temp) / name
        with (
            urllib.request.urlopen(base + name, timeout=90) as response,
            partial.open("xb") as f,
        ):
            while data := response.read(1024**2):
                if f.tell() + len(data) > max_bytes:
                    raise ValueError("Oversized checkpoint")
                f.write(data)
        verified(partial)
        os.replace(partial, dest)
    return dest
