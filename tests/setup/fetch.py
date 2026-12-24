"""Download the exact release assets under test. The next step runs without GH_TOKEN."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

platform = sys.argv[1]
downloads = json.loads(Path(__file__).with_name("downloads.json").read_bytes())[platform]
assert set(downloads) == {"previous", "lite", "full"}
folder = Path(os.environ["RUNNER_TEMP"])
for role, asset in downloads.items():
    if os.getenv("BASELINE_ONLY") == "true" and role != "previous":
        continue
    destination = folder / (role + Path(asset["name"]).suffix)
    with destination.open("xb") as out:
        subprocess.run([
            "gh", "api", f"repos/{os.environ['GITHUB_REPOSITORY']}/releases/assets/{int(asset['id'])}",
            "-H", "Accept: application/octet-stream"
        ], stdout=out, check=True, timeout=300)
    checksum = hashlib.sha256()
    with destination.open("rb") as file:
        for block in iter(lambda: file.read(1024 * 1024), b""):
            checksum.update(block)
    if checksum.hexdigest() != asset["sha256"]:
        raise ValueError(asset["name"])
    print("Verified", asset["name"], destination.stat().st_size, flush=True)
