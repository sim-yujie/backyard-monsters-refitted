#!/bin/bash
# mk-classic.sh <design> <picked modern take> <n...>: Classic job folders c-<design>-<n> (prompt + the picked Modern sheet).
set -e
cd "$(dirname "$0")"
d=$1; pick=$2; shift 2
case $d in
  lance) map='s/#FFF5FC/#F4DFEC/g;s/#FF3EC8/#C968A6/g;s/#7B1FA2/#6E356B/g;s/#2C1654/#2D1B3E/g' ;;
  void)  map='s/#160726/#1E122B/g;s/#FFF0FA/#EED6E6/g;s/#E028B8/#B85A99/g;s/#5B2CE0/#54397A/g' ;;
  maw)   map='s/#FFF2FA/#F2DCE9/g;s/#FF2EB5/#C75E9B/g;s/#9418B8/#783473/g;s/#280B42/#2E1638/g' ;;
  shard) map='s/#FFFFFF/#F0DEEB/g;s/#F05AFF/#BF70B8/g;s/#6E24CC/#643A82/g;s/#22124D/#2A1E42/g;s/#FF3EC8/#C968A6/g' ;;
esac
for n in "$@"; do
  j=c-$d-$n; mkdir -p $j
  { cat head-classic.txt; echo; sed "$map" ${BODY:-$d.txt}; echo; cat tail.txt; } > $j/prompt.txt
  cp $pick/sheet.png $j/modern-$d.png
  echo $j
done
