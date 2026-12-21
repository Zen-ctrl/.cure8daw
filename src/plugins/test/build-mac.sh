#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd -P)"
host="${CURE8_TEST_HOST:-$src/../bin/cure8host}"
case "$host" in
  /*) ;;
  *) host="$PWD/$host" ;;
esac
test -x "$host" || { echo "Build the Mac plug-in host first." >&2; exit 1; }
/usr/bin/codesign --verify --strict "$host"
/usr/bin/lipo "$host" -verify_arch arm64 x86_64

base="$(cd "${TMPDIR:-/tmp}" && pwd -P)"
work="$(mktemp -d "$base/cure8-mac-tests.XXXXXXXX")"
cleanup() {
  case "$work" in "$base"/cure8-mac-tests.????????) rm -rf -- "$work" ;; esac
}
trap cleanup EXIT
# Exercise the real executable (including a helper inside a packaged .app)
# without adding an environment-controlled executable path to the app broker.
# Preserve the source layout. The drive scanner imports the shared file
# utilities from one level above the broker, even on a Mac.
mkdir -p "$work/plugins/bin" "$work/plugins/test" "$work/fixtures"
ln -s "$host" "$work/plugins/bin/cure8host"
cp "$src"/../../*.js "$work/"
cp "$src"/../*.js "$work/plugins/"
cp "$src/host.test.js" "$work/plugins/test/"
printf '{"type":"module"}\n' > "$work/package.json"
for synth in 0 1; do
  name="Cure Test ③-$synth"
  root="$work/fixtures/$name.vst3"
  exe="CureTest$synth"
  mkdir -p "$root/Contents/MacOS"
  cat > "$root/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>media.cure8.test.fixture$synth</string>
<key>CFBundlePackageType</key><string>BNDL</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleExecutable</key><string>$exe</string>
</dict></plist>
PLIST
  if [[ "$synth" == 1 ]]; then /usr/bin/plutil -convert binary1 "$root/Contents/Info.plist"; fi
  xcrun --sdk macosx clang++ -std=c++17 -O2 -fobjc-arc -fvisibility=hidden \
    -bundle -arch arm64 -arch x86_64 -mmacosx-version-min=11.0 "-I$src/../native" "-DSYNTH=$synth" \
    "$src/fixture3.cpp" "$src/fixture-editor.mm" -framework AppKit -framework Foundation \
    -framework CoreFoundation -o "$root/Contents/MacOS/$exe"
  /usr/bin/codesign --force --timestamp=none --sign - "$root"
done
# A malformed bundle and a symlink must not be offered for execution.
mkdir "$work/fixtures/Broken.vst3"
ln -s "$work/fixtures/Cure Test ③-0.vst3" "$work/fixtures/Link.vst3"
CURE8_FIXTURES="$work/fixtures" node --test --test-timeout=90000 "$work/plugins/test/host.test.js"
