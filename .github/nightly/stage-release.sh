#!/usr/bin/env bash
# usage: stage-release.sh <dist> <license>; writes SHA256SUMS and prints the files to upload besides latest.json
set -euo pipefail
dist=$1
cp "$2" "$dist/LICENSE"
cd "$dist"
installers=$(ls Takodachi-* duskbot-* | grep -v '[.]sha256$')
sha256sum $installers > SHA256SUMS
for file in Takodachi-* duskbot-* LICENSE SHA256SUMS; do echo "$dist/$file"; done
