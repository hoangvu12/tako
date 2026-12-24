#!/usr/bin/env bash
# Runs the Email tests that need a real mail server, against Postfix and Dovecot in Docker: pnpm test:mail
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
name=dusk-test-mail
certificate=$(mktemp)
trap 'docker rm -f "$name" > /dev/null 2>&1; rm -f "$certificate"' EXIT

docker build --quiet --tag "$name" "$here"
docker run --detach --name "$name" --publish 127.0.0.1:11993:993 --publish 127.0.0.1:11143:143 --publish 127.0.0.1:11465:465 --publish 127.0.0.1:11587:587 "$name"
docker cp "$name:/tls/server.crt" "$certificate"
for _ in $(seq 30); do
  if docker exec "$name" sh -c 'doveadm who && postfix status' > /dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
if [ -z "${ready:-}" ]; then docker logs "$name"; exit 1; fi

DUSK_EMAIL_REAL_TEST=1 DUSK_VITEST_E2E=all NODE_EXTRA_CA_CERTS=$certificate \
  pnpm exec vp test run apps/server/email/real-server.test.ts apps/server/email-connector.e2e.test.ts || {
    status=$?
    docker logs "$name"
    docker exec "$name" cat /var/log/postfix.log
    exit "$status"
  }
