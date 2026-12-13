#!/usr/bin/env python3
"""Run ComfyUI's native TRELLIS.2 image-to-model graph through the HTTP API.

Usage:
  python3 run_trellis.py <input.png> <name> [--res 1024] [--faces 60000] [--seed 42] [--tex 2048] [--alpha] [--pad 1.1]

Writes workflow JSON, GLB, and conditioning preview into art3d/gobbard/raw/,
and logs timing + peak GPU 0 VRAM to art3d/gobbard/raw/runs.log.
Caller must hold blender-lock-0 and have ComfyUI listening on 127.0.0.1:8571.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
import uuid

HOST = "http://127.0.0.1:8571"
COMFY = "/home/yujiesim/opt/ComfyUI"
HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)
OUT = os.path.join(BASE, "raw")
os.makedirs(OUT, exist_ok=True)


def build(image, name, res, faces, seed, tex, alpha=False, pad=1.1):
    g = {}

    def n(i, t, **k):
        g[str(i)] = {"class_type": t, "inputs": k}

    L = lambda i, s=0: [str(i), s]
    n(122, "LoadImage", image=image)
    if alpha:
        n(194, "InvertMask", mask=L(122, 1))
        mask = L(194)
    else:
        n(193, "LoadBackgroundRemovalModel", bg_removal_name="birefnet.safetensors")
        n(192, "RemoveBackground", bg_removal_model=L(193), image=L(122))
        mask = L(192)
    n(
        312,
        "ImageCropToMask",
        images=L(122),
        masks=mask,
        width=1024,
        height=1024,
        pad_factor=pad,
        grow_mask=0,
        background="#000000",
    )
    n(302, "SaveImage", images=L(312), filename_prefix=f"gobbard/{name}-cond")
    n(15, "CLIPVisionLoader", clip_name="dino_v3_L_naf_fp32.safetensors")
    n(40, "UNETLoader", unet_name="trellis_2_int8_convrot.safetensors", weight_dtype="default")
    n(117, "VAELoader", vae_name="trellis_2_shape_vae_bf16.safetensors")
    n(118, "VAELoader", vae_name="trellis_2_texture_vae_bf16.safetensors")
    n(299, "Trellis2Conditioning", clip_vision_model=L(15), image=L(312))
    n(199, "CFGOverride", model=L(40), cfg=1, start_percent=0.667, end_percent=1)
    n(125, "RescaleCFG", model=L(199), multiplier=0.7)
    n(108, "ModelSamplingSD3", model=L(125), shift=5)
    n(279, "CFGOverride", model=L(40), cfg=1, start_percent=0.769, end_percent=1)
    n(126, "RescaleCFG", model=L(279), multiplier=0.5)

    ks = lambda i, model, src, s_, steps, cfg, sched, lat=None: n(
        i,
        "KSampler",
        model=model,
        positive=L(src, 0),
        negative=L(src, 1),
        latent_image=lat or L(src, 2),
        seed=s_,
        steps=steps,
        cfg=cfg,
        sampler_name="euler",
        scheduler=sched,
        denoise=1,
    )
    # 1. Sparse structure
    n(87, "EmptyTrellis2LatentStructure", batch_size=1)
    ks(3, L(108), 299, seed + 14, 12, 7.5, "normal", lat=L(87))
    n(119, "VaeDecodeStructureTrellis2", samples=L(3), vae=L(117), resolution="32")
    # 2. Shape at 512
    n(91, "Trellis2ShapeStage", positive=L(299, 0), negative=L(299, 1), voxel=L(119))
    ks(18, L(126), 91, seed, 20, 7.5, "normal")
    shape, cond = 18, 91
    if res > 512:
        n(
            94,
            "Trellis2UpsampleStage",
            positive=L(91, 0),
            negative=L(91, 1),
            shape_latent=L(18),
            vae=L(117),
            target_resolution=res,
        )
        ks(23, L(126), 94, seed, 12, 7.5, "simple")
        shape, cond = 23, 94
    n(92, "VaeDecodeShapeTrellis", samples=L(shape), vae=L(117))
    # 4. Texture
    n(98, "Trellis2TextureStage", positive=L(cond, 0), negative=L(cond, 1), shape_latent=L(shape))
    ks(12, L(40), 98, seed + 1, 12, 1, "normal")
    n(93, "VaeDecodeTextureTrellis", samples=L(12), vae=L(118), shape_subdivides=L(92, 1))
    # 5. Watertight remesh, decimate, unwrap, bake
    n(202, "GetMeshInfo", mesh=L(92))
    g["241"] = {
        "class_type": "RemeshMesh",
        "inputs": {
            "mesh": L(202),
            "resolution": 768 if res > 512 else 512,
            "sign_mode": "solid",
            "sign_mode.fill": 20,
            "sign_mode.qef": False,
            "band": 1,
            "project_back": 0,
            "fix_poles": False,
            "smooth_iters": 20,
            "drop_small_components": 0.01,
            "precluster_max_verts": 20000000,
        },
    }
    n(186, "DecimateMesh", mesh=L(241), target_face_count=faces, placement_mode="midpoint")
    n(238, "MeshSmoothNormals", mesh=L(186), crease_angle=180)
    n(196, "UnwrapMesh", mesh=L(238), segmenter="pec", resolution=tex, padding=1, weld_distance=0.0002)
    n(147, "BakeTextureFromVoxel", mesh=L(196), voxel_colors=L(93), reference_mesh=L(92), texture_size=tex)
    n(
        224,
        "BakeNormalMapFromMesh",
        low_poly=L(196),
        high_poly=L(241),
        resolution=tex,
        cage_distance=0.05,
        ignore_backfaces=True,
    )
    n(
        233,
        "BakeAmbientOcclusion",
        low_poly=L(196),
        high_poly=L(241),
        resolution=1024,
        samples=64,
        max_distance=0.71,
        strength=1,
        bias=0.01,
    )
    n(
        210,
        "ApplyTextureToMesh",
        mesh=L(196),
        base_color=L(147, 0),
        metallic=L(147, 1),
        roughness=L(147, 2),
        occlusion=L(233),
        normal_map=L(224),
    )
    n(260, "MeshSmoothNormals", mesh=L(210), crease_angle=180)
    n(203, "GetMeshInfo", mesh=L(260))
    n(322, "SaveGLB", mesh=L(203), filename_prefix=f"gobbard/{name}-{res}")
    n(400, "PreviewAny", source=L(202, 1))
    n(401, "PreviewAny", source=L(203, 1))
    return g


def post(path, data):
    r = urllib.request.Request(HOST + path, json.dumps(data).encode(), {"Content-Type": "application/json"})
    b = urllib.request.urlopen(r).read()
    return json.loads(b) if b.strip() else {}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("image")
    ap.add_argument("name")
    ap.add_argument("--res", type=int, default=1024)
    ap.add_argument("--faces", type=int, default=60000)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--tex", type=int, default=2048)
    ap.add_argument("--alpha", action="store_true")
    ap.add_argument("--pad", type=float, default=1.1)
    a = ap.parse_args()

    fn = f"gobbard-{a.name}.png"
    shutil.copy(a.image, f"{COMFY}/input/{fn}")
    g = build(fn, a.name, a.res, a.faces, a.seed, a.tex, a.alpha, a.pad)
    with open(os.path.join(OUT, f"workflow-{a.name}-{a.res}.json"), "w") as f:
        json.dump(g, f, indent=1)

    peak = [0]
    stop = [False]

    def watch():
        while not stop[0]:
            try:
                v = int(
                    subprocess.check_output(
                        ["nvidia-smi", "-i", "0", "--query-gpu=memory.used", "--format=csv,noheader,nounits"]
                    ).split()[0]
                )
                peak[0] = max(peak[0], v)
            except Exception:
                pass
            time.sleep(1)

    threading.Thread(target=watch, daemon=True).start()

    t0 = time.time()
    pid = post("/prompt", {"prompt": g, "client_id": uuid.uuid4().hex})["prompt_id"]
    while True:
        time.sleep(3)
        h = json.load(urllib.request.urlopen(f"{HOST}/history/{pid}"))
        if pid in h and h[pid].get("status", {}).get("completed") is not None:
            break
    dt = time.time() - t0
    stop[0] = True
    st = h[pid]["status"]
    line = (
        f"{time.strftime('%F %T')} {a.name} res={a.res} faces={a.faces} seed={a.seed} "
        f"alpha={a.alpha} status={st.get('status_str')} time={dt:.0f}s peak_vram_gpu0={peak[0]}MiB"
    )
    print(line, flush=True)
    with open(os.path.join(OUT, "runs.log"), "a") as f:
        f.write(line + "\n")
    if st.get("status_str") != "success":
        for m in st.get("messages", []):
            if m[0] == "execution_error":
                print(m[1].get("node_type"), m[1].get("exception_message"))
                print("".join(m[1].get("traceback", [])[-6:]))
        post("/free", {"unload_models": True, "free_memory": True})
        sys.exit(1)
    outs = h[pid]["outputs"]
    glb = None
    cond_img = None
    for k, v in outs.items():
        for key, items in v.items():
            for it in items if isinstance(items, list) else []:
                if isinstance(it, dict) and str(it.get("filename", "")).endswith(".glb"):
                    glb = os.path.join(COMFY, "output", it.get("subfolder", ""), it["filename"])
                if isinstance(it, dict) and str(it.get("filename", "")).endswith(".png"):
                    cond_img = os.path.join(COMFY, "output", it.get("subfolder", ""), it["filename"])
    if glb:
        dst = os.path.join(OUT, f"{a.name}.glb")
        shutil.copy(glb, dst)
        print("WROTE", dst, flush=True)
    if cond_img:
        dst_c = os.path.join(OUT, f"{a.name}-cond.png")
        shutil.copy(cond_img, dst_c)
        print("WROTE", dst_c, flush=True)
    post("/free", {"unload_models": True, "free_memory": True})


if __name__ == "__main__":
    main()
