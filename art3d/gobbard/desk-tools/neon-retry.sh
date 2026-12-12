#!/bin/bash
# Retry neon run every 15 min until its quota is back; exit when a turn is running (or ends without a quota message).
RUN=gobbard-3d-neon-r1
MSG="The quota should be back. Start the task in the contract now, from step 1 of the Method. Work through it fully; when this turn's budget runs low, update art3d/gobbard/NOTES.md (State of play at the top) so you can continue in the next turn."
while true; do
  echo "$(date +%T) try followup"
  foreman followup "$RUN" "$MSG" --budget 240m >/dev/null 2>&1 || echo "$(date +%T) followup refused"
  for i in $(seq 1 18); do
    sleep 10
    st=$(foreman status "$RUN" --json 2>/dev/null | python3 -c 'import sys,json;d=json.load(sys.stdin)["digests"][0];print(d["state"],d["turn"],d["tokens"]["input"])')
    state=${st%% *}
    if [ "$state" != "running" ] && [ "$state" != "starting" ]; then break; fi
  done
  echo "$(date +%T) status: $st"
  if foreman result "$RUN" 2>/dev/null | grep -q "quota reached"; then
    if [ "$state" = "running" ] || [ "$state" = "starting" ]; then echo "RUNNING"; exit 0; fi
    echo "$(date +%T) still quota; sleep 15m"; sleep 900; continue
  fi
  echo "STARTED/ENDED: $st"; exit 0
done
