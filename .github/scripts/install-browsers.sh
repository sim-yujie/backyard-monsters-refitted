#!/usr/bin/env bash
# Installs the test browsers named, trying again when the download hangs.
# A hung download used every minute of a job twice on 23 Dec 2026; a normal
# install takes one to three. Run from web/.
set -u
for try in 1 2 3; do
  if timeout -k 10 360 npx playwright install --with-deps "$@"; then exit 0; fi
  echo "::warning::Installing the test browsers ($*) failed or hung, try $try of 3"
  sleep 5
done
exit 1
