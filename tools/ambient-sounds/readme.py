"""Write README.txt for a built set (sources, licences, files, measured loudness).

    python readme.py natural|asmr <set dir> <qa.py output file>
"""
import json
import os
import sys

which, folder, qa_file = sys.argv[1], sys.argv[2], sys.argv[3]
sources = json.load(open(os.path.join(os.path.dirname(__file__), "sources.json")))
sprites = json.load(open(os.path.join(folder, "sprites.json")))
qa = {}
for line in open(qa_file):
    row = json.loads(line)
    if "name" in row:
        qa[row["name"]] = row

INTRO = {
    "natural": """Living-yard ambient sounds, NATURAL set (NOT shipped: the owner chose the ASMR
set, 5 Dec 2026). Same file names and loudness as ../shared-asmr.""",
    "asmr": """Living-yard ambient sounds, ASMR set: THE SET THE GAME SHIPS (owner, 5 Dec 2026:
"set = ASMR only"), shared by every look; wired in web/src/game/sound/
(ambientSet.ts, ambientScene.ts, ambientSound.ts). Close-up, crisp, soft and
intimate, 3D on headphones (binaural or close stereo recordings where Freesound
has them). The Natural set (same names and loudness) is not shipped; its files
were removed, and tools/ambient-sounds/build.py rebuilds it from sources.json.""",
}[which]

BEDS = {
    "natural": {
        "rain": "steady rain (city street at night, traffic filtered out) + heavy rain in a garden",
        "drizzle": "light rural rain, soft garden drips, light rain",
        "windy": "gusts in close trees + strong wind in pines",
        "snowstorm": "real snowstorm + howling winter wind",
        "snow": "quiet snowy night (hush, snow crackle)",
        "breeze": "soft breeze in trees (Cloudy; faint air on fine days)",
        "night-summer": "crickets and katydids from five recordings, each layer resting on its own",
        "night-mild": "spring/autumn night: night air, two thin cricket layers with long rests",
        "night-winter": "near-silent winter night air",
    },
    "asmr": {
        "rain": "drops right on a yurt roof + rain on a tent + binaural rain at a window",
        "drizzle": "tiny drops on an umbrella overhead + drops on leaves + binaural drips",
        "windy": "a windy forest through a binaural dummy head",
        "snowstorm": "a storm heard from a warm room: binaural howling + a whistling window",
        "snow": "snowflakes on an umbrella overhead + a quiet snowy evening (binaural)",
        "breeze": "the calmest stretches of the binaural forest wind, softened",
        "night-summer": "crickets beside binaural mics, several close singers resting in turn",
        "night-mild": "binaural night air, two thin close cricket layers with long rests",
        "night-winter": "a quiet snowy evening, binaural, very low",
    },
}[which]

lines = [INTRO, "", """Made from REAL field recordings, all CC0 1.0 (public domain dedication,
https://creativecommons.org/publicdomain/zero/1.0/): free for any use,
commercial included, no attribution required (credited below anyway).
All from Freesound (freesound.org). Rebuild: tools/ambient-sounds/ (fetch.py,
build.py / build_asmr.py; sources.json holds the same list).

Made for hours of calm background listening (owner, 5 Dec 2026): every bed has a
slow leveller, so its short-term loudness (EBU 3 s) stays in a narrow range.

Beds (seamless loops, stereo 32 kHz, ogg 64 kbps + mp3 80 kbps; the last 6 s of
each mix cross-fade into the first). Loudness = integrated LUFS; swing = short-
term loudness range (95th - 10th percentile, like EBU LRA) / full max - min:"""]
for name, what in BEDS.items():
    r = qa.get(name)
    nums = f"{r['ogg']['seconds']:4.0f} s {r['ogg']['lufs']:6.1f} LUFS  swing {r['st_lra_lu']}/{r['st_maxmin_lu']} LU" if r else ""
    lines.append(f"  {name:13} {nums}\n                {what}")
lines.append("""
One-shot sprites (32 kHz, ogg 48 kbps + mp3 64 kbps per channel; several calls
per file, 0.6 s silence between; sprites.json = {sprite: {stereo, calls:
[[start, length] s]}}). Every call fades in and its peaks are held near its
level, so nothing arrives sharply:""")
for name, info in sprites.items():
    lines.append(f"  {name} ({len(info['calls'])} calls, {'stereo' if info['stereo'] else 'mono'})")
lines.append("\nSources (Freesound id, title, author, page) - every one CC0 1.0:")
for sid, e in sources.items():
    if which in e["set"]:
        lines.append(f"  {sid}  \"{e['title']}\" by {e['author']}\n          {e['page']}  [{e['used_in']}]")
lines.append("""
Edits: trimmed, high/low-pass filtered, level-matched, mixed, slow levelling,
light spectral noise reduction on some one-shots, peak-limited to -1 dBFS.""")
with open(os.path.join(folder, "README.txt"), "w") as f:
    f.write("\n".join(lines) + "\n")
