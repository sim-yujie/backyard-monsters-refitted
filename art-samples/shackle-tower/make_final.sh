#!/bin/bash
# Rebuilds the Strangler Vine game files, the sheet and the film from the Codex paintings (no Codex call). Needs uv, ffmpeg.
# bash make_final.sh <folder for the film's frames>
cd "$(dirname "$0")" && uv run -q --no-project --with pillow,numpy,scipy sh -c "python build_game.py && python preview.py sheet && python preview.py film '$1'"
