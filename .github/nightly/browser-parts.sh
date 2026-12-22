#!/usr/bin/env bash
# usage: browser-parts.sh find <part file name> <dir>   exit 0: downloaded into <dir>, 3: not published
#        browser-parts.sh plan|publish <dist>
set -euo pipefail
shopt -s failglob
tag=browser-parts
MISSING=3

release_json() {
  local attempt out status
  for attempt in 1 2 3 4; do
    out=$(gh api --include "repos/$GH_REPO/releases/tags/$tag" 2> /dev/null) || true
    status=$(head -n 1 <<< "$out" | awk '{print $2}')
    case $status in
      200) sed '1,/^\r*$/d' <<< "$out"; return 0 ;;
      404) return $MISSING ;;
    esac
    echo "reading the $tag release answered '${status:-no response}', try $attempt of 4" >&2
    sleep $((attempt * 5))
  done
  return 1
}

state_of() {
  local json state=0
  json=$(release_json) || state=$?
  if [ "$state" = 0 ]; then
    jq -e --arg name "$1" 'any(.assets[]; .name == $name)' <<< "$json" > /dev/null || state=$?
    [ "$state" != 1 ] || state=$MISSING
  fi
  [ "$state" = 0 ] || [ "$state" = $MISSING ] || { echo "::error::could not read the $tag release" >&2; return 1; }
  echo "$state"
}

download() {
  local attempt
  for attempt in 1 2 3; do
    gh release download "$tag" --repo "$GH_REPO" --pattern "$1" --dir "$2" --clobber && return 0
    sleep $((attempt * 5))
  done
  return 1
}

same_as_published() {
  local part=$1 name=${1##*/}
  download "$name" "$RUNNER_TEMP/published"
  cmp -s "$part" "$RUNNER_TEMP/published/$name" ||
    { echo "::error::$tag already has a different $name; Mac apps pin its SHA-256, so a published part is never replaced"; return 1; }
  echo "$name: already on $tag, same bytes"
}

case $1 in
  find)
    state=$(state_of "$2")
    [ "$state" = 0 ] || exit $MISSING
    download "$2" "$3"
    ;;
  plan|publish)
    mode=$1 dist=$2
    if [ "$mode" = publish ]; then
      state=0; release_json > /dev/null || state=$?
      if [ "$state" = $MISSING ]; then
        gh release create "$tag" --repo "$GH_REPO" --target "$GITHUB_SHA" --prerelease --latest=false --title "Mac browser parts" \
          --notes "The bots' browser that Takodachi for Mac downloads the first time it opens." || release_json > /dev/null
      elif [ "$state" != 0 ]; then
        echo "::error::could not read the $tag release"; exit 1
      fi
    fi
    for part in "$dist"/agent-browser-*.zip; do
      name=${part##*/}
      state=$(state_of "$name")
      if [ "$state" = 0 ]; then
        same_as_published "$part"
      elif [ "$mode" = publish ]; then
        if gh release upload "$tag" "$part" --repo "$GH_REPO"; then
          echo "$name: uploaded to $tag"
        else
          state=$(state_of "$name")
          [ "$state" = 0 ] || { echo "::error::uploading $name to $tag failed"; exit 1; }
          same_as_published "$part"
        fi
      else
        echo "$name: would be uploaded to $tag"
      fi
    done
    ;;
  *) echo "usage: browser-parts.sh find <name> <dir> | plan <dist> | publish <dist>" >&2; exit 2 ;;
esac
