#!/bin/sh
set -eu

case "${1:-}" in
  remove|purge) ;;
  *) exit 0 ;;
esac

# Preserve electron-builder's cleanup of the exact legacy launcher. Never
# remove an unrelated file that now happens to use the same command name.
if command -v update-alternatives >/dev/null 2>&1; then
  update-alternatives --remove tako "/opt/tako/tako"
elif [ -L /usr/bin/tako ] && [ "$(readlink /usr/bin/tako)" = "/opt/tako/tako" ]; then
  rm -- /usr/bin/tako
fi
