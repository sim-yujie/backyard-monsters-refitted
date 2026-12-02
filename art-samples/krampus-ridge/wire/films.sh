#!/bin/bash
# Final films and step-sheet stills for Krampus's ice spikes (krampus-ridge). Run from anywhere; one muted browser at a
# time (arena.mjs closes its own). Outputs in art-samples/krampus-ridge/out/.
cd "$(dirname "$0")/../../../web" || exit 1
A=../art-samples/krampus-ridge/wire/arena.mjs
D="KS_SETTLE=2 KS_HOOKDROP=1"
run() { echo "== $*"; env KS_SETTLE=2 KS_HOOKDROP=1 KS_SECS_FROM_SETTLE=1 "$@" 2>&1 | tail -n 1; }
# videos: desktop 1366x768 and phone 390x844, Modern spikes and Classic volley, normal and half speed
run KS_HOOKAT=-330,-150 node $A --out film-modern-desk --spikes spikes --vw 1366 --vh 768 --video 1 --secs 7 --centre 520,400
run KS_HOOKAT=-330,-150 node $A --out film-modern-desk-half --spikes spikes --vw 1366 --vh 768 --video 1 --secs 9 --slow 0.5 --centre 520,400
run KS_HOOKAT=-330,-150 node $A --out film-classic-desk --spikes spikes --look classic --vw 1366 --vh 768 --video 1 --secs 7 --centre 520,400
run KS_HOOKAT=-330,-150 node $A --out film-classic-desk-half --spikes spikes --look classic --vw 1366 --vh 768 --video 1 --secs 9 --slow 0.5 --centre 520,400
run KS_HOOKAT=-330,-150 node $A --out film-modern-phone --spikes spikes --phone 1 --video 1 --secs 7 --centre 30,520
run KS_HOOKAT=-330,-150 node $A --out film-classic-phone --spikes spikes --look classic --phone 1 --video 1 --secs 7 --centre 30,520
run KS_HOOKAT=-330,-150 node $A --out s-main --spikes spikes --video 0 --stills 48 --every 150 --slow 0.08 --secs 3 --centre 470,380
# step-sheet stills: a second direction (he shoots left), and level 4
run KS_HOOKAT=150,-250 node $A --out s-dir2 --spikes spikes --video 0 --stills 48 --every 150 --slow 0.08 --secs 3 --centre 600,420
run KS_HOOKAT=-330,-150 node $A --out s-l4 --spikes spikes --level 4 --video 0 --stills 48 --every 150 --slow 0.08 --secs 3 --centre 470,380
echo FILMS-DONE
