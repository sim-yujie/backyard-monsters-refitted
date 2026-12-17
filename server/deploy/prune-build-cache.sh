#!/usr/bin/env bash
# Clears Docker's build cache after a release (owner, 17 Dec 2026, desk card
# server-tidy1), once the new containers are up and healthy.
#
#   deploy/prune-build-cache.sh            check health, then prune
#   deploy/prune-build-cache.sh --dry-run  check health, print what it would run
#
# Every `deploy/prod.sh up -d --build` leaves layers behind in the build cache
# and Docker never deletes them by itself: by 17 Dec 2026 it held 42 GB.
# `docker builder prune --all` deletes the least recently used cache first and
# stops once the cache fits in BUILD_CACHE_RESERVE (default 5GB), so the
# layers the release just built (the bun install and the app, about the size
# of one image) stay and the next build is not much slower.
#
# Nothing is pruned unless every running container of the stack is healthy
# (or has no health check) within HEALTH_WAIT_SECONDS (default 180); then it
# exits 1 and leaves the cache for the next release. The release script runs
# it after its server checks pass and only warns if it fails.
set -euo pipefail

cd "$(dirname "$0")/.."

RESERVE="${BUILD_CACHE_RESERVE:-5GB}"
WAIT="${HEALTH_WAIT_SECONDS:-180}"
dry_run=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry_run=1 ;;
    *) echo "prune-build-cache.sh: unknown argument $arg (use --dry-run)" >&2; exit 2 ;;
  esac
done

# "<service> <health>" for every running container; health is "none" without a check.
health() {
  local id
  for id in $(deploy/prod.sh ps -q); do
    docker inspect -f '{{index .Config.Labels "com.docker.compose.service"}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$id"
  done
}

waited=0
while :; do
  states="$(health)"
  if ! awk '$1 == "web" { found = 1 } END { exit !found }' <<<"$states"; then
    bad="web is not running"
  else
    bad="$(awk '$2 != "healthy" && $2 != "none" { printf "%s%s is %s", sep, $1, $2; sep = ", " }' <<<"$states")"
  fi
  [ -z "$bad" ] && break
  if [ "$waited" -ge "$WAIT" ]; then
    echo "build cache left alone: $bad after ${WAIT}s" >&2
    exit 1
  fi
  sleep 5
  waited=$((waited + 5))
done
echo "all containers healthy: $(tr '\n' ' ' <<<"$states")"

cache_size() { docker system df --format '{{.Type}} {{.Size}}' | awk '$1 == "Build" { print $3 }'; }

echo "build cache before: $(cache_size)"
if [ "$dry_run" = 1 ]; then
  echo "would run: docker builder prune --all --force --reserved-space $RESERVE"
  exit 0
fi
docker builder prune --all --force --reserved-space "$RESERVE" | tail -1
echo "build cache after: $(cache_size)"
