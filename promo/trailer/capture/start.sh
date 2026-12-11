#!/bin/bash
# Starts the filming browser on the second graphics card (WSL d3d12), so the game draws on a GPU, not in software.
cd "$(dirname "$0")"
MESA_D3D12_DEFAULT_ADAPTER_NAME="${GPU:-RTX 3070}" GALLIUM_DRIVER=d3d12 LD_LIBRARY_PATH=/usr/lib/wsl/lib \
GL_ARGS="--use-angle=gl --use-gl=angle" nohup node driver.mjs > /home/yujiesim/Coding/backyard-monsters-refitted/archive/logs/trailer-driver.log 2>&1 &
