Living-yard ambient sounds, ASMR set: THE SET THE GAME SHIPS (owner, 5 Dec 2026:
"set = ASMR only"), shared by every look; wired in web/src/game/sound/
(ambientSet.ts, ambientScene.ts, ambientSound.ts). Close-up, crisp, soft and
intimate, 3D on headphones (binaural or close stereo recordings where Freesound
has them). The Natural set (same names and loudness) is not shipped; its files
were removed, and tools/ambient-sounds/build.py rebuilds it from sources.json.

Made from REAL field recordings, all CC0 1.0 (public domain dedication,
https://creativecommons.org/publicdomain/zero/1.0/): free for any use,
commercial included, no attribution required (credited below anyway).
All from Freesound (freesound.org). Rebuild: tools/ambient-sounds/ (fetch.py,
build.py / build_asmr.py; sources.json holds the same list).

Made for hours of calm background listening (owner, 5 Dec 2026): every bed has a
slow leveller, so its short-term loudness (EBU 3 s) stays in a narrow range.

Beds (seamless loops, stereo 32 kHz, ogg 64 kbps + mp3 80 kbps; the last 6 s of
each mix cross-fade into the first). Loudness = integrated LUFS; swing = short-
term loudness range (95th - 10th percentile, like EBU LRA) / full max - min:
  rain           120 s  -24.2 LUFS  swing 1.8/2.7 LU
                drops right on a yurt roof + rain on a tent + binaural rain at a window
  drizzle        100 s  -29.1 LUFS  swing 1.0/2.2 LU
                tiny drops on an umbrella overhead + drops on leaves + binaural drips
  windy          120 s  -26.7 LUFS  swing 1.4/2.3 LU
                a windy forest through a binaural dummy head
  snowstorm      110 s  -24.1 LUFS  swing 2.4/5.2 LU
                a storm heard from a warm room: binaural howling + a whistling window
  snow            90 s  -38.1 LUFS  swing 1.5/2.2 LU
                snowflakes on an umbrella overhead + a quiet snowy evening (binaural)
  breeze         110 s  -35.9 LUFS  swing 1.2/1.7 LU
                the calmest stretches of the binaural forest wind, softened
  night-summer   120 s  -29.2 LUFS  swing 1.7/2.7 LU
                crickets beside binaural mics, several close singers resting in turn
  night-mild     120 s  -35.2 LUFS  swing 1.9/2.6 LU
                binaural night air, two thin close cricket layers with long rests
  night-winter    90 s  -42.1 LUFS  swing 1.7/3.2 LU
                a quiet snowy evening, binaural, very low

One-shot sprites (32 kHz, ogg 48 kbps + mp3 64 kbps per channel; several calls
per file, 0.6 s silence between; sprites.json = {sprite: {stereo, calls:
[[start, length] s]}}). Every call fades in and its peaks are held near its
level, so nothing arrives sharply:
  birds (16 calls, stereo)
  owl (6 calls, mono)
  frog (9 calls, mono)
  insects (6 calls, mono)

Sources (Freesound id, title, author, page) - every one CC0 1.0:
  754256  "Winter Snowstorm Ambience" by HECKFRICKER
          https://freesound.org/people/HECKFRICKER/sounds/754256/  [snowstorm beds (natural; soft bed under the ASMR storm)]
  465697  "Owl Hoot" by Breviceps
          https://freesound.org/people/Breviceps/sounds/465697/  [owl one-shots]
  398734  "owl.wav" by Anthousai
          https://freesound.org/people/Anthousai/sounds/398734/  [owl one-shots]
  688869  "Tawny owl.wav" by Elanor1995
          https://freesound.org/people/Elanor1995/sounds/688869/  [owl one-shots]
  745208  "Tawny owl hooting" by Patrick_Corra
          https://freesound.org/people/Patrick_Corra/sounds/745208/  [owl one-shots]
  558396  "owl_hooting_000102_0145S3 002-070 000-002 068-074.wav" by Gerent
          https://freesound.org/people/Gerent/sounds/558396/  [owl one-shots]
  527846  "frog Croaks.wav" by D.jones
          https://freesound.org/people/D.jones/sounds/527846/  [frog one-shots]
  532235  "Frog Croaking (UK Common Frog)" by shaunhillyard
          https://freesound.org/people/shaunhillyard/sounds/532235/  [frog one-shots]
  535066  "Frogs" by derjuli
          https://freesound.org/people/derjuli/sounds/535066/  [frog one-shots]
  401939  "Grasshopper" by straget
          https://freesound.org/people/straget/sounds/401939/  [insects one-shots]
  272169  "Cicadas " by dethrok
          https://freesound.org/people/dethrok/sounds/272169/  [insects one-shots]
  20064  "Cicadas euroblues.wav" by euroblues
          https://freesound.org/people/euroblues/sounds/20064/  [insects one-shots]
  198277  "Grasshoppers" by miklovan
          https://freesound.org/people/miklovan/sounds/198277/  [insects one-shots]
  736845  "drops rain close-up on yurt" by bruno.auzet
          https://freesound.org/people/bruno.auzet/sounds/736845/  [ASMR rain bed (drops on a yurt roof, close-up)]
  251233  "In the Tent - Rain" by pulswelle
          https://freesound.org/people/pulswelle/sounds/251233/  [ASMR rain bed (rain on a tent)]
  393535  "Rain and Rain Drops ( Binaural Audio) Headphones recommended)" by FreeToUseSounds
          https://freesound.org/people/FreeToUseSounds/sounds/393535/  [ASMR rain bed (binaural, open window)]
  274765  "tiny raindrops under an umbrella" by launemax
          https://freesound.org/people/launemax/sounds/274765/  [ASMR drizzle bed (tiny drops on an umbrella)]
  658836  "Droplets hitting leaves" by mariannadeoliveira
          https://freesound.org/people/mariannadeoliveira/sounds/658836/  [ASMR drizzle bed (drops on leaves)]
  204472  "teufelsberg_tropfen1.wav" by nikitralala
          https://freesound.org/people/nikitralala/sounds/204472/  [ASMR drizzle bed (binaural drips, empty building)]
  394031  "Forest Winds.wav" by Wildhorsemann
          https://freesound.org/people/Wildhorsemann/sounds/394031/  [ASMR windy + breeze beds (binaural dummy head, forest)]
  30444  "wind2.wav" by moxobna
          https://freesound.org/people/moxobna/sounds/30444/  [ASMR snowstorm bed (binaural, howling wind from indoors)]
  331527  "Wind Howling thru window crack.mp3" by DAVESTALKER
          https://freesound.org/people/DAVESTALKER/sounds/331527/  [ASMR snowstorm bed (wind at a window crack)]
  699234  "Snow under an umbrella.wav" by clement.bernardeau
          https://freesound.org/people/clement.bernardeau/sounds/699234/  [ASMR snow bed (binaural, snow on an umbrella)]
  335732  "Snowy day, ambience" by cabled_mess
          https://freesound.org/people/cabled_mess/sounds/335732/  [ASMR snow + winter-night beds (binaural snowy evening)]
  319372  "Cricket on Summer Night (binaural)" by hargissssound
          https://freesound.org/people/hargissssound/sounds/319372/  [ASMR summer + spring/autumn night beds (binaural nearby cricket)]
  319030  "Crickets-binaural recording.wav" by jperello
          https://freesound.org/people/jperello/sounds/319030/  [ASMR summer night bed (binaural dummy head, crickets 1-2 m)]
  399865  "20170816 binaural: Denver Botanic Gardens eveningtime insects" by chromakei
          https://freesound.org/people/chromakei/sounds/399865/  [ASMR summer night bed (binaural evening insects)]
  479041  "Crickets during the night, close to the beach in Mexico" by felix.blume
          https://freesound.org/people/felix.blume/sounds/479041/  [ASMR summer night bed (binaural crickets)]
  319371  "Crickets on Summer Night (binaural)" by hargissssound
          https://freesound.org/people/hargissssound/sounds/319371/  [ASMR summer + spring/autumn night beds (binaural crickets)]
  245992  "night rural ambient" by eguaus
          https://freesound.org/people/eguaus/sounds/245992/  [ASMR spring/autumn night bed (binaural rural night)]
  468449  "Binaural Birds LOOP 1.wav" by maarten91
          https://freesound.org/people/maarten91/sounds/468449/  [ASMR birds one-shots (binaural)]

Edits: trimmed, high/low-pass filtered, level-matched, mixed, slow levelling,
light spectral noise reduction on some one-shots, peak-limited to -1 dBFS.
