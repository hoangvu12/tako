#!/usr/bin/env bash
set -euo pipefail
gh release create voice-programs "$1"/* --repo hoangvu12/tako --target main --prerelease --latest=false \
  --title "Voice programs" --notes-file "$(dirname "$0")/voice-programs.md"
