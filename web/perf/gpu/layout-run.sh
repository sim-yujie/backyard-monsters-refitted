#!/bin/bash
# One timed layout-check run of desktop-large: layout-run.sh <label> [extra env...]
cd "$(dirname "$0")/../.."
label=$1; shift
out=perf/gpu/out-layout; mkdir -p $out
start=$(date +%s)
env "$@" PATH="$HOME/.bun/bin:$PATH" NODE_OPTIONS=--no-webstorage LAYOUT_DB_NAME=gpu_browser_layout \
  LAYOUT_SERVER_PORT=3493 LAYOUT_CHAT_PORT=3494 LAYOUT_WEB_PORT=5493 LAYOUT_REDIS_URL=redis://localhost:6379/11 \
  LAYOUT_PROFILES=desktop-large /usr/bin/time -f "%e s wall, %U s user, %S s sys" -o $out/$label.time \
  env PULSE_SERVER=unix:/nonexistent/no-sound node node_modules/@playwright/test/cli.js test -c e2e/layout/playwright.config.ts --project webkit > $out/$label.log 2>&1
echo "$label exit $? $(cat $out/$label.time) $(grep -E 'passed|failed' $out/$label.log | tail -2 | tr '\n' ' ')"
