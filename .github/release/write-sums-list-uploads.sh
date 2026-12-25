#!/usr/bin/env bash
set -euo pipefail
dist=$1
license=$2
cp "$license" "$dist/LICENSE"
cd "$dist"
installers=$(ls Tako-* tako-* | grep -v '[.]sha256$')
sha256sum $installers > SHA256SUMS
for upload in Tako-* tako-* LICENSE SHA256SUMS; do echo "$dist/$upload"; done
