"""Small subprocess protocol shared by model-specific Python environments."""

import json
import sys
from pathlib import Path


def request(*allowed):
    payload = sys.stdin.buffer.read(65537)
    if len(payload) > 65536:
        raise ValueError("Oversized model request")
    args = json.loads(payload)
    if not isinstance(args, dict) or args.get("op") not in allowed:
        raise ValueError("Invalid operation for this model")
    source, output = Path(args["input"]), Path(args["output"])
    if (
        not source.is_absolute()
        or not output.is_absolute()
        or source.is_symlink()
        or output.is_symlink()
    ):
        raise ValueError("Expected absolute, non-symlink paths")
    source = source.resolve(strict=True)
    output = output.resolve(strict=True)
    if (
        not source.is_file()
        or source.suffix.lower() != ".wav"
        or not output.is_dir()
        or any(output.iterdir())
    ):
        raise ValueError("Expected a WAV and a fresh worker directory")
    return source, output, args
