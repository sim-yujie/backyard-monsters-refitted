#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
# Keep using the same private keys and database across chats and checkouts.
previous=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' bymr-mr3-trial-db-1 2>/dev/null || true)
runtime=${MR3_RUNTIME:-${previous:-${XDG_CACHE_HOME:-"$HOME/.cache"}/bymr-mr3/vanilla}}
if [[ -n $previous && ( "$runtime" != "$previous" || ! -f "$runtime/.env" ) ]]; then
  echo "An existing trial uses $previous. Restore its .env before starting." >&2
  exit 1
fi
export MR3_ART="$root/server/public"
if [[ ${1:-} == "stop" ]]; then
  docker compose -p bymr-mr3-trial -f "$runtime/compose.yaml" stop
  exit
fi
python3 "$here/prepare.py" "$runtime"
cd "$runtime"
docker compose run --rm game bun init.ts
docker compose run --rm game bun seed-trial.ts
docker compose up -d game web
docker compose restart web
for attempt in {1..30}; do
  if curl -fsS http://localhost:5303/connection >/dev/null 2>&1; then break; fi
  sleep 1
done
curl -fsS http://localhost:5303/connection >/dev/null
# A fresh GAME login invalidates a live player. Only log in if placement is needed.
placed=$(docker compose exec -T db psql -U trial -d vanilla_mr3 -Atc "select count(*) from bym.save where type='main' and mapversion=3 and name in ('Scout','Lookout')")
if [[ "$placed" != 2 ]]; then docker compose exec -T game bun place.ts; fi
if [[ ${1:-} == "server-only" ]]; then exit; fi
cd "$root/web"
echo 'Open http://localhost:5304/?mr3=1 for the separate MR3 yard.'
VITE_VANILLA_MR3=1 exec npm run dev -- --host localhost --port 5304 --strictPort
