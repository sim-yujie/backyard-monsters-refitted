#!/bin/sh
# capture_all.sh : the Aleph OSM captures for every candidate (OSM source only, through the network guard).
# Output: /home/yujiesim/Coding/aleph-data/captures/<name>/aleph-*/map.osm ; network log: aleph-data/network-log.jsonl
cd "$(dirname "$0")"
PY=/home/yujiesim/Coding/aleph-tool/.venv/bin/python
D=/home/yujiesim/Coding/aleph-data
cap() {  # name S W N E
  n=$1; shift
  [ -f "$D/captures/$n/done" ] && return
  mkdir -p "$D/captures/$n"
  echo "== $n $(date +%T)"
  $PY -I aleph_osm_only.py "$D/network-log.jsonl" -- capture create --bbox "$@" --sources osm --yes \
      -o "$D/captures/$n" --cache-dir "$D/cache" 2>&1 | grep -v "^\s*$" | tail -2 && touch "$D/captures/$n/done"
}
# Geofabrik serves about 70-100 KB/s here, so the small regions go first (one download at a time).

cap angkor 13.4010 103.8560 13.4240 103.8780
cap templeheaven 39.8810 116.4050 39.8835 116.4085
cap badaling 40.3520 116.0000 40.3660 116.0200
cap colosseum 41.8885 12.4895 41.8920 12.4950
cap pantheon 41.8978 12.4760 41.8994 12.4780
cap pisa 43.7215 10.3920 43.7245 10.4000
cap towerbridge 51.5040 -0.0790 51.5090 -0.0720
cap brandenburg 52.5155 13.3765 52.5170 13.3790
cap parthenon 37.9700 23.7240 37.9730 23.7295
cap himeji 34.8370 134.6905 34.8415 134.6975
cap notredame 48.8520 2.3480 48.8540 2.3520
cap stbasil 55.7515 37.6215 55.7535 37.6250
echo ALLDONE $(date +%T)
