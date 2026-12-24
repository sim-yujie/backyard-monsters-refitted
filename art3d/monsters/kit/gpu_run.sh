#!/usr/bin/env bash
set -euo pipefail
base=/home/yujiesim/Coding/backyard-monsters-refitted/blender-lock
case ${GPU-} in
    '') cards=(0 1) ;;
    0|1) cards=("$GPU") ;;
    *) echo 'GPU must be 0 or 1' >&2; exit 2 ;;
esac
(( $# )) || { echo "usage: $0 command [args...]" >&2; exit 2; }

lock=
child=
pending=0
cleanup() {
    trap '' INT TERM HUP
    if [[ -n $child ]]; then
        kill -TERM "$child" 2>/dev/null || :
        wait "$child" || :
    fi
    if [[ -n $lock ]]; then
        rmdir "$lock"
        echo "GPU $card released after $((SECONDS-start)) s" >&2
    fi
}
trap cleanup EXIT
# Defer signals across mkdir and fork until ownership and the child PID
# are recorded. A signal during wait interrupts it and runs cleanup.
interrupt() {
    pending=$1
    if [[ -n $child ]]; then kill -TERM "$child" 2>/dev/null || :; fi
}
trap 'interrupt 130' INT
trap 'interrupt 143' TERM
trap 'interrupt 129' HUP

wait_for_child() {
    local status=0
    (( pending == 0 )) || exit "$pending"
    wait "$child" || status=$?
    (( pending == 0 )) || exit "$pending"
    child=
    return "$status"
}

while :; do
    if LC_ALL=C free -g | awk '/^Mem:/ {available=$NF} END {exit !(available >= 8)}'; then
        for card in "${cards[@]}"; do
            if (trap '' INT TERM HUP; exec mkdir "$base-$card") 2>/dev/null; then
                lock=$base-$card
                start=$SECONDS
                break 2
            fi
        done
    fi
    echo 'Waiting 120 s for memory and a free GPU' >&2
    sleep 120 &
    child=$!
    wait_for_child
done
(( pending == 0 )) || exit "$pending"
CUDA_VISIBLE_DEVICES=$card MONSTER_GPU_LOCK=$lock "$@" &
child=$!
echo "GPU $card acquired" >&2
wait_for_child
