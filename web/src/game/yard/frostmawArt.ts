import type { ArtRow } from "./buildingArtData";
import type { TierArt } from "./buildingArtTiers";
import { FROSTMAW_HP } from "@/game/combat/rules/frostmaw";
import { FROSTMAW_TURRET_AIM } from "./frostmawTurretAimData";

/**
 * The Frostmaw defences' art (`art3d/frost-towers/game/README.md`, owner OK on
 * the Review Desk, 8 Dec 2026): Modern 3D in `server/public/assets/buildings/<folder>/`.
 * Written from the art's `rows/*.jsonl` by the combat helper; the turning
 * towers' aims are in `frostmawTurretAimData.ts`. Frostmaw-only: no player
 * builds these, they stand only in a Frostmaw yard (`frostmaw.ts`).
 *
 * The towers have three tiers, at levels 1-2, 3-4 and 5 (`frostmawArtTier`);
 * the Rime Wall and the Ice Spike Trap one look. The Classic look has its
 * own ({@link FROSTMAW_CLASSIC_ART}).
 */

/** The props-table rows (stills only), read beside the generated rows by `buildingArt.ts`. */
export const FROSTMAW_BUILDING_ROWS: readonly ArtRow[] = [
  [160, "Frost Spire", "buildings/frostspire/", [
    [1, ["top.t1@2x.webp", -34, -40], ["top.t1.damaged@2x.webp", -40, -18], ["top.t1.destroyed@2x.webp", -48, -3], ["shadow.t1.jpg", -32, 13], ["shadow.t1.damaged.jpg", -38, 24], ["shadow.t1.destroyed.jpg", -45, 27]],
    [3, ["top.t2@2x.webp", -34, -56], ["top.t2.damaged@2x.webp", -36, -28], ["top.t1.destroyed@2x.webp", -48, -3], ["shadow.t2.jpg", -32, 8], ["shadow.t2.damaged.jpg", -33, 21], ["shadow.t1.destroyed.jpg", -45, 27]],
    [5, ["top.t3@2x.webp", -34, -72], ["top.t3.damaged@2x.webp", -37, -42], ["top.t1.destroyed@2x.webp", -48, -3], ["shadow.t3.jpg", -32, 2], ["shadow.t3.damaged.jpg", -36, 18], ["shadow.t1.destroyed.jpg", -45, 27]],
  ], FROSTMAW_HP[160] ?? [], 70],
  [161, "Aurora Beacon", "buildings/aurorabeacon/", [
    [1, ["top.t1@2x.webp", -34, -29], ["top.t1.damaged@2x.webp", -34, -23], ["top.t1.destroyed@2x.webp", -45, -16], ["shadow.t1.jpg", -32, 18], ["shadow.t1.damaged.jpg", -31, 24], ["shadow.t1.destroyed.jpg", -39, 22]],
    [3, ["top.t2@2x.webp", -34, -34], ["top.t2.damaged@2x.webp", -39, -23], ["top.t1.destroyed@2x.webp", -45, -16], ["shadow.t2.jpg", -32, 17], ["shadow.t2.damaged.jpg", -38, 23], ["shadow.t1.destroyed.jpg", -39, 22]],
    [5, ["top.t3@2x.webp", -34, -41], ["top.t3.damaged@2x.webp", -41, -36], ["top.t1.destroyed@2x.webp", -45, -16], ["shadow.t3.jpg", -32, 14], ["shadow.t3.damaged.jpg", -39, 19], ["shadow.t1.destroyed.jpg", -39, 22]],
  ], FROSTMAW_HP[161] ?? [], 70],
  [162, "Icicle Lance", "buildings/iciclelance/", [
    [1, ["top.t1@2x.webp", -34, -77], ["top.t1.damaged@2x.webp", -41, -77], ["top.t1.destroyed@2x.webp", -70, -25], ["shadow.t1.jpg", -32, 0], ["shadow.t1.damaged.jpg", -40, 5], ["shadow.t1.destroyed.jpg", -69, 38]],
    [3, ["top.t2@2x.webp", -34, -87], ["top.t2.damaged@2x.webp", -44, -87], ["top.t1.destroyed@2x.webp", -70, -25], ["shadow.t2.jpg", -32, -3], ["shadow.t2.damaged.jpg", -42, -1], ["shadow.t1.destroyed.jpg", -69, 38]],
    [5, ["top.t3@2x.webp", -34, -104], ["top.t3.damaged@2x.webp", -40, -88], ["top.t1.destroyed@2x.webp", -70, -25], ["shadow.t3.jpg", -32, -9], ["shadow.t3.damaged.jpg", -37, 0], ["shadow.t1.destroyed.jpg", -69, 38]],
  ], FROSTMAW_HP[162] ?? [], 70],
  [163, "Snowball Mortar", "buildings/snowballmortar/", [
    [1, ["top.t1@2x.webp", -36, -26], ["top.t1.damaged@2x.webp", -49, -23], ["top.t1.destroyed@2x.webp", -47, -1], ["shadow.t1.jpg", -34, 19], ["shadow.t1.damaged.jpg", -46, 29], ["shadow.t1.destroyed.jpg", -43, 36]],
    [3, ["top.t2@2x.webp", -36, -28], ["top.t2.damaged@2x.webp", -60, -24], ["top.t1.destroyed@2x.webp", -47, -1], ["shadow.t2.jpg", -34, 18], ["shadow.t2.damaged.jpg", -60, 27], ["shadow.t1.destroyed.jpg", -43, 36]],
    [5, ["top.t3@2x.webp", -40, -30], ["top.t3.damaged@2x.webp", -43, -24], ["top.t1.destroyed@2x.webp", -47, -1], ["shadow.t3.jpg", -37, 20], ["shadow.t3.damaged.jpg", -39, 35], ["shadow.t1.destroyed.jpg", -43, 36]],
  ], FROSTMAW_HP[163] ?? [], 70],
  [164, "Hush Totem", "buildings/hushtotem/", [
    [1, ["top.t1@2x.webp", -37, -42], ["top.t1.damaged@2x.webp", -45, -37], ["top.t1.destroyed@2x.webp", -50, -6], ["shadow.t1.jpg", -26, 7], ["shadow.t1.damaged.jpg", -38, 27], ["shadow.t1.destroyed.jpg", -41, 28]],
    [3, ["top.t2@2x.webp", -37, -42], ["top.t2.damaged@2x.webp", -39, -37], ["top.t1.destroyed@2x.webp", -50, -6], ["shadow.t2.jpg", -26, 7], ["shadow.t2.damaged.jpg", -35, 25], ["shadow.t1.destroyed.jpg", -41, 28]],
    [5, ["top.t3@2x.webp", -43, -62], ["top.t3.damaged@2x.webp", -43, -62], ["top.t1.destroyed@2x.webp", -50, -6], ["shadow.t3.jpg", -28, 1], ["shadow.t3.damaged.jpg", -20, 18], ["shadow.t1.destroyed.jpg", -41, 28]],
  ], FROSTMAW_HP[164] ?? [], 70],
  [165, "Rime Wall", "buildings/rimewall/", [
    [1, ["top.3d1@2x.webp", -21, -19], ["top.3d1.damaged@2x.webp", -21, -22], ["top.3d1.destroyed@2x.webp", -29, -12], ["shadow.3d1.jpg", -1, -4], ["shadow.3d1.damaged.jpg", -1, -5], ["shadow.3d1.destroyed.jpg", -23, -8]],
  ], FROSTMAW_HP[165] ?? [], 20],
  [166, "Ice Spike Trap", "buildings/icespiketrap/", [
    [1, ["top.3d1@2x.webp", -15, 2], ["top.3d1@2x.webp", -15, 2], ["top.3d1.destroyed@2x.webp", -25, -19], null, null, ["shadow.3d1.destroyed.jpg", -15, 0]],
  ], FROSTMAW_HP[166] ?? [], 20],
];

/** Each Frostmaw defence's Modern look, lowest tier first. */
export const FROSTMAW_ART: Readonly<Record<number, readonly TierArt[]>> = {
  // 160 Frost Spire
  160: [
    { from: 1,
      top: ["top.t1@2x.webp", -34, -40],
      shadow: ["shadow.t1.jpg", -32, 13],
      lift: 0,
      anim: { strip: ["anim.t1@2x.webp", -18, -41, 34, 70, 32], body: ["body.t1@2x.webp", -34, -40] },
      damaged: { top: ["top.t1.damaged@2x.webp", -40, -18], shadow: ["shadow.t1.damaged.jpg", -38, 24] },
      destroyed: { top: ["top.t1.destroyed@2x.webp", -48, -3], shadow: ["shadow.t1.destroyed.jpg", -45, 27] } },
    { from: 3,
      top: ["top.t2@2x.webp", -34, -56],
      shadow: ["shadow.t2.jpg", -32, 8],
      lift: 0,
      anim: { strip: ["anim.t2@2x.webp", -19, -57, 36, 86, 32], body: ["body.t2@2x.webp", -34, -56] },
      damaged: { top: ["top.t2.damaged@2x.webp", -36, -28], shadow: ["shadow.t2.damaged.jpg", -33, 21] },
      destroyed: { top: ["top.t1.destroyed@2x.webp", -48, -3], shadow: ["shadow.t1.destroyed.jpg", -45, 27] } },
    { from: 5,
      top: ["top.t3@2x.webp", -34, -72],
      shadow: ["shadow.t3.jpg", -32, 2],
      lift: 0,
      anim: { strip: ["anim.t3@2x.webp", -20, -73, 36, 102, 32], body: ["body.t3@2x.webp", -34, -72] },
      damaged: { top: ["top.t3.damaged@2x.webp", -37, -42], shadow: ["shadow.t3.damaged.jpg", -36, 18] },
      destroyed: { top: ["top.t1.destroyed@2x.webp", -48, -3], shadow: ["shadow.t1.destroyed.jpg", -45, 27] } },
  ],
  // 161 Aurora Beacon
  161: [
    { from: 1,
      top: ["top.t1@2x.webp", -34, -29],
      shadow: ["shadow.t1.jpg", -32, 18],
      lift: 0,
      anim: { strip: ["anim.t1@2x.webp", -16, -30, 32, 42, 32], body: ["body.t1@2x.webp", -34, -29] },
      damaged: { top: ["top.t1.damaged@2x.webp", -34, -23], shadow: ["shadow.t1.damaged.jpg", -31, 24] },
      destroyed: { top: ["top.t1.destroyed@2x.webp", -45, -16], shadow: ["shadow.t1.destroyed.jpg", -39, 22] } },
    { from: 3,
      top: ["top.t2@2x.webp", -34, -34],
      shadow: ["shadow.t2.jpg", -32, 17],
      lift: 0,
      anim: { strip: ["anim.t2@2x.webp", -16, -35, 32, 48, 32], body: ["body.t2@2x.webp", -34, -34] },
      damaged: { top: ["top.t2.damaged@2x.webp", -39, -23], shadow: ["shadow.t2.damaged.jpg", -38, 23] },
      destroyed: { top: ["top.t1.destroyed@2x.webp", -45, -16], shadow: ["shadow.t1.destroyed.jpg", -39, 22] } },
    { from: 5,
      top: ["top.t3@2x.webp", -34, -41],
      shadow: ["shadow.t3.jpg", -32, 14],
      lift: 0,
      anim: { strip: ["anim.t3@2x.webp", -23, -42, 46, 48, 32], body: ["body.t3@2x.webp", -34, -41] },
      damaged: { top: ["top.t3.damaged@2x.webp", -41, -36], shadow: ["shadow.t3.damaged.jpg", -39, 19] },
      destroyed: { top: ["top.t1.destroyed@2x.webp", -45, -16], shadow: ["shadow.t1.destroyed.jpg", -39, 22] } },
  ],
  // 162 Icicle Lance
  162: [
    { from: 1,
      top: ["top.t1@2x.webp", -34, -77],
      shadow: ["shadow.t1.jpg", -32, 0],
      lift: 0,
      turret: { body: ["body.t1@2x.webp", -34, -57], strip: ["turret.t1.g8@2x.webp", -42, -81, 84, 44, 32], grid: 8, pivot: [0, -47.33],
        aim: FROSTMAW_TURRET_AIM["iciclelance.t1"] },
      fire: { strip: ["fire.t1.g16@2x.webp", -38, -78, 76, 40, 96], grid: 16, headings: 32, releaseRow: 1,
        timeline: [{ row: "idle", seconds: 0.7 }, { row: 0, seconds: 0.3 }, { row: 1, seconds: 0.8 }, { row: 2, seconds: 0.4 }, { row: "idle", seconds: 0.2 }] },
      damaged: { top: ["top.t1.damaged@2x.webp", -41, -77], shadow: ["shadow.t1.damaged.jpg", -40, 5] },
      destroyed: { top: ["top.t1.destroyed@2x.webp", -70, -25], shadow: ["shadow.t1.destroyed.jpg", -69, 38] } },
    { from: 3,
      top: ["top.t2@2x.webp", -34, -87],
      shadow: ["shadow.t2.jpg", -32, -3],
      lift: 0,
      turret: { body: ["body.t2@2x.webp", -34, -68], strip: ["turret.t2.g8@2x.webp", -42, -93, 86, 46, 32], grid: 8, pivot: [0, -57.07],
        aim: FROSTMAW_TURRET_AIM["iciclelance.t2"] },
      fire: { strip: ["fire.t2.g16@2x.webp", -38, -93, 76, 46, 96], grid: 16, headings: 32, releaseRow: 1,
        timeline: [{ row: "idle", seconds: 0.7 }, { row: 0, seconds: 0.3 }, { row: 1, seconds: 0.8 }, { row: 2, seconds: 0.4 }, { row: "idle", seconds: 0.2 }] },
      damaged: { top: ["top.t2.damaged@2x.webp", -44, -87], shadow: ["shadow.t2.damaged.jpg", -42, -1] },
      destroyed: { top: ["top.t1.destroyed@2x.webp", -70, -25], shadow: ["shadow.t1.destroyed.jpg", -69, 38] } },
    { from: 5,
      top: ["top.t3@2x.webp", -34, -104],
      shadow: ["shadow.t3.jpg", -32, -9],
      lift: 0,
      turret: { body: ["body.t3@2x.webp", -34, -70], strip: ["turret.t3.g8@2x.webp", -42, -106, 86, 60, 32], grid: 8, pivot: [0, -57.07],
        aim: FROSTMAW_TURRET_AIM["iciclelance.t3"] },
      fire: { strip: ["fire.t3.g16@2x.webp", -38, -106, 76, 60, 96], grid: 16, headings: 32, releaseRow: 1,
        timeline: [{ row: "idle", seconds: 0.7 }, { row: 0, seconds: 0.3 }, { row: 1, seconds: 0.8 }, { row: 2, seconds: 0.4 }, { row: "idle", seconds: 0.2 }] },
      damaged: { top: ["top.t3.damaged@2x.webp", -40, -88], shadow: ["shadow.t3.damaged.jpg", -37, 0] },
      destroyed: { top: ["top.t1.destroyed@2x.webp", -70, -25], shadow: ["shadow.t1.destroyed.jpg", -69, 38] } },
  ],
  // 163 Snowball Mortar
  163: [
    { from: 1,
      top: ["top.t1@2x.webp", -36, -26],
      shadow: ["shadow.t1.jpg", -34, 19],
      lift: 0,
      turret: { body: ["body.t1@2x.webp", -36, 5], strip: ["turret.t1.g8@2x.webp", -36, -36, 72, 66, 32], grid: 8, pivot: [0, 23.31],
        aim: FROSTMAW_TURRET_AIM["snowballmortar.t1"] },
      fire: { strip: ["fire.t1.g16@2x.webp", -44, -41, 88, 72, 160], grid: 16, headings: 32, releaseRow: 1,
        timeline: [{ row: "idle", seconds: 0.375 }, { row: 0, seconds: 0.125 }, { row: 1, seconds: 0.583 }, { row: 2, seconds: 0.25 }, { row: 3, seconds: 0.417 }, { row: 4, seconds: 0.25 }, { row: "idle", seconds: 0.5 }] },
      damaged: { top: ["top.t1.damaged@2x.webp", -49, -23], shadow: ["shadow.t1.damaged.jpg", -46, 29] },
      destroyed: { top: ["top.t1.destroyed@2x.webp", -47, -1], shadow: ["shadow.t1.destroyed.jpg", -43, 36] } },
    { from: 3,
      top: ["top.t2@2x.webp", -36, -28],
      shadow: ["shadow.t2.jpg", -34, 18],
      lift: 0,
      turret: { body: ["body.t2@2x.webp", -36, 4], strip: ["turret.t2.g8@2x.webp", -36, -38, 72, 68, 32], grid: 8, pivot: [0, 23.31],
        aim: FROSTMAW_TURRET_AIM["snowballmortar.t2"] },
      fire: { strip: ["fire.t2.g16@2x.webp", -44, -41, 88, 72, 160], grid: 16, headings: 32, releaseRow: 1,
        timeline: [{ row: "idle", seconds: 0.375 }, { row: 0, seconds: 0.125 }, { row: 1, seconds: 0.583 }, { row: 2, seconds: 0.25 }, { row: 3, seconds: 0.417 }, { row: 4, seconds: 0.25 }, { row: "idle", seconds: 0.5 }] },
      damaged: { top: ["top.t2.damaged@2x.webp", -60, -24], shadow: ["shadow.t2.damaged.jpg", -60, 27] },
      destroyed: { top: ["top.t1.destroyed@2x.webp", -47, -1], shadow: ["shadow.t1.destroyed.jpg", -43, 36] } },
    { from: 5,
      top: ["top.t3@2x.webp", -40, -30],
      shadow: ["shadow.t3.jpg", -37, 20],
      lift: 0,
      turret: { body: ["body.t3@2x.webp", -40, 4], strip: ["turret.t3.g8@2x.webp", -36, -40, 72, 70, 32], grid: 8, pivot: [0, 23.31],
        aim: FROSTMAW_TURRET_AIM["snowballmortar.t3"] },
      fire: { strip: ["fire.t3.g16@2x.webp", -44, -41, 88, 72, 160], grid: 16, headings: 32, releaseRow: 1,
        timeline: [{ row: "idle", seconds: 0.375 }, { row: 0, seconds: 0.125 }, { row: 1, seconds: 0.583 }, { row: 2, seconds: 0.25 }, { row: 3, seconds: 0.417 }, { row: 4, seconds: 0.25 }, { row: "idle", seconds: 0.5 }] },
      damaged: { top: ["top.t3.damaged@2x.webp", -43, -24], shadow: ["shadow.t3.damaged.jpg", -39, 35] },
      destroyed: { top: ["top.t1.destroyed@2x.webp", -47, -1], shadow: ["shadow.t1.destroyed.jpg", -43, 36] } },
  ],
  // 164 Hush Totem
  164: [
    { from: 1,
      top: ["top.t1@2x.webp", -37, -42],
      shadow: ["shadow.t1.jpg", -26, 7],
      lift: 0,
      anim: { strip: ["anim.t1@2x.webp", -9, -4, 18, 24, 32], body: ["body.t1@2x.webp", -37, -42] },
      damaged: { top: ["top.t1.damaged@2x.webp", -45, -37], shadow: ["shadow.t1.damaged.jpg", -38, 27] },
      destroyed: { top: ["top.t1.destroyed@2x.webp", -50, -6], shadow: ["shadow.t1.destroyed.jpg", -41, 28] } },
    { from: 3,
      top: ["top.t2@2x.webp", -37, -42],
      shadow: ["shadow.t2.jpg", -26, 7],
      lift: 0,
      anim: { strip: ["anim.t2@2x.webp", -10, -5, 20, 26, 32], body: ["body.t2@2x.webp", -37, -42] },
      damaged: { top: ["top.t2.damaged@2x.webp", -39, -37], shadow: ["shadow.t2.damaged.jpg", -35, 25] },
      destroyed: { top: ["top.t1.destroyed@2x.webp", -50, -6], shadow: ["shadow.t1.destroyed.jpg", -41, 28] } },
    { from: 5,
      top: ["top.t3@2x.webp", -43, -62],
      shadow: ["shadow.t3.jpg", -28, 1],
      lift: 0,
      anim: { strip: ["anim.t3@2x.webp", -22, -6, 44, 48, 32], body: ["body.t3@2x.webp", -43, -62] },
      damaged: { top: ["top.t3.damaged@2x.webp", -43, -62], shadow: ["shadow.t3.damaged.jpg", -20, 18] },
      destroyed: { top: ["top.t1.destroyed@2x.webp", -50, -6], shadow: ["shadow.t1.destroyed.jpg", -41, 28] } },
  ],
  // 165 Rime Wall
  165: [
    { from: 1,
      top: ["top.3d1@2x.webp", -21, -19],
      shadow: ["shadow.3d1.jpg", -1, -4],
      lift: 0,
      damaged: { top: ["top.3d1.damaged@2x.webp", -21, -22], shadow: ["shadow.3d1.damaged.jpg", -1, -5] },
      destroyed: { top: ["top.3d1.destroyed@2x.webp", -29, -12], shadow: ["shadow.3d1.destroyed.jpg", -23, -8] } },
  ],
  // 166 Ice Spike Trap
  166: [
    { from: 1,
      top: ["top.3d1@2x.webp", -15, 2],
      shadow: null,
      lift: 0,
      destroyed: { top: ["top.3d1.destroyed@2x.webp", -25, -19], shadow: ["shadow.3d1.destroyed.jpg", -15, 0] } },
  ],
};

/**
 * Each Frostmaw defence's Classic look (owner, Review Desk frost-classic-r1,
 * 9 Dec 2026: style B "Refreshed Flash"; `art3d/frost-towers/classic/`),
 * beside the Modern files as `*.c<n>`, the Observatory's Classic naming:
 *
 * - The Frost Spire, Aurora Beacon, Hush Totem, Rime Wall and Ice Spike Trap
 *   are Codex paintings, each standing where its Modern picture stands and on
 *   its Modern shadow. They do not glow: no idle strip, they stand still as
 *   Flash's towers did. The trap's destroyed look is its fired one.
 * - The Icicle Lance and the Snowball Mortar turn and fire like the Modern
 *   ones (owner: "render"): neon's rigs rendered again with a Classic light,
 *   material and grade, in the same cells, boxes and aims as the Modern
 *   strips, so the fights code needs nothing new.
 */
export const FROSTMAW_CLASSIC_ART: Readonly<Record<number, readonly TierArt[]>> = {
  // BEGIN classic rows (art3d/frost-towers/classic/write_ts.py)
  // 160 Frost Spire
  160: [
    { from: 1,
      top: ["top.c1@2x.webp", -33, -39],
      shadow: ["shadow.t1.jpg", -32, 13],
      lift: 0,
      damaged: { top: ["top.c1.damaged@2x.webp", -37, -23], shadow: ["shadow.t1.damaged.jpg", -38, 24] },
      destroyed: { top: ["top.c1.destroyed@2x.webp", -47, -5], shadow: ["shadow.t1.destroyed.jpg", -45, 27] } },
    { from: 3,
      top: ["top.c2@2x.webp", -33, -55],
      shadow: ["shadow.t2.jpg", -32, 8],
      lift: 0,
      damaged: { top: ["top.c2.damaged@2x.webp", -34, -32], shadow: ["shadow.t2.damaged.jpg", -33, 21] },
      destroyed: { top: ["top.c1.destroyed@2x.webp", -47, -5], shadow: ["shadow.t1.destroyed.jpg", -45, 27] } },
    { from: 5,
      top: ["top.c3@2x.webp", -34, -71],
      shadow: ["shadow.t3.jpg", -32, 2],
      lift: 0,
      damaged: { top: ["top.c3.damaged@2x.webp", -36, -42], shadow: ["shadow.t3.damaged.jpg", -36, 18] },
      destroyed: { top: ["top.c1.destroyed@2x.webp", -47, -5], shadow: ["shadow.t1.destroyed.jpg", -45, 27] } },
  ],
  // 161 Aurora Beacon
  161: [
    { from: 1,
      top: ["top.c1@2x.webp", -34, -29],
      shadow: ["shadow.t1.jpg", -32, 18],
      lift: 0,
      damaged: { top: ["top.c1.damaged@2x.webp", -32, -28], shadow: ["shadow.t1.damaged.jpg", -31, 24] },
      destroyed: { top: ["top.c1.destroyed@2x.webp", -44, -16], shadow: ["shadow.t1.destroyed.jpg", -39, 22] } },
    { from: 3,
      top: ["top.c2@2x.webp", -34, -34],
      shadow: ["shadow.t2.jpg", -32, 17],
      lift: 0,
      damaged: { top: ["top.c2.damaged@2x.webp", -38, -22], shadow: ["shadow.t2.damaged.jpg", -38, 23] },
      destroyed: { top: ["top.c1.destroyed@2x.webp", -44, -16], shadow: ["shadow.t1.destroyed.jpg", -39, 22] } },
    { from: 5,
      top: ["top.c3@2x.webp", -34, -41],
      shadow: ["shadow.t3.jpg", -32, 14],
      lift: 0,
      damaged: { top: ["top.c3.damaged@2x.webp", -36, -44], shadow: ["shadow.t3.damaged.jpg", -39, 19] },
      destroyed: { top: ["top.c1.destroyed@2x.webp", -44, -16], shadow: ["shadow.t1.destroyed.jpg", -39, 22] } },
  ],
  // 162 Icicle Lance
  162: [
    { from: 1,
      top: ["top.c1@2x.webp", -34, -77],
      shadow: ["shadow.t1.jpg", -32, 0],
      lift: 0,
      turret: { body: ["body.c1@2x.webp", -34, -57], strip: ["turret.c1.g8@2x.webp", -42, -81, 84, 44, 32], grid: 8, pivot: [0.0, -47.33],
        aim: FROSTMAW_TURRET_AIM["iciclelance.t1"] },
      fire: { strip: ["fire.c1.g16@2x.webp", -38, -78, 76, 40, 96], grid: 16, headings: 32, releaseRow: 1,
        timeline: [{ row: "idle", seconds: 0.7 }, { row: 0, seconds: 0.3 }, { row: 1, seconds: 0.8 }, { row: 2, seconds: 0.4 }, { row: "idle", seconds: 0.2 }] },
      damaged: { top: ["top.c1.damaged@2x.webp", -41, -77], shadow: ["shadow.t1.damaged.jpg", -40, 5] },
      destroyed: { top: ["top.c1.destroyed@2x.webp", -70, -22], shadow: ["shadow.c1.destroyed.jpg", -64, 39] } },
    { from: 3,
      top: ["top.c2@2x.webp", -34, -87],
      shadow: ["shadow.t2.jpg", -32, -3],
      lift: 0,
      turret: { body: ["body.c2@2x.webp", -34, -68], strip: ["turret.c2.g8@2x.webp", -42, -93, 86, 46, 32], grid: 8, pivot: [0.0, -57.07],
        aim: FROSTMAW_TURRET_AIM["iciclelance.t2"] },
      fire: { strip: ["fire.c2.g16@2x.webp", -38, -93, 76, 46, 96], grid: 16, headings: 32, releaseRow: 1,
        timeline: [{ row: "idle", seconds: 0.7 }, { row: 0, seconds: 0.3 }, { row: 1, seconds: 0.8 }, { row: 2, seconds: 0.4 }, { row: "idle", seconds: 0.2 }] },
      damaged: { top: ["top.c2.damaged@2x.webp", -43, -87], shadow: ["shadow.t2.damaged.jpg", -42, -1] },
      destroyed: { top: ["top.c1.destroyed@2x.webp", -70, -22], shadow: ["shadow.c1.destroyed.jpg", -64, 39] } },
    { from: 5,
      top: ["top.c3@2x.webp", -34, -104],
      shadow: ["shadow.t3.jpg", -32, -9],
      lift: 0,
      turret: { body: ["body.c3@2x.webp", -34, -70], strip: ["turret.c3.g8@2x.webp", -42, -106, 86, 60, 32], grid: 8, pivot: [0.0, -57.07],
        aim: FROSTMAW_TURRET_AIM["iciclelance.t3"] },
      fire: { strip: ["fire.c3.g16@2x.webp", -38, -106, 76, 60, 96], grid: 16, headings: 32, releaseRow: 1,
        timeline: [{ row: "idle", seconds: 0.7 }, { row: 0, seconds: 0.3 }, { row: 1, seconds: 0.8 }, { row: 2, seconds: 0.4 }, { row: "idle", seconds: 0.2 }] },
      damaged: { top: ["top.c3.damaged@2x.webp", -39, -88], shadow: ["shadow.t3.damaged.jpg", -37, 0] },
      destroyed: { top: ["top.c1.destroyed@2x.webp", -70, -22], shadow: ["shadow.c1.destroyed.jpg", -64, 39] } },
  ],
  // 163 Snowball Mortar
  163: [
    { from: 1,
      top: ["top.c1@2x.webp", -36, -26],
      shadow: ["shadow.t1.jpg", -34, 19],
      lift: 0,
      turret: { body: ["body.c1@2x.webp", -36, 5], strip: ["turret.c1.g8@2x.webp", -36, -36, 72, 66, 32], grid: 8, pivot: [0.0, 23.31],
        aim: FROSTMAW_TURRET_AIM["snowballmortar.t1"] },
      fire: { strip: ["fire.c1.g16@2x.webp", -44, -41, 88, 72, 160], grid: 16, headings: 32, releaseRow: 1,
        timeline: [{ row: "idle", seconds: 0.375 }, { row: 0, seconds: 0.125 }, { row: 1, seconds: 0.583 }, { row: 2, seconds: 0.25 }, { row: 3, seconds: 0.417 }, { row: 4, seconds: 0.25 }, { row: "idle", seconds: 0.5 }] },
      damaged: { top: ["top.c1.damaged@2x.webp", -48, -23], shadow: ["shadow.t1.damaged.jpg", -46, 29] },
      destroyed: { top: ["top.c1.destroyed@2x.webp", -55, -2], shadow: ["shadow.c1.destroyed.jpg", -51, 36] } },
    { from: 3,
      top: ["top.c2@2x.webp", -36, -28],
      shadow: ["shadow.t2.jpg", -34, 18],
      lift: 0,
      turret: { body: ["body.c2@2x.webp", -36, 4], strip: ["turret.c2.g8@2x.webp", -36, -38, 72, 68, 32], grid: 8, pivot: [0.0, 23.31],
        aim: FROSTMAW_TURRET_AIM["snowballmortar.t2"] },
      fire: { strip: ["fire.c2.g16@2x.webp", -44, -41, 88, 72, 160], grid: 16, headings: 32, releaseRow: 1,
        timeline: [{ row: "idle", seconds: 0.375 }, { row: 0, seconds: 0.125 }, { row: 1, seconds: 0.583 }, { row: 2, seconds: 0.25 }, { row: 3, seconds: 0.417 }, { row: 4, seconds: 0.25 }, { row: "idle", seconds: 0.5 }] },
      damaged: { top: ["top.c2.damaged@2x.webp", -60, -24], shadow: ["shadow.t2.damaged.jpg", -60, 27] },
      destroyed: { top: ["top.c1.destroyed@2x.webp", -55, -2], shadow: ["shadow.c1.destroyed.jpg", -51, 36] } },
    { from: 5,
      top: ["top.c3@2x.webp", -40, -30],
      shadow: ["shadow.t3.jpg", -37, 20],
      lift: 0,
      turret: { body: ["body.c3@2x.webp", -40, 4], strip: ["turret.c3.g8@2x.webp", -36, -40, 72, 70, 32], grid: 8, pivot: [0.0, 23.31],
        aim: FROSTMAW_TURRET_AIM["snowballmortar.t3"] },
      fire: { strip: ["fire.c3.g16@2x.webp", -44, -41, 88, 72, 160], grid: 16, headings: 32, releaseRow: 1,
        timeline: [{ row: "idle", seconds: 0.375 }, { row: 0, seconds: 0.125 }, { row: 1, seconds: 0.583 }, { row: 2, seconds: 0.25 }, { row: 3, seconds: 0.417 }, { row: 4, seconds: 0.25 }, { row: "idle", seconds: 0.5 }] },
      damaged: { top: ["top.c3.damaged@2x.webp", -43, -24], shadow: ["shadow.t3.damaged.jpg", -39, 35] },
      destroyed: { top: ["top.c1.destroyed@2x.webp", -55, -2], shadow: ["shadow.c1.destroyed.jpg", -51, 36] } },
  ],
  // 164 Hush Totem
  164: [
    { from: 1,
      top: ["top.c1@2x.webp", -31, -42],
      shadow: ["shadow.t1.jpg", -26, 7],
      lift: 0,
      damaged: { top: ["top.c1.damaged@2x.webp", -42, -42], shadow: ["shadow.t1.damaged.jpg", -38, 27] },
      destroyed: { top: ["top.c1.destroyed@2x.webp", -50, -6], shadow: ["shadow.t1.destroyed.jpg", -41, 28] } },
    { from: 3,
      top: ["top.c2@2x.webp", -31, -42],
      shadow: ["shadow.t2.jpg", -26, 7],
      lift: 0,
      damaged: { top: ["top.c2.damaged@2x.webp", -38, -36], shadow: ["shadow.t2.damaged.jpg", -35, 25] },
      destroyed: { top: ["top.c1.destroyed@2x.webp", -50, -6], shadow: ["shadow.t1.destroyed.jpg", -41, 28] } },
    { from: 5,
      top: ["top.c3@2x.webp", -36, -62],
      shadow: ["shadow.t3.jpg", -28, 1],
      lift: 0,
      damaged: { top: ["top.c3.damaged@2x.webp", -42, -62], shadow: ["shadow.t3.damaged.jpg", -20, 18] },
      destroyed: { top: ["top.c1.destroyed@2x.webp", -50, -6], shadow: ["shadow.t1.destroyed.jpg", -41, 28] } },
  ],
  // 165 Rime Wall
  165: [
    { from: 1,
      top: ["top.c1@2x.webp", -21, -19],
      shadow: ["shadow.3d1.jpg", -1, -4],
      lift: 0,
      damaged: { top: ["top.c1.damaged@2x.webp", -20, -24], shadow: ["shadow.3d1.damaged.jpg", -1, -5] },
      destroyed: { top: ["top.c1.destroyed@2x.webp", -27, -13], shadow: ["shadow.3d1.destroyed.jpg", -23, -8] } },
  ],
  // 166 Ice Spike Trap
  166: [
    { from: 1,
      top: ["top.c1@2x.webp", -14, 6],
      shadow: null,
      lift: 0,
      destroyed: { top: ["top.c1.destroyed@2x.webp", -21, -18], shadow: ["shadow.3d1.destroyed.jpg", -15, 0] } },
  ],
  // END classic rows
};
