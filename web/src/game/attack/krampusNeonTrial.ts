import { KRAMPUS_SPRITES, KRAMPUS_STRIKE_FRAME } from "./krampusSprites";
import type { SheetLayoutOverride } from "./monsterSprites";

/**
 * DEV-ONLY trial switch (`?krampus3d=1`) for the rebuilt 3D no-tongue Krampus
 * sheets across all six levels (`monsters/krampus_<n>-neon@2x.png`, with
 * `@1.5x` Medium and `1x` Low copies).
 *
 * Gated behind literal `import.meta.env.DEV` checks here and at every caller,
 * so production builds resolve it to `false`, drop the trial tables, and leave
 * live players downloading nothing extra. With `?krampus3d=1` off in dev,
 * nothing changes either: levels 1-5 keep their paintings and level 6 keeps
 * `krampus_6-3d@2x.png`.
 *
 * Grid layout: keeps every level's exact cell size, anchor, 8 headings, and
 * rows 0-23 (`0` stand, `1-4` walk, `5-14` attack with blow on frame 5, `15-23`
 * stomp with slam on frame 6), and appends an 8-frame living breathing idle
 * loop on rows 24-31 (`ticksPerFrame: 24`, 2.4 s at 80 ticks/s) so the owner
 * can judge the animated idle directly in game.
 */
const pageSearch = (): string => (typeof location === "undefined" ? "" : location.search);

/** Total rows in each rebuilt 3D Krampus sheet: 24 standard rows + 8 animated idle rows. */
export const KRAMPUS_NEON_ROWS = 32;

/** 8-frame living breathing idle cycle appended at rows 24..31 (2.4 s @ 80 ticks/s). */
export const KRAMPUS_NEON_IDLE = { first: 24, count: 8, ticksPerFrame: 24 } as const;

/** Rebuilt 3D Krampus sheets (levels 1-6, no-tongue models), keyed by original sheet file. */
export const KRAMPUS_NEON_SHEETS: Readonly<Record<string, string>> = {
  "monsters/krampus_1.png": "monsters/krampus_1-neon@2x.png",
  "monsters/krampus_2.png": "monsters/krampus_2-neon@2x.png",
  "monsters/krampus_3.png": "monsters/krampus_3-neon@2x.png",
  "monsters/krampus_4.png": "monsters/krampus_4-neon@2x.png",
  "monsters/krampus_5.png": "monsters/krampus_5-neon@2x.png",
  "monsters/krampus_6.png": "monsters/krampus_6-neon@2x.png",
};

/** Layout override enabling the 8-frame living idle loop while preserving every cell, anchor, and battle timing. */
export const KRAMPUS_NEON_LAYOUTS: Readonly<Record<string, SheetLayoutOverride>> = Object.fromEntries(
  Object.values(KRAMPUS_SPRITES).map((sheet) => [
    sheet.file,
    {
      rows: KRAMPUS_NEON_ROWS,
      strikeFrame: KRAMPUS_STRIKE_FRAME,
      animations: {
        ...sheet.animations,
        idle: KRAMPUS_NEON_IDLE,
      },
    },
  ]),
);

/** Whether the page address explicitly asks for the dev Krampus 3D trial (`?krampus3d=1`). */
export const krampusNeonRequested = (search: string = pageSearch()): boolean =>
  new URLSearchParams(search).get("krampus3d") === "1";

/** Whether the dev Krampus 3D trial is active: development build AND `?krampus3d=1`. */
export const krampusNeonOn = (search: string = pageSearch(), dev: boolean = import.meta.env.DEV): boolean =>
  dev && krampusNeonRequested(search);

/** Rebuilt 3D Krampus sheet for an original file when the dev switch is on; else undefined. */
export const krampusNeonSheet = (file: string, search?: string): string | undefined =>
  import.meta.env.DEV && krampusNeonOn(search) ? KRAMPUS_NEON_SHEETS[file] : undefined;

/** Rebuilt 3D Krampus layout when the dev switch is on and this file is Krampus; else undefined. */
export const krampusNeonLayouts = (
  file: string,
  search?: string,
): Readonly<Record<string, SheetLayoutOverride>> | undefined =>
  import.meta.env.DEV && krampusNeonOn(search) && KRAMPUS_NEON_LAYOUTS[file] ? KRAMPUS_NEON_LAYOUTS : undefined;
