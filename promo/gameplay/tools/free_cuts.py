"""free_cuts.py <base-edl.json> [NN ...] : one cut per free track (owner, 11 Dec: "Use the free soundtracks").
Each track's 45 s cut (archive/free-music/NN-*-45s.mp3, already lined up so its biggest hit lands on 29.0 s) goes under the
same picture; CC BY tracks get their credit line, small, on the last 3 s of the end card. Writes edl/free-NN.json and
review-desk/img/tg-cut-free-NN.mp4. Segments are rendered once, in raw/edit-work/free."""
import json, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = "/home/yujiesim/Coding/backyard-monsters-refitted"
FM = ROOT + "/archive/free-music/"
OUT = ROOT + "/review-desk/img/"
PY = ROOT + "/archive/trailer-music/ace-step/.venv/bin/python"
RAWM = os.path.join(HERE, "..", "raw", "music")
# NN: (music file, offset in the original (s), credit line or None). Credit text exactly as in archive/free-music/README.md.
TRACKS = {
    "01": (FM + "01-music-box-monster-45s.mp3", 11.05,
           '"Music Box Monster" by FoxSynergy (opengameart.org/content/music-box-monster), licensed under CC BY 3.0 (creativecommons.org/licenses/by/3.0/). Edited (cut and level-matched).'),
    "02": (FM + "02-school-of-quirks-45s.mp3", 50.10,
           '"School of Quirks" by Zander Noriega (opengameart.org/content/school-of-quirks), licensed under CC BY 3.0 (creativecommons.org/licenses/by/3.0/). Edited.'),
    "03": (FM + "03-comical-45s.mp3", 26.55, None),
    # 04: the README cut put its hit at 28.75 s; recut 0.25 s earlier (archive/free-music/tools/cut.py original 60.20 out) so it lands on 29.0.
    "04": (os.path.join(RAWM, "04-kidding-around-45s-t60.20.mp3"), 60.20, None),
    "05": (FM + "05-jumping-jamboree-45s.mp3", 113.55,
           '"Jumping Jamboree" by tcarisland (opengameart.org/content/jumping-jamboree), licensed under CC BY 4.0 (creativecommons.org/licenses/by/4.0/). Edited.'),
    "06": (FM + "06-sergios-magic-dustbin-45s.mp3", 77.65,
           '"Sergio\'s Magic Dustbin" Kevin MacLeod (incompetech.com) Licensed under Creative Commons: By Attribution 4.0 https://creativecommons.org/licenses/by/4.0/'),
    "07": (FM + "07-call-to-adventure-45s.mp3", 161.50,
           '"Call to Adventure" Kevin MacLeod (incompetech.com) Licensed under Creative Commons: By Attribution 4.0 https://creativecommons.org/licenses/by/4.0/'),
}
base = json.load(open(sys.argv[1]))
which = sys.argv[2:] or sorted(TRACKS)
for nn in which:
    music, off, credit = TRACKS[nn]
    edl = json.loads(json.dumps(base))
    if credit:
        edl["callouts"].append({"credit": "Music: " + credit, "at": 42.0, "dur": 3.0, "fade": 0.3})
    edl["music"] = {"file": os.path.basename(music), "offset": off}
    p = os.path.join(HERE, "..", "edl", f"free-{nn}.json")
    json.dump(edl, open(p, "w"), indent=1)
    subprocess.run([PY, os.path.join(HERE, "edit.py"), p, music, OUT + f"tg-cut-free-{nn}.mp4", "free"], check=True)
