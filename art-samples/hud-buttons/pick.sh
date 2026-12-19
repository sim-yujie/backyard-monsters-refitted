#!/bin/bash
# Use one take's buttons as the style's sample: bash pick.sh a-banner t1 [modern|classic]
st="$1"; t="$2"; looks="${3:-modern classic}"
for look in $looks; do mkdir -p "$st/$look"; for n in map build more; do cp "$st/$t/out/$look-$n@2x.png" "$st/$look/$n@2x.png"; done; done
echo "$st <- $t ($looks)"
