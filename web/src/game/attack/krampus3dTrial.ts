import { champ3dOn } from "./champ3dSwitch";

/**
 * Krampus in 3D: level 6's sheet rendered in Blender from a rigged 3D model
 * of the armoured look, drawn in place of the painted Modern sheet
 * (`champ3dSwitch.ts`: always, unless the address says `?champ3d=0`; never on
 * the Classic look). Level 6 only (owner, 29 Nov 2026): levels 1-5 keep
 * their paintings until each level has its own model.
 *
 * The sheet is today's grid exactly (`krampusSprites.ts`: 8 headings, 24
 * rows, the same cell and anchor, the blow on attack frame 5 and the slam on
 * stomp frame 6), at 2x with `@1.5x` and 1x Quality copies, so the table row
 * and `KRAMPUS_LAYOUTS` serve it unchanged: only the picture differs. Built
 * by `art3d/krampus/scripts`. By original file.
 */
export const KRAMPUS_3D_SHEETS: Readonly<Record<string, string>> = {
  "monsters/krampus_6.png": "monsters/krampus_6-3d@2x.png",
};

/** Krampus's 3D sheet for an original file, unless the address turns the 3D champions off; else undefined. */
export const krampus3dSheet = (file: string, search?: string): string | undefined =>
  champ3dOn(search) ? KRAMPUS_3D_SHEETS[file] : undefined;
