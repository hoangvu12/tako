# sourced by the store build scripts: exports named keys from tako.env without echoing them or sourcing the whole file.
#   . "$(dirname "$0")/release-env.sh"; tako_env_load KEY [KEY...]
TAKO_ENV_FILE="${TAKO_ENV_FILE:-$HOME/.config/tako/tako.env}"

tako_env_load() {
  [ -r "$TAKO_ENV_FILE" ] || return 0
  for key in "$@"; do
    # a value already in the environment wins
    eval "current=\${$key:-}"
    [ -n "$current" ] && continue
    line=$(grep -m1 "^${key}=" "$TAKO_ENV_FILE" 2>/dev/null || true)
    [ -n "$line" ] || continue
    value=${line#*=}
    case "$value" in \"*\") value=${value#\"}; value=${value%\"} ;; \'*\') value=${value#\'}; value=${value%\'} ;; esac
    export "$key=$value"
  done
  unset current line value
}

# the Firebase config for Android push (public identifiers, kept out of the public repo like the other release inputs):
# ~/.config/tako/google-services.json, or TAKO_ANDROID_GOOGLE_SERVICES, copied to where the google-services plugin reads it
tako_google_services() {
  local src="${TAKO_ANDROID_GOOGLE_SERVICES:-$HOME/.config/tako/google-services.json}"
  local dest="$1/android/app/google-services.json"
  [ -f "$src" ] || { echo "error: no $src, so the build would have no push (docs/phone-push.md, Android)" >&2; return 1; }
  grep -q '"package_name": *"io.github.hoangvu12.tako.mobile"' "$src" || { echo "error: $src has no client for io.github.hoangvu12.tako.mobile" >&2; return 1; }
  install -m 644 "$src" "$dest"
}

# run from the repo root
tako_android_web() {
  echo "== web bundle"
  pnpm --filter @tako/mobile build
  echo "== release gate"
  node apps/mobile/scripts/release-gate.mjs
  echo "== cap sync android"
  tako_google_services "$1"
  (cd "$1" && npx cap sync android)
}
