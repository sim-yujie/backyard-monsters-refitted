#!/usr/bin/env bash
# Installs the test browsers named, trying again when a download hangs. For
# GitHub's runners only. Run from web/.
#
# What hangs is apt fetching the system packages from Ubuntu's mirror (23 Dec
# 2026, three jobs in a day; two sat there until their job's time limit). apt
# runs as root, so it outlives `timeout`, and holds dpkg's lock against the
# next try: it is stopped first. A normal install takes one to three minutes.
set -u

# A connection that sends nothing for 20 s is dropped and asked again.
sudo tee /etc/apt/apt.conf.d/99-ci-downloads >/dev/null <<'CONF'
Acquire::Retries "3";
Acquire::http::Timeout "20";
Acquire::https::Timeout "20";
DPkg::Lock::Timeout "30";
CONF

for try in 1 2 3; do
  if timeout -k 10 300 npx playwright install --with-deps "$@"; then exit 0; fi
  echo "::warning::Installing the test browsers ($*) failed or hung, try $try of 3"
  sudo pkill -x apt-get
  sleep 3
  sudo pkill -9 -x apt-get
  sudo dpkg --configure -a
done
exit 1
