#!/bin/bash
# Rebuilds round 2's cut-outs and sheet from the Codex paintings (no Codex call). Needs uv.
cd "$(dirname "$0")" && uv run -q --no-project --with pillow,numpy,scipy sh -c "python cut_r2.py && python sheet_r2.py"
