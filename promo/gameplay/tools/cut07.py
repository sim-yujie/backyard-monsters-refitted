"""cut07.py [b|c ...] : pass 4 (owner, 11 Dec: "use 07"), the picture re-cut to "Call to Adventure" itself.
Writes edl/cut07b.json (and cut07c.json) and renders review-desk/img/tg-cut-07b.mp4 (tg-cut-07c.mp4).

Music: archive/free-music/07-call-to-adventure-45s.mp3 (original 161.50-206.50 s, -14 LUFS), unchanged window.
07's pulse grid (tools: archive/free-music/tools + this pass's beat fit): 167.2 BPM, strong beats every 0.71785 s
(half-time pulse), anchored on the orchestra's arrival at trailer 28.999 s (original 190.50 s). Every cut sits on a pulse.
Its biggest moment: the step from the long build into full orchestra, 27.56 s (orig 189.06, +4 dB, strongest
onset in the window) landing on the downbeat 29.00 s. Korath's plume erupts on 27.56 and burns through 29.00.
No freeze frames, no slow motion: every clip plays at its filmed speed (60 fps clips frame for frame,
120 fps clips take every second frame). Shortest shot: 2 pulses (1.436 s).
"""
import json, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = "/home/yujiesim/Coding/backyard-monsters-refitted"
PY = ROOT + "/archive/trailer-music/ace-step/.venv/bin/python"
MUSIC = ROOT + "/archive/free-music/07-call-to-adventure-45s.mp3"
CREDIT = ('Music: "Call to Adventure" Kevin MacLeod (incompetech.com) Licensed under Creative Commons: '
          'By Attribution 4.0 https://creativecommons.org/licenses/by/4.0/')
P, A = 0.71785, 28.999  # pulse length, anchor (trailer s)
pulse = lambda k: A + k * P
X = 0.25  # timelapse cross-fade


def seg(clip, src, dur, z, cx, cy, sfx=1.0, note="", **kw):
    return {"clip": clip, "src": src, "dur": round(dur, 4), "z": z, "cx": cx, "cy": cy, "sfx": sfx, "note": note, **kw}


def build(variant):
    S = []
    # 0.00-5.31 HOOK: one continuous wide take of the full yard under attack from four sides (game zoom 1.0), slow push.
    S.append(seg("hook5", 1.0, pulse(-33), 1.18, 0.5, 0.5, 2.2, "hook: the whole yard under attack, slow push",
                 punch=[0.0, round(pulse(-33), 3), 1.42]))
    # 5.31-10.34 BUILD: four stages from one camera pulling back as the yard grows; 0.25 s dissolves.
    tl = (pulse(-26) - pulse(-33) + 3 * X) / 4
    for i, c in enumerate(["tlb1", "tlb3", "tlb5", "tlb7"]):
        S.append(seg(c, 0.0, tl, 1.04, 0.52, 0.5, 0, f"timelapse {c}", **({"xf_in": X} if i else {})))
    S.append(seg("planner1", 0.2, pulse(-23) - pulse(-26), 1.0, 0.5, 0.5, 0.5, "Yard Planner: drag, then Blueprint"))
    S.append(seg("baiterui1", 0.15, 2 * P, 1.45, 0.5, 0.47, 0.6, "Baiter test window"))
    S.append(seg("raid2", 0.35, 2 * P, 1.45, 0.45, 0.42, 1.0, "test raiders land (D.A.V.E.s)"))
    if variant == "b":
        # 15.36-21.82 EMPIRE: yardtester's real attack on a Dreadnaut camp, then the map: start on that camp's cell (now his
        # outpost, cyan border, joined to his empire) and pull out over the crowded map until the fog of war rings it.
        S.append(seg("camp2", 1.0, 2 * P, 1.3, 0.4, 0.48, 1.0, "real attack on a Dreadnaut camp (map takeover target)"))
        S.append(seg("emp3", 0.4, pulse(-10) - pulse(-17), 1.0, 0.5, 0.5, 0, "map: the taken camp -> pull out over hundreds of outposts to the fog"))
    else:
        S.append(seg("emp2", 0.3, 4 * P, 1.0, 0.5, 0.5, 0, "map: glide off the fog of war over the crowded map"))
        S.append(seg("camp2", 1.0, 2 * P, 1.3, 0.4, 0.48, 1.0, "real attack on a Dreadnaut camp"))
        S.append(seg("emp3", 2.37, 3 * P, 1.0, 0.5, 0.5, 0, "map: the empire, pulled out to the fog ring"))
    S.append(seg("cage2", 0.35, 3 * P, 2.0, 0.5, 0.74, 0.6, "Champion Cage modes"))
    # 23.97-26.85 the wide raid: Gorgo lands with Chest Pound (ring at 24.2), the wave hits the west walls.
    S.append(seg("raid5", 0.70, 4 * P, 1.3, 0.36, 0.45, 1.0, "wide raid: Gorgo's Chest Pound ring, the charge",
                 punch=[0.0, round(4 * P, 3), 1.5], pan=[0.38, 0.43]))
    # 26.85-29.72 Korath fights the yard's Fomor, then INFERNO PLUME on 27.56 (07's arrival), the next burst on 29.0.
    S.append(seg("korath3", 2.83, 4 * P, 1.45, 0.42, 0.55, 1.4, "KORATH: fight, plume erupts on 27.56, burns through 29.0",
                 punch=[0.6, 1.2, 1.62]))
    S.append(seg("gorgo4", 3.3, 2 * P, 1.45, 0.6, 0.42, 1.2, "GORGO GROUND SLAM"))
    S.append(seg("korathF1", 4.55, 2 * P, 1.4, 0.58, 0.47, 1.2, "KORATH FISTS OF DOOM",
                 cutout=[[4.979, 5.038], [5.279, 5.304]]))  # the game stalled ~4 frames as the quake hit (frame check)
    S.append(seg("drull8", 16.04, 2 * P, 1.8, 0.53, 0.55, 1.2, "DRULL TWIN BITE (bite at +0.29 s)",
                 cutout=[[16.709, 16.725]]))
    S.append(seg("fomor2", 0.85, 4 * P, 1.4, 0.6, 0.37, 1.0, "FOMOR ACID SPIT (+0.27 s), then HEALING MIST + BUBBLE (+2.27 s)",
                 pan=[0.54, 0.42]))
    S.append(seg("raid2", 5.0, 2 * P, 1.35, 0.4, 0.45, 1.0, "the big blast"))
    t = sum(s["dur"] - s.get("xf_in", 0) for s in S)
    S.append(seg("endpan", 0.5, round(45.0 - t, 4), 1.25, 0.58, 0.58, 0, "end card yard",
                 grade="eq=brightness=-0.07:saturation=0.9,gblur=sigma=2"))
    cap = [{"text": "Plan Your Yard", "at": round(pulse(-26) + 0.08, 3), "dur": 2.0},
           {"text": "Test Your Defenses", "at": round(pulse(-23) + 0.08, 3), "dur": 2.75}]
    if variant == "b":
        cap.append({"text": "Build Your Empire", "at": round(pulse(-17) + 0.3, 3), "dur": 4.6})
    else:
        cap.append({"text": "Build Your Empire", "at": round(pulse(-19) + 0.1, 3), "dur": 2.75})
    cap.append({"text": "Attack or Defend", "at": round(pulse(-10) + 0.08, 3), "dur": 2.0})
    cap.append({"endcard": ["Backyard Monsters Revamped", "Play Free in Your Browser Now", "bymrevamped.com"],
                "at": 38.45, "dur": 6.55, "fade": 0.3})
    cap.append({"credit": CREDIT, "at": 42.0, "dur": 3.0, "fade": 0.3})
    return {"segments": S, "sfx_db": -3, "max_per_100ms": 5, "master_db": -3.0,
            "music_gain": [[0, round(pulse(-33), 3), -4], [38.0, 45.0, 0]],
            "beds": [["birds", 38.3, 6.7, 2, 0.8], ["breeze", 38.3, 6.7, -3, 0.8]],
            "callouts": cap, "music": {"file": os.path.basename(MUSIC), "offset": 161.5}}


for v in [a for a in sys.argv[1:] if not a.startswith("--")] or ["b"]:
    edl = build(v)
    p = os.path.join(HERE, "..", "edl", f"cut07{v}.json")
    json.dump(edl, open(p, "w"), indent=1)
    t = 0
    for s in edl["segments"]:
        t += s["dur"] - s.get("xf_in", 0)
    print(v, "total", round(t, 3), "shortest", min(s["dur"] for s in edl["segments"]))
    if "--dry" not in sys.argv:
        subprocess.run([PY, os.path.join(HERE, "edit.py"), p, MUSIC, ROOT + f"/review-desk/img/tg-cut-07{v}.mp4", f"c07{v}"], check=True)
