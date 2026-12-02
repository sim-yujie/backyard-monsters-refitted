#!/bin/bash
# mk-classic.sh <option> <picked modern take> <n...>: Classic job folders c-<option>-<n> (prompt + the picked Modern sheet).
set -e
cd "$(dirname "$0")"
o=$1; pick=$2; shift 2
case $o in
  a) map='s/#F7FEFF/#EEF4F7/g;s/#B8F4FF/#C7D9E2/g;s/#5AD8FF/#8FA9BA/g;s/#1882E0/#546F84/g;s/#112B4A/#2B3F52/g' ;;
  b) map='s/#F2FCFF/#E9F0F4/g;s/#9EE9FF/#B8CBD6/g;s/#3BBBF2/#7F98A9/g;s/#146BC4/#4B6275/g;s/#0F233B/#263747/g' ;;
  c) map='s/#FFFFFF/#F0F5F8/g;s/#A8F0FF/#C2D4DF/g;s/#47D0FF/#89A2B3/g;s/#1678DB/#506A7E/g;s/#102845/#283B4C/g' ;;
  d) map='s/#F5FEFF/#ECF2F6/g;s/#B0F2FF/#BFCFD9/g;s/#52D4F8/#869EB0/g;s/#1B7ED6/#4E6679/g;s/#122E4D/#293C4E/g' ;;
esac
for n in "$@"; do
  j=c-$o-$n; mkdir -p $j
  { cat head-classic.txt; echo; sed "$map" $o.txt; echo; cat tail.txt; } > $j/prompt.txt
  cp $pick/sheet.png $j/modern-$o.png
  echo $j
done
