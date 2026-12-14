#!/bin/sh
# osmapi_fetch.sh NAME S W N E : the same OpenStreetMap data as Aleph's map.osm (every node/way/relation in a small box,
# ODbL, "© OpenStreetMap contributors"), from the OpenStreetMap API's map call, for candidates whose Geofabrik region is
# too big to download here in time (Geofabrik serves ~70 KB/s and one connection per IP; the public Overpass servers
# were full on 12 Dec). One light request per landmark. Output: /home/yujiesim/Coding/aleph-data/osmapi/NAME.osm
n=$1; s=$2; w=$3; no=$4; e=$5
mkdir -p /home/yujiesim/Coding/aleph-data/osmapi
curl -s -A "bymr-landmarks/0.1" -o /home/yujiesim/Coding/aleph-data/osmapi/$n.osm \
  "https://api.openstreetmap.org/api/0.6/map?bbox=$w,$s,$e,$no"
echo "$n $(stat -c %s /home/yujiesim/Coding/aleph-data/osmapi/$n.osm) bytes"
sleep 2
