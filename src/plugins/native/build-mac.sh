#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd -P)"
output="${1:-$src/../bin}"
mkdir -p "$output"
out="$(cd "$output" && pwd -P)"

xcrun --sdk macosx clang++ -std=c++17 -O2 -fobjc-arc -fvisibility=hidden \
  -arch arm64 -arch x86_64 -mmacosx-version-min=11.0 -I"$src" "$src/mac.mm" \
  -framework AppKit -framework CoreFoundation -framework Foundation -o "$out/cure8host"
/usr/bin/lipo "$out/cure8host" -verify_arch arm64 x86_64
/usr/bin/codesign --force --timestamp=none --sign - "$out/cure8host"
/usr/bin/codesign --verify --strict "$out/cure8host"
cp "$src/NOTICE.txt" "$out/"
(
  cd "$src"
  /usr/bin/zip -q -X -r - COPYING NOTICE.txt host.cpp offline.h mac.mm mac-editor.h \
    build-mac.sh build.ps1 interfaces.h vst2.h editor.h vst3.h aeffectx.h notices pluginterfaces \
    > "$out/cure8host-source.zip"
)
/usr/bin/unzip -tq "$out/cure8host-source.zip"
