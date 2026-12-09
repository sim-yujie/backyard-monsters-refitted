import { YARD_MARGIN, toIso, yardSize } from "@/game/yard/YardGrid";

/**
 * The Frostmaw portal (the Frozen Rift; Frostmaw's Christmas event): opens
 * once the chain's step 5 has landed and stays till the event ends. A tap on
 * it opens the Frozen Wasteland's map (`game/yard/plugins/frozenRift.ts`).
 *
 * Owner, 9 Dec 2026: "Portal can we make one similar to inferno cavern, but
 * north of the 2d blueprint map, similar to where the trojan horse is, but
 * further back". So it is painted (Codex), a frost cousin of Moloch's cave
 * (`inferno/CaveSprite.ts`), and stands at a fixed spot far out on the grass
 * north of the plot: "north" as the Yard Planner's flat blueprint draws the
 * yard (up the screen there is yard y going down), where the Trojan Horse
 * waits (`X -70, Y -800`, `server/src/services/raids/trojanHorse.ts`), and
 * further back than it. In the isometric yard that is up and to the right of
 * the plot's top corner.
 *
 * ROUND 2 PROTOTYPE: four painted takes (`?wrift=a|b|c|d`), each in the
 * Modern and the Classic look, for the owner's pick.
 */

/** Its spot, yard units: straight behind the Trojan Horse's (`-70, -800`), 400 further north. */
export const RIFT_SPOT = { x: -70, y: -1200 } as const;

export type RiftTake = "a" | "b" | "c" | "d";
export const RIFT_TAKES: readonly RiftTake[] = ["a", "b", "c", "d"];

/** One take's picture in a look: the @2x file and where its top left sits from the spot, in world px (1x). */
export interface RiftArt {
  readonly file: string;
  readonly x: number;
  readonly y: number;
}

/**
 * Takes drawn mirrored (left for right round the spot). Owner, 9 Dec 2026, on
 * take A: "A but flip it so that the opening is facing the yard". Painted, A's
 * mouth looks down-right, away from the yard (which lies down-left of the
 * spot); mirrored, it looks down-left, at the yard. Its picture is centred on
 * the spot (316 wide from -158), so it stays where it stood.
 */
export const RIFT_MIRRORED: ReadonlySet<RiftTake> = new Set<RiftTake>(["a"]);

/**
 * The painted takes, `server/public/assets/buildings/frostportal/` (cut by
 * `art-samples/frost-portal/make.sh`), painted by Codex: A Ram-Skull
 * Glacier Bastion, B The Mammoth's Broken Jaw, C Frostmaw Siege Gate, D
 * Black-Ice Burial Cairn (B-D as the critique revised them). Each 316-350 px
 * wide, near the Inferno Cavern at its biggest (363), its foot on the spot.
 */
export const RIFT_ART: Readonly<Record<RiftTake, { readonly modern: RiftArt; readonly classic: RiftArt }>> = {
  a: { modern: { file: "top.a.modern@2x.webp", x: -158, y: -219 }, classic: { file: "top.a.classic@2x.webp", x: -158, y: -219 } },
  b: { modern: { file: "top.b.modern@2x.webp", x: -175, y: -222 }, classic: { file: "top.b.classic@2x.webp", x: -175, y: -220 } },
  c: { modern: { file: "top.c.modern@2x.webp", x: -175, y: -222 }, classic: { file: "top.c.classic@2x.webp", x: -174, y: -221 } },
  d: { modern: { file: "top.d.modern@2x.webp", x: -175, y: -222 }, classic: { file: "top.d.classic@2x.webp", x: -175, y: -221 } },
};

/** The biggest any take is drawn, world px round the spot: for the yard's grass to hold it and the camera to reach it. */
export const RIFT_BOX = { left: -190, right: 190, top: -300, bottom: 50 } as const;

/** Its tap box round the spot, in world px: the painted portal. */
export const RIFT_TAP = { left: -150, right: 150, top: -260, bottom: 40 } as const;

/** Grass beyond the portal, so the camera brings it well clear of the HUD even zoomed out. */
const RIFT_HEADROOM = 360;

/**
 * The main yard's margin while the portal shows: the world grows to hold
 * it, as it does for Moloch's cave (`inferno/cave.ts` `caveYardMargin`).
 */
export const riftYardMargin = (expansionLevel: number): number => {
  const [width, height] = yardSize(expansionLevel);
  const extentX = (width + height) / 2;
  const extentY = extentX / 2;
  const origin = toIso(RIFT_SPOT.x, RIFT_SPOT.y);
  const needX = origin.x + RIFT_BOX.right - extentX;
  const needY = -(origin.y + RIFT_BOX.top) - extentY;
  return Math.max(YARD_MARGIN, Math.ceil(Math.max(needX, needY) + RIFT_HEADROOM));
};

/** The take on show: `?wrift=a|b|c|d`, else the one kept, else `a`. Gone once the owner picks. */
export const riftTake = (): RiftTake => {
  try {
    const asked = new URLSearchParams(globalThis.location?.search ?? "").get("wrift");
    if (asked && (RIFT_TAKES as readonly string[]).includes(asked)) {
      globalThis.localStorage?.setItem("bymr.wrift", asked);
      return asked as RiftTake;
    }
    const kept = globalThis.localStorage?.getItem("bymr.wrift");
    if (kept && (RIFT_TAKES as readonly string[]).includes(kept)) return kept as RiftTake;
  } catch {
    // Storage blocked: the default.
  }
  return "a";
};
