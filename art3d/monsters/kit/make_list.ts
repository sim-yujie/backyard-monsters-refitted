/**
 * Prints the layout table of every normal monster as the Modern look draws it
 * (run: `bun art3d/monsters/kit/make_list.ts`), and writes kit/layouts.json,
 * which the render, pack and check scripts read. Source of truth: the game's
 * own tables (monsterSpriteData.ts, monsterSprites.ts, monsterSkins.ts).
 */
import { writeFileSync } from "node:fs";
import { MONSTER_SPRITES } from "../../../web/src/game/attack/monsterSpriteData";
import { MIRRORED_HEADINGS, REPAINTED_SHEETS, REPAINT_LAYOUTS, flyerAltitude } from "../../../web/src/game/attack/monsterSprites";
import { monsterRange } from "../../../web/src/game/combat/rules/stats";
import { FROST_MONSTERS } from "../../../web/src/game/attack/monsterSkins";
import { projectileStyle } from "../../../web/src/game/attack/creepFx";
import { monsterEntry } from "../../../web/src/game/monsters/monsterCatalogue";


const out: Record<string, unknown> = {};
for (const [id, s] of Object.entries(MONSTER_SPRITES)) {
  if (!/^(I?C\d+)(Gold)?$/.test(id)) continue;
  const l = REPAINT_LAYOUTS[s.file]!;
  const painting = REPAINTED_SHEETS[s.file];
  if (!painting) { console.log("no painting:", id, s.file); continue; }
  const row = {
    id,
    name: monsterEntry(id)?.name ?? (id === "C12Gold" ? "D.A.V.E. (gold, max level)" : id),
    baseFile: s.file,
    painting,
    scale: Number(/@(\d+)x/.exec(painting)![1]),
    cellW: l.frameWidth ?? s.frameWidth,
    cellH: l.frameHeight ?? s.frameHeight,
    anchorX: l.anchorX ?? s.anchorX,
    anchorY: l.anchorY ?? s.anchorY,
    columns: l.columns ?? s.columns,
    directions: s.directions,
    directionOffset: s.directionOffset,
    mirroredHeadings: MIRRORED_HEADINGS.has(s.file),
    rows: l.rows ?? s.rows,
    animations: l.animations ?? s.animations,
    strikeFrame: l.strikeFrame,
    movement: s.movement,
    shadowSheet: s.shadow,
    altitude: s.movement === "fly" ? flyerAltitude(id) : 0,
    frost: FROST_MONSTERS.has(id),
    range: monsterRange(id, 1),
    projectile: monsterRange(id, 1) > 40 ? projectileStyle(id) : null,
  };
  out[id] = row;
  console.log(JSON.stringify(row));
}
writeFileSync(new URL("./layouts.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
