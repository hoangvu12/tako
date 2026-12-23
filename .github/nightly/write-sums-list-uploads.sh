#!/usr/bin/env bash
set -euo pipefail
dist=$1
license=$2
cp "$license" "$dist/LICENSE"
cd "$dist"
name_installed_apps_look_for=Takodachi
for file in Tako-*-setup.exe; do cp "$file" "$name_installed_apps_look_for-${file#Tako-}"; done
installers=$(ls Tako-* "$name_installed_apps_look_for"-* duskbot-* | grep -v '[.]sha256$')
sha256sum $installers > SHA256SUMS
for upload in Tako-* "$name_installed_apps_look_for"-* duskbot-* LICENSE SHA256SUMS; do echo "$dist/$upload"; done
