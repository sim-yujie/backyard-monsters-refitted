#!/bin/bash
# Send JS to the driver: run.sh 'return await page.title()'   or   run.sh -f file.js
if [ "$1" = "-f" ]; then curl -s --data-binary @"$2" http://127.0.0.1:9571/; else curl -s --data-binary "$1" http://127.0.0.1:9571/; fi
echo
