# Battle sheet kit

Run from `art3d/monsters/kit` in Bash. The three configs exercise one stand-in.
For a real model, replace the loop list with its folder, e.g. `../pokey`.

```bash
uv venv --python 3.12 work/venv
uv pip install --python work/venv/bin/python pillow numpy imagequant
source work/venv/bin/activate
export OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=1
python measure.py    # regenerate registration.json when the paintings change

render_monster() {
  ./gpu_run.sh /home/yujiesim/.local/bin/blender -b -noaudio --threads 6 \
    --python-exit-code 1 -P render.py -- "$@"
}
render_monster standin --draft --rows 0 9 --cols 0 7 15 22
for model in standin standin/C12.json standin/C14.json; do
  render_monster "$model" --hero &&
  render_monster "$model" --final &&
  python pack.py "$model" &&
  python check.py "$model" &&
  python compare.py "$model" &&
  python film.py "$model" || break
done
```

Always render through the wrapper. It waits for 8 GB available and one CUDA card.
Use `GPU=1 render_monster …` to pin it. Drafts are 5-sample body cells.
Hero writes 1200 px stands, defaulting to `portraitCol` or use `--cols 0 7 15 22`.
Final renders 48 samples at 4x with persistent data. Repeat to resume.
Changing model scripts, config, registration point or render code invalidates the cache.
Remove `cells/<output>/signature` after changing external textures.

## Authoring

Put `build.py` and `monster.json` in `art3d/monsters/<name>/`. See `standin/`.
Build from an empty scene facing +X, left side +Y, feet on Z=0 over the origin.
Return one unparented root from `build()`. Set an absolute local pose in
`pose(row_name, phase)`, independent of previous calls. Phase is frame/count in [0,1).
Walk and attack follow `layouts.json`. Attack frame 2 is the hit. Row 0 is
`idle, 0` even when it also starts a flap. The eight appended idle phases are
0/8 through 7/8, perched for C14. Stand is copied after dithering.
Use `paint.paint` with linear RGB base and blotch colours, `streak` for vertical
marks and `wear` for edge light. `paint.rust` and `paint.rivet` supply metal details.
Use `paint.skin(name, lit, middle, shade, mottling=.16, crease=.85, crease_color=None)` for matte skin in linear RGB.
`mottling` varies the washes. `crease` tints contacts and an optional 0–1 point float `crease` toward `crease_color` (default black).

- Required keys are `id`, `output` (basename) and `ppu` (1x pixels per world unit).
  Optional `shadow`, same form, replaces the measured stand shadow. Optional `actionShadow` `[cx, cy, rx, ry, peak]` (1x pixels, alpha 0-255) replaces the
  stand's shadow in walk and attack rows, where a painting has a stronger one (Pokey's hop).
  Optional `poses` maps original action rows to name and phase, e.g. `{"9":["strike",0.4]}`.
  `lights` accepts `key`, `fill`, `rim` multipliers. `heroWidth` defaults to 3 world units.
  `battle` makes parts bigger in the small game sheets only, never in a large still: `{"eyes": 1.05, "spikeLength": 1.2}`; the model
  asks for its factor with `common.part("eyes")`. Measure against the painting (example: `pokey/measure.py`) and don't go past it.
  `"tones": {"Horn": [hue in degrees, saturation, value]}` inside it recolours one material, by name, in the same sheets only.
- `elevation` is 15–30°, default 16°. D.A.V.E.'s outer wheel hubs span about
  66 native pixels side-on. At column 5 they span roughly 36 across and 14 down.
  An orthographic estimate gives asin(14 / sqrt(66² − 36²)) ≈ 15°, with a few
  degrees of uncertainty from the painting. The shallow view keeps Pokey's eyes visible.
- Heading θ is 360° × column / directions, clockwise from right. Optional
  `bias` adds up to 25° × cos θ toward the viewer. Only the creature turns.
  Surplus columns repeat from zero. Mirrored paintings are corrected for comparison.
- The game anchor stays in `layouts.json`. The camera projects the origin to
  `groundX`, `groundY` in 1x pixels for the entire sheet. Defaults average row 0's
  lower silhouette centre and feet line across headings, including flyers.
  Override for foot depth. Packing adds the measured soft ellipse at its painted
  cell position, independent of pose. Flyers have none.

## Review

`sheets/<output>{@4x,@2x,}.png` uses premultiplied Lanczos, a crisper and lighter finish
(`finish` in pack.py; per monster `"finish": {"light": …, "contrast": …, "colour": …}`), strong sharpening
(disable with `--no-sharpen`) and a 256-colour palette. Inspect `work/<output>/`.
`battlesize.py` puts today's painting beside the 3D on dark, light and snowy ground; `frostlook.py` shows the chilled, frozen and frost tribe looks.

- `check.txt` records dimensions, anchor, copy stamps, every body, ≥1 transparent
  pixel of 1x margin and exact first idle at each size. With cells present it also
  tests shadow peaks outside the raw body. Exit status 1 means failure.
- The stand table uses alpha >128 at 4x. Mean absolute percentage errors in area,
  width and height must each be ≤15%. Mean box-base distance and average foot
  displacement allow 1 px or 8% of painted height, whichever is greater.
- Turn and idle tests compare premultiplied pixels at 2x including wraparound,
  flagging abrupt steps or a frozen idle. The 1x contrast numbers compare luma
  and colour against grass and give the internal 5th–95th percentile luma range.
- In `compare-*.png` the painting is above, repeated stand above new idle.
  Check the native strip, hard 3x zoom, 4x turn, row pages and `portrait-vs-3d.png`.
  MP4s show painting left, new right, at doubled 1x and native 4x. Fixed shots
  face front-left. Circle uses the walk cycle. Each frame is one of 80 ticks/s.

## Colour step

`python colour.py ../<monster>` samples the portrait's shade, middle and light tones and compares the body's average at battle
size with the portrait and today's painting. It must print `COLOUR OK`: hue near either, no more saturated than either, brightness about a third of
the way from the painting to the portrait. Separate the body from the grass with light edges on the forms, not with a lighter body.
`./rebuild.sh <monster>` runs hero, final, pack, check, compare, film and this step in one go.

## Silhouette step

`python outline.py ../<monster> [rows]` lays our outline (red) over the painted sprite's (yellow) at eight headings and prints overlap, height and
mass. Do it with the blocked-out model before any detail: height and mass must match at front, side and rear. A flagged heading needs a look, not always a change.
