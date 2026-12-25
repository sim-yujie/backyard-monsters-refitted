# Pokey · C1

The neutral head uses the original unit sphere as its measurement frame. At heading 8 this projects to (896, 852) with a radius of 503 pixels in the 1800 px still. The jowls, chin and brows extend beyond the sphere.

- One skin mesh carries the lids, creases, mouth lining, faint veins and a plain smooth skin ring around each of 52 plum spikes. Rest coordinates keep the leather cells in place during the bite.
- The two long canines frame an asymmetric grin. Gum ridges, tongue and throat show most on row 9. Row 17 closes the lids. Hop and bite timing are unchanged.
- The kit's signed relief fields control depth, colour and roughness. Finer pores and hairline wear affect shading. At 144 × 116 the brow and jaw carry the expression. Individual pores and fine branches merge.
- The spikes on the back are our own idea of the painted design; the portrait doesn't show them.
- Owner's look (25 Dec): clean. No warts, scars, fang cracks, brown fang roots or frilly skin edges; forehead and nose wrinkles, lip folds and soft unevenness stay.
- `sculpt.py` is the model. `build.py` lays the Locker portrait over the front of its hide and a tile of the same hide over the sides and back. `paintover.py` makes those pictures once from the portrait (`paint/`).
- `sheets/` holds this look, with the crisper, lighter finish of `kit/pack.py`.
- Battle sheets only (`battle` in monster.json): eyes 5% bigger, spikes 20% longer and 14% wider. By `measure.py` that is the painting's size
  (spikes 169 against 168 px, tips 4.9 against 4.8, eyes 50 against 42).
  Their spikes are also violet there (`tones`), sampled from the painting with `colours.py`: middle tone h307 s68 v63, painting h304 s70 v60.
  The large still keeps the portrait's dusty plum.
