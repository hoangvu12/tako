#!/usr/bin/env bash
set -euo pipefail
dist=$1
license=$2
cp "$license" "$dist/LICENSE"
cd "$dist"
cp tako-*.tgz tako.tgz
installers=$(ls Tako-* tako-* tako.tgz | grep -v '[.]sha256$')
sha256sum $installers > SHA256SUMS
for upload in Tako-* tako-* tako.tgz LICENSE SHA256SUMS; do echo "$dist/$upload"; done
