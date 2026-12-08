# Frostmaw defences: game art

Neon's round-1 models (owner OK on the Review Desk, 8 Dec 2026), made into game files in the format every 3D
building uses. The owner approved the in-game fit, the damaged and destroyed looks, and one look (no tiers) for the
Rime Wall and the Ice Spike Trap. Shadows were then shortened to match the Modern 3D towers' (owner: "Shorten to
match", `shadows.py`).

## Owner's numbers for the combat helper (no code here)

- **Rime Wall HP: 27,000** (like the Black Diamond block). Owner, Review Desk 8 Dec 2026.
- Ice Spike Trap burst size: 1.21 tiles (owner: "size = ok").

## Files

`server/public/assets/buildings/<folder>/`, rows (offsets from the building's origin, 1x px) in `rows/<folder>.jsonl`:

| folder | what | looks |
| --- | --- | --- |
| frostspire | Frost Spire | `*.t1..t3` (top, body, anim 32 cells, shadow), `*.t<n>.damaged`, `*.t1.destroyed` (one wreck for all tiers) |
| aurorabeacon | Aurora Beacon | as the Frost Spire |
| hushtotem | Hush Totem | as the Frost Spire |
| rimewall | Rime Wall | `*.3d1`, `*.3d1.damaged`, `*.3d1.destroyed` |
| icespiketrap | Ice Spike Trap | `*.3d1` (armed, casts no shadow), `*.3d1.destroyed` (fired: the spikes up) |

None of them turns (no headings). The towers' idle glow: 32 cells, only the crystals and runes change.

## Wiring (later, with the combat code)

1. Copy the rows into `web/src/game/yard/buildingArtTiers.ts`: towers with `anim: { strip: row.anim, body: row.body }`;
   set `from` per tier (the rows' `level` is the tier 1/2/3); each tier's damaged row, the tier-1 destroyed row for all.
2. Footprints in `YardGrid.ts`: 70 for the towers, 20 for the wall and the trap; a building row with the folder above;
   the towers in `MODERN_TOWERS`, the wall and trap in `BUILDING_3D_ART`.
3. Idle glow speed: 3 ticks a cell (13.3 a second, a 2.4 s loop) in `yardAnim.ts` `POLICIES`.
4. Re-run `web/tools/building-copies/list-art.ts` and `make_copies.py` (adds the @1x/@1.5x copies, already made by
   `copies.py`, to `buildingArtCopiesData.ts`).

## Rebuilding

`render_all.sh` (Blender, GPU lock), `compose.py`, `web/tools/tower-tiers/export3d_buildings.py <folder> render/<x>
<folder>:damaged ... > rows/<folder>.jsonl`, then `shadows.py` (once, on a fresh export), `copies.py`, `sheet.py`,
`loopfilm.py`. `swap.py` / `shoot.mjs` are the local in-game check only (never commit the swap).
