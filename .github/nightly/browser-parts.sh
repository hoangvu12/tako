#!/usr/bin/env bash
# usage: browser-parts.sh <dist> plan|publish
# A Mac app pins its browser part's SHA-256, so a published part is never replaced; the nightly cleanup skips this tag.
set -euo pipefail
shopt -s failglob
dist=$1
mode=$2
tag=browser-parts
if [ "$mode" = publish ] && ! gh release view "$tag" > /dev/null 2>&1; then
  gh release create "$tag" --target "$GITHUB_SHA" --prerelease --latest=false --title "Mac browser parts" \
    --notes "The bots' browser that Takodachi for Mac downloads the first time it opens."
fi
published=$(gh release view "$tag" --json assets --jq '.assets[].name' 2> /dev/null || true)
for part in "$dist"/agent-browser-*.zip; do
  name=${part##*/}
  if grep -qxF "$name" <<< "$published"; then
    gh release download "$tag" --pattern "$name" --dir "$RUNNER_TEMP/published" --clobber
    cmp -s "$part" "$RUNNER_TEMP/published/$name" || { echo "::error::$tag already has a different $name"; exit 1; }
    echo "$name: already on $tag, same bytes"
  elif [ "$mode" = publish ]; then
    gh release upload "$tag" "$part"
    echo "$name: uploaded to $tag"
  else
    echo "$name: would be uploaded to $tag"
  fi
done
