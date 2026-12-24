#!/usr/bin/env bash
# Hosted CI only. Simulate manual installation on copies, with isolated user data.
set -euo pipefail
: "${RUNNER_TEMP:?Set RUNNER_TEMP to the verified packages directory}"
root=$(cd "$RUNNER_TEMP" && pwd -P)
[[ "$root" == /* && "$root" != / ]]
work=$(mktemp -d "$root/cure8-lifecycle.XXXXXXXX")
cd "$work"
export HOME="$work/home" TMPDIR="$work/tmp"
mkdir -p "$HOME/Documents" "$TMPDIR" Applications Trash
case "$(uname -s)/$(uname -m)" in
  Darwin/arm64|Darwin/x86_64)
    suffix=dmg
    active="$work/Applications/cure8daw.app"
    settings="$HOME/Library/Application Support/cure8daw"
    ;;
  Linux/x86_64)
    suffix=AppImage
    active="$work/Applications/cure8daw.AppImage"
    settings="$HOME/.config/cure8daw"
    ;;
  *) echo "Unsupported runner" >&2; exit 1 ;;
esac

mkdir -p "$settings"
printf '%s\n' '{"name":"CI project","tracks":[]}' > project.before
printf '%s\n' '{"theme":"porcelain"}' > prefs.before
cp project.before "$HOME/Documents/session.cure8"
cp prefs.before "$settings/preferences.json"
preserved() {
  cmp project.before "$HOME/Documents/session.cure8"
  cmp prefs.before "$settings/preferences.json"
}

# Inspect the exact installed payload, independent of the download filename.
inspect() {
  python3 -I - "$1" "$2" "$3" <<'PY'
import json, plistlib, struct, sys
from pathlib import Path

resources = Path(sys.argv[1])
version, edition = sys.argv[2:]
if sys.flags.optimize:
    raise RuntimeError("Assertions required")
if resources.name == "Resources":
    plist = plistlib.loads((resources.parent / "Info.plist").read_bytes())
    assert plist["CFBundleIdentifier"] == "studio.cure8.daw"
    assert plist["CFBundleShortVersionString"] == version
    assert plist["CFBundleExecutable"] == "cure8daw"
    assert (resources / "plugins/cure8host").is_file()
blob = (resources / "app.asar").read_bytes()
_, header, _, size = struct.unpack_from("<4I", blob)
entries = json.loads(blob[16:16 + size])["files"]
meta = entries["package.json"]
offset = 8 + header + int(meta["offset"])
info = json.loads(blob[offset:offset + meta["size"]])
assert (info["name"], info["version"], info["cure8Edition"]) == ("cure8daw", version, edition)
source = entries["src"]["files"]
assert "audio-converter.js" in source
for name in ("trace.js", "trace-panel.js", "trace-editor.js"):
    assert (name in source) == (version == "0.23.0")
runtime = resources / "runtime"
assert runtime.exists() == (edition == "full")
if edition == "full":
    assert (runtime / "Qwen3-0.6B-Q8_0.gguf").stat().st_size == 639446688
    assert (runtime / "llama-server").is_file()
assert (resources / "cure8").is_file()
print("Verified", version, edition, "ASAR bytes", len(blob))
PY
}

for label in previous lite full; do
  image="$root/$label.$suffix"
  [[ -f "$image" && ! -L "$image" ]]
  case "$label" in
    previous) version=0.22.0; edition=lite ;;
    lite) version=0.23.0; edition=lite ;;
    full) version=0.23.0; edition=full ;;
  esac
  bytes=$(wc -c < "$image")
  echo "$label $suffix package bytes $bytes"
  if [[ "$edition" == lite ]]; then
    (( bytes > 50000000 && bytes < 400000000 ))
  else
    (( bytes > 600000000 && bytes < 1500000000 ))
  fi
  stage="$work/$label"
  mkdir "$stage"
  if [[ "$suffix" == dmg ]]; then
    mount="$stage/mount"
    mkdir "$mount"
    hdiutil verify "$image" > /dev/null
    hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$image" > /dev/null
    trap 'hdiutil detach "$mount" >/dev/null' EXIT
    [[ -d "$mount/cure8daw.app" && ! -L "$mount/cure8daw.app" ]]
    ditto "$mount/cure8daw.app" "$stage/app"
    hdiutil detach "$mount" > /dev/null
    trap - EXIT
  else
    cp "$image" "$stage/app"
    chmod u+x "$stage/app"
    cmp "$image" "$stage/app"
    file "$stage/app" | grep -E 'ELF 64-bit .*x86-64'
  fi

  # Replace the entire previous bundle, never merge files into an old copy.
  if [[ "$label" != previous ]]; then
    mv "$active" "$work/Trash/$prior"
    [[ ! -e "$active" && -e "$work/Trash/$prior" ]]
    preserved
  fi
  mv "$stage/app" "$active"
  prior="$label"
  if [[ "$suffix" == dmg ]]; then
    codesign --verify --deep --strict "$active"
    lipo "$active/Contents/MacOS/cure8daw" -verify_arch "$(uname -m)"
    inspect "$active/Contents/Resources" "$version" "$edition"
    du -sk "$active"
  else
    (cd "$stage" && "$active" --appimage-extract > /dev/null)
    file "$stage/squashfs-root/cure8daw" | grep -E 'ELF 64-bit .*x86-64'
    inspect "$stage/squashfs-root/resources" "$version" "$edition"
    du -sk "$stage/squashfs-root"
  fi
  preserved
done

mv "$active" "$work/Trash/full"
[[ ! -e "$active" && -e "$work/Trash/full" ]]
preserved
echo 'Passed temporary Lite install and upgrade, replacement with Full, removal and user data checks.'
