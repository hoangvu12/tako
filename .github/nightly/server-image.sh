#!/usr/bin/env bash
set -euo pipefail
official=ghcr.io/hoangvu12/tako
image=${SERVER_IMAGE:-$official}

build() {
  docker buildx build -f deploy/docker/Dockerfile --provenance=false \
    --build-arg "RELEASE_IMAGE=$official" \
    --build-arg "ENGINES=@anthropic-ai/claude-code @openai/codex" \
    --label org.opencontainers.image.source=https://github.com/hoangvu12/tako \
    "$@" .
}

start() {
  local container health version expected
  container=$(docker run -d --init --shm-size=512m "$1")
  for _ in $(seq 1 60); do
    health=$(docker inspect --format '{{.State.Health.Status}}' "$container")
    [ "$health" = starting ] || break
    sleep 2
  done
  if [ "$health" != healthy ]; then
    echo "::error::the server image did not become healthy: $health"
    docker logs --tail 200 "$container"
    return 1
  fi
  docker exec "$container" curl -fsS http://127.0.0.1:8799/api/health
  echo
  version=$(docker exec "$container" curl -fsS http://127.0.0.1:8799/.well-known/duskbot/environment | jq -r .version)
  expected=$(jq -r .version package.json)
  [ "$version" = "$expected" ] || { echo "::error::the server image runs $version, not $expected"; return 1; }
  docker exec "$container" sh -ec 'uname -m; claude --version; codex --version; agent-browser --version; "$AGENT_BROWSER_EXECUTABLE_PATH" --version'
  docker rm -fv "$container" > /dev/null
}

case $1 in
  build)
    build --load -t tako-server
    start tako-server
    ;;
  push)
    metadata=$(mktemp)
    build --output "type=image,name=$image,push-by-digest=true,name-canonical=true,push=true" --metadata-file "$metadata" >&2
    jq -er '."containerimage.digest"' "$metadata"
    ;;
  tag)
    sources=("${@:3}")
    docker buildx imagetools create --tag "$image:$2" "${sources[@]/#/$image}"
    docker buildx imagetools inspect "$image:$2"
    ;;
  *) echo "usage: server-image.sh build | push | tag <tag> <source>..." >&2; exit 2 ;;
esac
