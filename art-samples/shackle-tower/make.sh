#!/bin/bash
# Rebuilds the cut-outs and the owner's sheet from the Codex paintings (no Codex call). Needs uv.
cd "$(dirname "$0")" && uv run -q --no-project --with pillow,numpy,scipy sh -c "python cut.py && python sheet.py"
