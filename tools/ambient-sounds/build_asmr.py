"""Build the ASMR set of the living yard's sounds: close-up, crisp, soft and intimate, 3D on headphones.

    python build_asmr.py <cache dir> <out dir>        (e.g. .../ambient/shared-asmr)

Same file names, kinds and loudness as the Natural set (build.py), so the game can
switch sets by folder (a per-set switch, Natural / ASMR). Sources are binaural or
close stereo CC0 recordings where Freesound has them (sources.json, set "asmr"):
rain on a yurt roof, a tent, an umbrella and leaves, drops in an empty building,
wind in a forest through a dummy head, a storm heard from indoors, snow on an
umbrella, crickets beside binaural microphones, binaural birds. The owl, frog and
insect calls are the Natural set's (soft, mono, placed by the game's panning).

The owner's use (5 Dec): calm background for hours of work or study, so the same
slow leveller (steady loudness) and soft, faded-in one-shots as the Natural set.
"""
import json
import os
import sys

import numpy as np

import build
from build import bed, chain, night_and_insect_calls, one_shot, sprite, take


def main():
    L = {}
    # ── Rain: drops right on a yurt roof (mics touching it) + rain on a tent + binaural rain at an open window.
    yurt = take(736845, [(100, 226)], hp=150)
    tent = take(251233, [(20, 146)], hp=150)
    window = take(393535, [(20, 150)], hp=200)  # before the wind bumps from 165 s
    L["rain"] = bed("rain", 120, [(yurt, 0, (0.75, 1.0, 14, 0)), (tent, -5, (0.4, 1.0, 12, 0)),
                                  (window, -8, (0.4, 1.0, 16, 0))], -24, seed=102)

    # ── Drizzle: tiny drops on an umbrella overhead + drops on leaves + drips in an empty building (binaural).
    brolly = take(274765, [(0, 106)], hp=200)  # before a rustle at 110 s
    leaves = take(658836, [(0, 78)], hp=250)  # before a bump at 80 s
    drips = take(204472, [(2, 148)], hp=250)
    L["drizzle"] = bed("drizzle", 100, [(brolly, 0, (0.7, 1.0, 12, 0)), (leaves, -1, (0.4, 1.0, 10, 0), 10.0),
                                        (drips, -6, (0.4, 1.0, 14, 0))], -29, seed=103)

    # ── Windy: a windy forest through a binaural dummy head (two different stretches of the 10-min recording).
    a = take(394031, [(150, 280)], hp=100)
    b = take(394031, [(400, 530)], hp=100)
    L["windy"] = bed("windy", 120, [(a, 0, (0.6, 1.0, 15, 0)), (b, -4, (0.3, 1.0, 18, 0))], -27, seed=104)

    # ── Snowstorm, heard from a warm room: binaural howling wind indoors + wind whistling at a window crack,
    # over a soft snowstorm bed.
    howl = chain([take(30444, [(0, 72)], hp=120), take(331527, [(1, 40)], hp=150)], 3.0)
    storm = take(754256, [(3, 123)], hp=200, lp=6000)
    L["snowstorm"] = bed("snowstorm", 110, [(howl, 0, (0.7, 1.0, 14, 0)), (storm, -9, (0.6, 1.0, 13, 0))],
                         -24, seed=105)

    # ── Snow: snowflakes landing on an umbrella overhead (binaural) + a quiet snowy evening (binaural).
    flakes = take(699234, [(0, 46)], hp=250)
    evening = take(335732, [(5, 101)], hp=400)  # above its distant hum
    L["snow"] = bed("snow", 90, [(evening, 0, (0.7, 1.0, 15, 0)), (flakes, -2, (0.5, 1.0, 10, 0), 20.0)],
                    -38, seed=106)

    # ── Breeze: the calmest stretches of the binaural forest wind, softened.
    br = chain([take(394031, [(0, 60)], hp=120, lp=8000), take(394031, [(540, 600)], hp=120, lp=8000)], 3.0)
    L["breeze"] = bed("breeze", 110, [(br, 0, (0.6, 1.0, 12, 0))], -36, seed=107)

    # ── Summer night: crickets right beside binaural mics. Base: a nearby cricket and the night around it;
    # other close singers (insects only) swell and rest on their own.
    base = take(319372, [(0, 130)], hp=300)
    near = take(319030, [(0, 68)], hp=1800)
    garden = take(399865, [(0, 120)], hp=1800)
    beach = take(479041, [(100, 230)], hp=1800)  # high-passed: the distant surf goes, the crickets stay
    duo = take(319371, [(0, 72)], hp=1800)
    L["night-summer"] = bed("night-summer", 120, [(base, 0, (0.55, 1.0, 14, 0)), (near, -8, (0.0, 1.0, 12, 0.3), 30.0),
                                                  (garden, -6, (0.0, 1.0, 15, 0.3)), (beach, -9, (0.0, 1.0, 16, 0.3)),
                                                  (duo, -6, (0.0, 1.0, 13, 0.3), 50.0)], -29, seed=108)

    # ── Spring / autumn night: the binaural night air runs on; two thin close cricket layers come and go.
    air = take(319372, [(56, 186)], hp=200, lp=1500)
    one = take(319371, [(0, 72)], hp=1800)
    rural = take(245992, [(0, 52)], hp=1800)
    L["night-mild"] = bed("night-mild", 120, [(air, -1, (0.7, 1.0, 15, 0)), (one, 0, (0.0, 1.0, 13, 0.35), 10.0),
                                              (rural, -3, (0.0, 1.0, 15, 0.4), 70.0)], -35, seed=109)

    # ── Winter night: a quiet snowy evening, binaural, softened and very low.
    still = take(335732, [(60, 160)], hp=400, lp=5000)
    L["night-winter"] = bed("night-winter", 90, [(still, 0, (0.6, 1.0, 14, 0))], -42, seed=110)

    sprites = {}
    # ── Birds: binaural phrases from a wood (stereo, kept as recorded: the 3D image is the point). 4 dB under
    # the Natural birds: close and bright, they stood out more over the soft binaural breeze.
    spans = [(0.1, 2.1), (2.2, 5.3), (5.7, 8.5), (30.5, 32.2), (39.5, 41.4), (48.7, 51.2), (55.7, 57.6), (65.0, 67.1),
             (78.1, 80.0), (81.2, 83.9), (100.6, 102.2), (109.9, 112.1), (119.7, 121.9), (141.2, 143.8),
             (177.6, 179.6), (190.2, 192.6)]
    sprites["birds"] = sprite("birds", [one_shot(468449, a, b, hp=1500, clean=1.5, channels=2, target=-28) for a, b in spans])
    for name, clips in night_and_insect_calls().items():
        sprites[name] = sprite(name, clips)
    with open(os.path.join(build.OUT, "sprites.json"), "w") as f:
        json.dump(sprites, f, indent=1)
    for name, x in L.items():
        print(f"{name:13} {len(x) / build.SR:6.1f}s  {build.lufs(x):6.1f} LUFS")


if __name__ == "__main__":
    build.setup(sys.argv[1], sys.argv[2])
    main()
