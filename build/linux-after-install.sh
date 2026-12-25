#!/bin/sh
set -eu

# dpkg preserves an existing directory's mode during an in-place upgrade.
# A configured DEB also needs Electron's Chromium sandbox to be root-owned and setuid.
# Never disable the sandbox or change the machine-wide user-namespace restriction.
if [ -n "${TAKO_POSTINSTALL_TEST_ROOT:-}" ]; then
  TEST_ROOT="$(realpath -e -- "$TAKO_POSTINSTALL_TEST_ROOT")"
  case "$TEST_ROOT" in
    /tmp/*) APP_ROOT=$TEST_ROOT ;;
    *)
      echo "Tako test install root must stay under /tmp" >&2
      exit 1
      ;;
  esac
  EXPECTED_OWNER="$(id -un):$(id -gn)"
  TEST_MODE=1
else
  APP_ROOT="/opt/tako"
  EXPECTED_OWNER=root:root
  TEST_MODE=0
  if [ -L /opt ] || [ "$(stat -c '%U:%G:%a' -- /opt)" != root:root:755 ]; then
    echo "Tako package ancestor is unsafe: /opt must be root:root 0755" >&2
    exit 1
  fi
fi

repair_directory() {
  target=$1
  if [ -L "$target" ] || [ ! -d "$target" ]; then
    echo "Tako package directory is missing or unsafe: $target" >&2
    exit 1
  fi
  if [ "$TEST_MODE" -eq 0 ]; then chown root:root -- "$target"; fi
  chmod 0755 -- "$target"
  actual="$(stat -c '%U:%G:%a' -- "$target")"
  if [ "$actual" != "$EXPECTED_OWNER:755" ]; then
    echo "Tako could not secure package directory: $target ($actual)" >&2
    exit 1
  fi
}

repair_chromium_sandbox() {
  target=$1
  if [ -L "$target" ] || [ ! -f "$target" ]; then
    echo "Tako Chromium sandbox is missing or unsafe: $target" >&2
    exit 1
  fi
  if [ "$TEST_MODE" -eq 0 ]; then chown root:root -- "$target"; fi
  chmod 4755 -- "$target"
  actual="$(stat -c '%U:%G:%a' -- "$target")"
  if [ "$actual" != "$EXPECTED_OWNER:4755" ]; then
    echo "Tako could not secure Chromium sandbox: $target ($actual)" >&2
    exit 1
  fi
}

repair_directory "$APP_ROOT"
repair_directory "$APP_ROOT/resources"
repair_chromium_sandbox "$APP_ROOT/chrome-sandbox"

# Tako 1.0.0 allowed the browser it carried through AppArmor, and its own cleanup runs only on removal.
OLD_PROFILE=/etc/apparmor.d/tako-browser
if [ "$TEST_MODE" -eq 0 ] && [ -f "$OLD_PROFILE" ]; then
  /sbin/apparmor_parser -R "$OLD_PROFILE" || true
  rm -f -- "$OLD_PROFILE"
fi
