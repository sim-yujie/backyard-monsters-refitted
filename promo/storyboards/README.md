# Three ways back to Backyard Monsters

Three alternative 44-second website trailers for **Backyard Monsters Revamped**. Each is a complete story; choose one for production. All painted frames are **storyboard sketches, not game shots**. This delivery contains descriptions only.

## Do trailers still use words?

Yes—words still belong in trailers when they give the viewer a reason to play.
Cinematic reveals often let pictures and music speak, with no text beyond the logo.
Gameplay, mobile and strategy trailers use a few short lines, a logo and a call to action.
Revival trailers connect a recognisable old memory to a fresh reason to return.
Launch trailers also use review quotes to build confidence.
Repeated one-word slams look dated and interrupt the game instead of selling its appeal.
These boards use occasional invitations and challenges over a playable story, with no voice-over needed.
Each uses one line at a time, normally 3–5 words readable within two seconds, then a title and a four-second free-browser invitation.

## The alternatives

| Board | One-line idea | Leads with |
| --- | --- | --- |
| [A — Still your little world](board-a-little-world.md) | A remembered yard becomes a place you want to spend time in again. | Modern buildings, living main yard, Daydream, phone browser play |
| [B — One more try](board-b-one-more-try.md) | Drull finds the weak spot; you redesign it and demand a rematch. | Twin Bite in free Baiter tests, Yard Planner |
| [C — The next hill](board-c-next-hill.md) | Your old instinct to protect a patch of grass grows into a shared frontier. | Painted Map Room 2, meaningful land, outpost takeover, alliances |
| [D — Comeback](board-d-comeback.md) | Your old yard wakes up after years away. | 45 s fixed cue: neglected Classic yard, Modern recovery, defence barrage, monster lunch gag |

## One musical spine

Commission or source **one complete 44-second instrumental cue**, working title “Back through the gate”: **120 BPM, 4/4, F major**, affectionate and mischievous, becoming adventurous. No vocals. This same cue can serve each alternative unchanged; these are three possible edits, not three sections to combine.

Marimba carries an original two-bar motif; pizzicato strings and clarinet answer it. Bassoon/tuba supply a springy bass, with woodblock, shaker, soft kick and a small tom ensemble. Add low strings for the build, then open strings and fuller percussion for the release. Avoid a sombre orchestra, trailer braams or a genre change. Do not copy the original game's melody without a separate rights decision.

| Section | Time | Bars (inclusive) | Arrangement / edit anchors |
| --- | --- | --- | --- |
| Intro | 0–8 s | 1–4: 4 bars | Bare motif, then clarinet pickup at 4 s; small woodblock accents at 3 and 6 s accommodate B. |
| Build | 8–16 s | 5–8: 4 bars | Pizzicato pulse and bass enter at 8; rising strings at 12; breath before 16. |
| Drop / release | 16–36 s | 9–18: 10 bars | Full ensemble at 16; accents at 18, 20, 22, 24, 28 and 32; no tempo or key change. |
| Outro | 36–44 s | 19–22: 4 bars | Motif returns at 36; warm tonic at 40, sustain through the address, natural release at 44. |

Every bar lasts 2 s; every beat lasts 0.5 s. Board tables use `b9.1` for bar 9, beat 1. Cuts on odd seconds fall on beat 3. Accents mark edit targets, not promises that an ability fires to music: record long takes and choose the real action that fits.

A lets the release accompany sunlight and a breathing yard; B makes it the player's decision to rebuild; C makes it the expedition reaching battle. The same musical journey supports three different emotional arcs. Game sound effects may punctuate it quietly; no second song, musical stinger, or automatic gameplay music is mixed in. The score continues over Daydream footage as an editorial soundtrack even though Daydream itself stops music.

### Measurements and cheaper fallback

Measured the three files in `server/public/assets/sounds/music/`. NumPy, SciPy and librosa are unavailable, so analysis used Python's standard library: ffmpeg decoded mono 8 kHz float samples into memory; positive log changes in RMS first-difference energy formed an onset envelope at 10 ms and 5 ms hops. Mean-centred autocorrelation searched 50–240 BPM, with peak interpolation and whole-track/section comparisons. These estimate periodicity, not an authoritative musical beat grid. Lengths below are ffprobe file durations; decoded payloads ran 66.69 s for Building and 56.19 s for Attack, a small metadata discrepancy to check when editing.

| Track | File length | BPM estimate | Interpretation |
| --- | --- | --- | --- |
| `Music_Building.mp3` | 66.38 s | ≈118; competing ≈176 pulse | Peaks near 117.6 and 176.2, with strong slower multiples; metrical level remains uncertain. |
| `Music_Attack.mp3` | 55.93 s | ≈121 | Full and middle-section estimates agree near 121.2; a half-time peak near 60.5 also appears. |
| `yard-theme.mp3` | 136.53 s | ≈112–113 | Refined estimate near 112.4, with half/double-time peaks; consistent with the credited 112 BPM. |

For a cheaper fallback, re-edit **yard-theme.mp3 alone** into one 44 s piece; its F-major marimba, pizzicato, bassoon/tuba and clarinet already fit the world.
At roughly 112 BPM, 20 bars occupy about 43 s; find compatible source phrases and a short resolving tail to fill 44 s during the later music edit.
Recut the pictures to that track's measured beats instead of the proposed 120 BPM grid; keep the same recording throughout, with no splice to the Flash or attack tunes.
This preserves warmth and continuity but loses the custom nostalgia-to-discovery build and precisely placed action/title accents, so the new cue remains the recommendation. No audio was generated, saved or edited in this run.

## Production rules shared by all boards

- All frames are 1920×1080, 16:9, including phone compositions; A8 contains an upright, unbranded portrait browser capture. Painting filenames are future deliverables, not files created here.
- Follow the real isometric camera, about 35–40° above the ground. Pans translate it; pushes change zoom. No orbit, ground-level view, cinematic monster close-up or invented landscape.
- Every board opens on a real Classic memory, then turns to Modern. A's exact layout match and C's original-Map-Room-to-painted-map reveal are edits between separate recordings: changing Style reloads the game. Never depict an instant live morph as a control the game offers.
- Use staged accounts only: GooQueen, TwigSnap and PokeyPal; alliance “Goo Guardians”. Replace all account labels, chat, crests with names, notifications and map plaques from real users through account setup or crop. Do not copy names merely because they appear in a reference still.
- Pin main-yard weather to Sunny, Rain or Clear as specified; never Auto. Daydream night is ambience only: no combat, collection or construction progress. No seasonal set dressing, prohibited creatures or frost scenery; remove such objects from the filming yard.
- A shot's text column specifies editorial lettering; native UI labels mentioned in filming notes are functional controls, not extra promotional captions. Title and final invitation occupy separate shots, each on a single line. No release number or feature-name slams.
- Supplied capture helpers were read only: `start.sh`, `driver.mjs`, `login.js`, `arena.js`, `inferno.js`, `tribe.js`, plus `lib.js`. Reuse the recorder/camera approach in a later shoot; no server or browser was started here. “NEW” in a filming row means preparation required later, not a new game feature.
- All 23 supplied reference stills were inspected, including the unused Inferno, ability and alliance views. Both earlier cuts were inspected visually (beta 3 via extracted contact sheet, beta 11 via the supplied sheet). Their disconnected slams and prolonged release cards are replaced by cause, choice and payoff.
- Beta 10/11 guides say event scheduling comes later and crystals first arrive with those events. B therefore shows a free test Drull with configurable abilities, not an earned crystal, owned unlock or currently running event. It uses the public Baiter, never the development-only Arena.

The boards include per-shot evidence ledgers. Static timing, reference, brief-length and scope checks supplement that review; gameplay was not run in this writing task.
