"""Check or propose cure8daw AI pins. Standard library only. Never execute downloads."""
import argparse
import copy
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import stat
import tarfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
import zipfile


ROOT = Path(__file__).resolve().parents[1]
PINS = ROOT / "src/ai-assets.json"
NATIVE = ROOT / "src/native-files.json"
WATCH = ROOT / "docs/qwen-watch.json"
HF = "https://huggingface.co/"
GH = "https://api.github.com/repos/ggml-org/llama.cpp/"
BIN = "https://github.com/ggml-org/llama.cpp/releases/download/"
RAW = "https://raw.githubusercontent.com/ggml-org/llama.cpp/"
ARCHIVES = {
    "win32_x64": "win-cpu-x64.zip",
    "linux_x64": "ubuntu-x64.tar.gz",
    "darwin_arm64": "macos-arm64.tar.gz",
}
MIT = "94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d"
# Trust boundaries live in reviewed code, independently of the generated pins.
# Each tuple specifies repository, base model, license digest, file paths and byte bounds.
MODELS = {
    "small": (
        "Qwen/Qwen3-0.6B-GGUF", "Qwen/Qwen3-0.6B",
        "5de36594c10839788a8c589443a8ef9d8b8d17c65a1b5807206ae037fc36c6bd",
        [("Qwen3-0.6B-Q8_0.gguf", 600_000_000, 700_000_000)],
    ),
    "large": (
        "unsloth/Qwen4-35B-A3B-GGUF", "Qwen/Qwen4-35B-A3B",
        "bbedc3fda3305820b977265f01b8619d87570a6739de3a5582c3464840f1e57a",
        [("UD-Q2_K_XL/Qwen4-35B-A3B-UD-Q2_K_XL-00001-of-00002.gguf", 15_000_000_000, 17_000_000_000),
         ("UD-Q2_K_XL/Qwen4-35B-A3B-UD-Q2_K_XL-00002-of-00002.gguf", 11_000_000_000, 12_000_000_000)],
    ),
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def hex_id(value, width=64):
    return isinstance(value, str) and bool(re.fullmatch("[0-9a-f]{%d}" % width, value))


def trusted(url):
    target = urlsplit(url)
    host = target.hostname or ""
    return (target.scheme == "https" and target.port in (None, 443)
            and target.username is None and target.password is None
            and (host in {"api.github.com", "github.com", "release-assets.githubusercontent.com",
                          "raw.githubusercontent.com", "huggingface.co"}
                 or host.endswith((".hf.co", ".huggingface.co"))))


class SafeRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        require(trusted(newurl), "Untrusted download redirect")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def stream(url):
    require(trusted(url), "Untrusted source")
    request = Request(url, headers={"User-Agent": "cure8daw-pin-check/1"})
    opener = build_opener(SafeRedirect())
    for attempt in range(3):
        try:
            return opener.open(request, timeout=45)
        except HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504) or attempt == 2:
                raise
            e.close()
        except (URLError, TimeoutError, ConnectionError):
            if attempt == 2:
                raise
        time.sleep(2 ** (attempt + 1))


def read(url, limit):
    with stream(url) as response:
        data = response.read(limit + 1)
    require(len(data) <= limit, "Oversized metadata or archive")
    return data


def api(url):
    return json.loads(read(url, 16_000_000))


def verify_model(item):
    # Hash large shards incrementally, without storing them on the runner.
    sha = hashlib.sha256()
    total = 0
    with stream(item["url"] + "?download=true") as response:
        while chunk := response.read(1024 * 1024):
            if not total:
                require(chunk.startswith(b"GGUF\x03\x00\x00\x00"), "Expected a GGUF v3 file")
            total += len(chunk)
            require(total <= item["bytes"], "Model larger than LFS metadata")
            sha.update(chunk)
    require(total == item["bytes"] and sha.hexdigest() == item["sha256"], "Model integrity mismatch")


def model_pin(key, info):
    repo, base, license_sha, paths = MODELS[key]
    card, rev = info["cardData"], info["sha"]
    require(info["id"] == repo and hex_id(rev, 40) and not info.get("gated") and not info.get("private"),
            "Wrong repository, revision or access policy")
    require(card.get("license") == "apache-2.0" and card.get("base_model") in (base, [base]),
            "Review the model lineage or license")
    root = HF + repo + "/resolve/" + rev + "/"
    files = []
    for path, lower, upper in paths:
        found = [s for s in info["siblings"] if s["rfilename"] == path]
        require(len(found) == 1, "Missing or duplicate GGUF shard")
        size, lfs = found[0]["size"], found[0]["lfs"]
        require(type(size) is int and lower <= size <= upper and size == lfs["size"]
                and hex_id(lfs["sha256"]), "Incompatible model size or digest")
        files.append(dict(name=path.split("/")[-1], url=root + path, bytes=size, sha256=lfs["sha256"]))
    return dict(repo=repo, revision=rev, license=dict(id="apache-2.0", url=root+"LICENSE", sha256=license_sha),
                files=files)


def discover_model(key, current):
    repo = MODELS[key][0]
    candidate = model_pin(key, api(HF + "api/models/" + repo + "?blobs=true"))
    require(digest(read(candidate["license"]["url"], 64_000)) == candidate["license"]["sha256"],
            "Model license text changed")
    if current["revision"] == candidate["revision"]:
        require(current == candidate, "The same model revision changed unexpectedly")
    changed = False
    for previous, item in zip(current["files"], candidate["files"]):
        if (item["sha256"], item["bytes"]) != (previous["sha256"], previous["bytes"]):
            verify_model(item)
            changed = True
    # Ignore model-card edits that do not change the shipped files.
    return candidate if changed else current


def watch_models(rows):
    """Display official newer text-model families for review. Never install a discovery."""
    options = {}
    for row in rows:
        name = row.get("id", "")
        match = re.fullmatch(r"Qwen/Qwen([3-5](?:\.\d)?)-(\d{1,2}(?:\.\d)?)B(?:-A\d{1,2}B)?(?:-Instruct)?(?:-GGUF)?", name)
        if not match or row.get("private") or row.get("gated"):
            continue
        version, size = map(float, match.groups())
        if (not 0 < size <= 35 or (size <= 1 and version <= 3) or (size > 1 and version <= 4)
                or (row.get("cardData") or {}).get("license") != "apache-2.0" or not hex_id(row.get("sha"), 40)):
            continue
        options[name] = dict(repo=name, revision=row["sha"], license="apache-2.0",
                             review="small" if size <= 1 else "optional")
    return sorted(options.values(), key=lambda entry: entry["repo"])


def discover_watch():
    rows = []
    for search in ("Qwen", "GGUF"):
        rows.extend(api(HF + "api/models?author=Qwen&search=" + search
                        + "&sort=lastModified&direction=-1&limit=100&full=true&cardData=true"))
    return watch_models(rows)


def build_number(tag):
    return int(tag[1:]) if isinstance(tag, str) and re.fullmatch(r"b[1-9]\d{4}", tag) else 0


def archive_name(tag, platform):
    return "llama-" + tag + "-bin-" + ARCHIVES[platform]


def newest(releases, current):
    # Upstream marks the bNNNNN CPU build train as prereleases. /latest is a
    # different semver stream, often without any of the supported binaries.
    for release in sorted(releases, key=lambda r: build_number(r.get("tag_name")), reverse=True):
        tag = release.get("tag_name")
        if (release.get("draft") or not release.get("published_at")
                or not build_number(current) < build_number(tag) < 15000):
            continue
        names = {a["name"] for a in release["assets"]}
        if all(archive_name(tag, p) in names for p in ARCHIVES):
            return release
    return None


def archive_pin(release, platform):
    tag = release["tag_name"]
    name = archive_name(tag, platform)
    items = [a for a in release["assets"] if a["name"] == name]
    require(len(items) == 1, "Ambiguous release asset")
    item = items[0]
    url = BIN + tag + "/" + name
    require(item["browser_download_url"] == url and item["state"] == "uploaded"
            and type(item["size"]) is int and 8_000_000 <= item["size"] <= 64_000_000
            and re.fullmatch("sha256:[0-9a-f]{64}", item.get("digest") or ""),
            "Unexpected engine archive or missing GitHub digest")
    return dict(tag=tag, url=url, bytes=item["size"], sha256=item["digest"][7:])


def engine_members(data, spec, platform, allowed):
    """Read regular files in memory only. Never extract paths or follow links."""
    require(len(data) == spec["bytes"] and digest(data) == spec["sha256"], "Engine archive integrity mismatch")
    output = {}
    windows = platform == "win32_x64"
    prefix = "" if windows else "llama-" + spec["tag"] + "/"
    content = io.BytesIO(data)
    if not windows:
        # Match the native runtime's maximum decompressed archive size.
        limit = 128 * 1024 * 1024
        with gzip.GzipFile(fileobj=content, mode="rb") as stream_file:
            tar = stream_file.read(limit + 1)
        require(len(tar) <= limit, "Native archive exceeds the installer limit")
        content = io.BytesIO(tar)
    with (zipfile.ZipFile(content) if windows else tarfile.open(fileobj=content, mode="r:")) as archive:
        total = 0
        seen = set()
        for item in archive.infolist() if windows else archive:
            path = item.filename if windows else item.name
            size = item.file_size if windows else item.size
            total += size
            require(0 <= size <= 96_000_000 and total <= 350_000_000 and len(seen) < 600
                    and ".." not in path.split("/") and "\\" not in path and not path.startswith("/")
                    and path.casefold() not in seen, "Unsafe archive directory")
            seen.add(path.casefold())
            if not path.startswith(prefix) or path[len(prefix):] not in allowed:
                continue
            name = path[len(prefix):]
            if windows:
                require(not item.is_dir() and not stat.S_ISLNK(item.external_attr >> 16), "Invalid ZIP member")
                payload = archive.read(item)
            else:
                require(item.isreg() and not item.issparse(), "Invalid tar member")
                with archive.extractfile(item) as file:
                    payload = file.read(size + 1)
            require(len(payload) == size and size > 0, "Incomplete engine file")
            output[name] = [size, digest(payload)]
    require(output.keys() == allowed.keys(), "Engine files changed names or ABI. Review before upgrading.")
    if windows:
        require(output["LICENSE-LLVM-OpenMP"] == allowed["LICENSE-LLVM-OpenMP"], "OpenMP notice changed")
    return {name: output[name] for name in allowed}


def discover_engines(pins, native):
    engines = pins["engines"]
    win = engines["win32_x64"]
    release = newest(api(GH + "releases?per_page=20"), win["tag"])
    if not release:
        return
    tag = release["tag_name"]
    commit = api(GH + "commits/" + tag)["sha"]
    require(hex_id(commit, 40) and digest(read(RAW + commit + "/LICENSE", 64_000)) == MIT,
            "Review the engine source commit or MIT notice")
    for platform in ARCHIVES:
        spec = archive_pin(release, platform)
        windows = platform == "win32_x64"
        allowed = win["files"] if windows else native[platform]
        members = engine_members(read(spec["url"], spec["bytes"]), spec, platform, allowed)
        engines[platform].update(spec)
        if windows:
            win["files"] = members
        else:
            native[platform] = members
    engines["darwin_x64"].update(tag=tag, commit=commit)


def validate(pins, native):
    require(set(pins["models"]) == set(MODELS), "Invalid model slots")
    for key, (repo, _, license_sha, paths) in MODELS.items():
        model = pins["models"][key]
        rev = model["revision"]
        require(model["repo"] == repo and hex_id(rev, 40), "Invalid model revision")
        root = HF + repo + "/resolve/" + rev + "/"
        require(model["license"] == dict(id="apache-2.0", url=root+"LICENSE", sha256=license_sha)
                and len(model["files"]) == len(paths), "Unexpected model license or shard count")
        for f, (path, lower, upper) in zip(model["files"], paths):
            require(f["name"] == path.split("/")[-1] and f["url"] == root + path and hex_id(f["sha256"])
                    and type(f["bytes"]) is int and lower <= f["bytes"] <= upper, "Invalid model file")
    engines = pins["engines"]
    win = engines["win32_x64"]
    tag = win["tag"]
    require(set(engines) == set(ARCHIVES) | {"darwin_x64"} and 13433 <= build_number(tag) < 15000
            and {e["tag"] for e in engines.values()} == {tag} and hex_id(engines["darwin_x64"]["commit"], 40)
            and digest(win["license"].encode()) == win["licenseHash"] == MIT, "Invalid engine family or license")
    for platform in ARCHIVES:
        entry = engines[platform]
        require(entry["url"] == BIN + tag + "/" + archive_name(tag, platform) and hex_id(entry["sha256"])
                and 8_000_000 <= entry["bytes"] <= 64_000_000, "Invalid engine archive")
        inventory = win["files"] if platform == "win32_x64" else native[platform]
        required = {"llama-server.exe", "LICENSE-LLVM-OpenMP"} if platform == "win32_x64" else {"llama-server"}
        require(required <= inventory.keys(), "Missing server binary or notice")
        for name, (size, sha) in inventory.items():
            require(re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9._-]*", name) and hex_id(sha)
                    and type(size) is int and 0 < size <= 96_000_000, "Invalid native file")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--discover", action="store_true", help="check upstream without writing")
    mode.add_argument("--write", action="store_true", help="validate upstream and refresh only the three JSON files")
    args = parser.parse_args()
    pins = json.loads(PINS.read_bytes())
    native = json.loads(NATIVE.read_bytes())
    validate(pins, native)
    print("Validated pinned models, engine platforms, files and licenses.")
    if not (args.discover or args.write):
        return
    proposed = copy.deepcopy(pins)
    for key in MODELS:
        model = discover_model(key, pins["models"][key])
        proposed["models"][key] = model
        print(key, pins["models"][key]["revision"], "->", model["revision"])
    watch = discover_watch()
    print("Review-only official model candidates:", [entry["repo"] for entry in watch])
    discover_engines(proposed, native)
    validate(proposed, native)
    print("llama.cpp", pins["engines"]["win32_x64"]["tag"], "->", proposed["engines"]["win32_x64"]["tag"])
    if args.write:
        for path, doc in ((PINS, proposed), (NATIVE, native), (WATCH, watch)):
            path.write_bytes((json.dumps(doc, indent=2) + "\n").encode())


if __name__ == "__main__":
    main()
