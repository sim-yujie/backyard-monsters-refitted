import type { WastelandState, WastelandYard, WastelandYardStatus } from "@/api/wasteland";

/**
 * The Frozen Wasteland's map, drawn (Frostmaw's Christmas event; the server's
 * rules are `services/wasteland/wasteland.ts`): where each of the 43 yards
 * sits on the snowflake, what it is called, and the words the screen shows.
 * Pure, so it is tested without a page.
 *
 * Positions are in units of the snowflake's outer radius (the tip leaves at
 * 1), x right, y down, the throne in the middle, arm 0 pointing up and the
 * arms going round clockwise. Round 2 (owner, 9 Dec 2026: "too messy and
 * clumped together ... i cant see the snowflake pattern") spreads them as a
 * real snowflake: each arm a spine from the throne to its tip, the inner
 * junction and outer junction on it, the inner leaves and the outer side
 * leaves on short branches that point outwards at about 60 degrees off the
 * spine, as a snow crystal's do, each look in its own layout
 * ({@link SNOWFLAKE_LAYOUTS}); in every one the closest two yards stand at
 * least 0.2 apart, so at the default zoom every yard has room for its mark.
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Where each ring stands: radius from the throne, and the side yards' angle off their arm's spine (degrees). */
export interface SnowflakeLayout {
  readonly innerJunction: number;
  readonly innerLeaf: { readonly r: number; readonly off: number };
  readonly outerJunction: number;
  readonly outerLeaf: { readonly r: number; readonly off: number };
  readonly tip: number;
}

/**
 * The three round-2 layouts (Codex stand-in for neon, 9 Dec 2026,
 * `docs/design/wasteland-map/codex-standin-advice-r2.md`), each with the
 * closest two yards at least 0.2 of the radius apart:
 * - `marches`: six even arms (closest 0.24, inner leaves of neighbouring arms);
 * - `seal`: the inner rings pushed out, a roomy throne chamber, three-pronged
 *   crowns (closest 0.22, a tip to its outer junction);
 * - `expanse`: long arms with wide-open leaf fans (closest 0.22).
 * The critique's round 1 (`docs/design/wasteland-map/codex-standin-critique-r1.md`)
 * moved every look's inner yards 15-20% further from the throne.
 */
export const SNOWFLAKE_LAYOUTS = {
  marches: { innerJunction: 0.32, innerLeaf: { r: 0.53, off: 17 }, outerJunction: 0.71, outerLeaf: { r: 0.88, off: 16 }, tip: 1 },
  seal: { innerJunction: 0.4, innerLeaf: { r: 0.62, off: 13 }, outerJunction: 0.78, outerLeaf: { r: 0.94, off: 14 }, tip: 1 },
  expanse: { innerJunction: 0.29, innerLeaf: { r: 0.5, off: 17 }, outerJunction: 0.71, outerLeaf: { r: 0.89, off: 15 }, tip: 1 },
} as const satisfies Record<string, SnowflakeLayout>;

export type SnowflakeLayoutName = keyof typeof SNOWFLAKE_LAYOUTS;

/** The angle a side branch leaves its arm's spine at (degrees): a snow crystal's. */
const BRANCH_ANGLE = 55;

const armAngle = (arm: number): number => ((-90 + 60 * arm) * Math.PI) / 180;
/** The point `radius` out from the throne, `degrees` off arm `arm`'s spine. */
export const polar = (arm: number, radius: number, degrees = 0): Point => {
  const a = armAngle(arm) + (degrees * Math.PI) / 180;
  return { x: Math.cos(a) * radius, y: Math.sin(a) * radius };
};

const round = (point: Point): Point => ({ x: Math.round(point.x * 1000) / 1000, y: Math.round(point.y * 1000) / 1000 });

type Placed = Pick<WastelandYard, "ring" | "arm" | "place">;

/** A side yard's radius and angle off its spine; null for the spine's yards and the throne. */
const side = (yard: Placed, layout: SnowflakeLayout): { readonly r: number; readonly off: number } | null => {
  if (yard.ring === 0 && yard.place !== 1) return { r: layout.outerLeaf.r, off: yard.place === 0 ? -layout.outerLeaf.off : layout.outerLeaf.off };
  if (yard.ring === 2) return { r: layout.innerLeaf.r, off: yard.place === 0 ? -layout.innerLeaf.off : layout.innerLeaf.off };
  return null;
};

/** Where a yard sits on the snowflake drawn in `layout`. */
export const yardPoint = (yard: Placed, layout: SnowflakeLayoutName = "marches"): Point => {
  if (yard.ring === 4 || yard.arm === null) return { x: 0, y: 0 };
  const shape = SNOWFLAKE_LAYOUTS[layout];
  const off = side(yard, shape);
  if (off) return round(polar(yard.arm, off.r, off.off));
  if (yard.ring === 0) return round(polar(yard.arm, shape.tip));
  return round(polar(yard.arm, yard.ring === 1 ? shape.outerJunction : shape.innerJunction));
};

/**
 * Where a side yard's branch leaves its arm's spine, for drawing the crystal
 * (the branch points outwards at {@link BRANCH_ANGLE} to the spine, as a snow
 * crystal's do); null for a yard on the spine (the junctions, the tip) and
 * the throne.
 */
export const branchStem = (yard: Placed, layout: SnowflakeLayoutName = "marches"): Point | null => {
  if (yard.arm === null || yard.ring === 4) return null;
  const off = side(yard, SNOWFLAKE_LAYOUTS[layout]);
  if (!off) return null;
  const a = (Math.abs(off.off) * Math.PI) / 180;
  const along = off.r * Math.cos(a) - (off.r * Math.sin(a)) / Math.tan((BRANCH_ANGLE * Math.PI) / 180);
  return round(polar(yard.arm, along));
};

/** The yard nearest `point` within `reach` (map units), for taps that miss a yard's mark by a little. */
export const nearestYard = <T extends Placed>(yards: readonly T[], point: Point, reach: number, layout: SnowflakeLayoutName = "marches"): T | null => {
  let best: T | null = null;
  let bestDistance = reach;
  for (const yard of yards) {
    const at = yardPoint(yard, layout);
    const distance = Math.hypot(at.x - point.x, at.y - point.y);
    if (distance <= bestDistance) {
      best = yard;
      bestDistance = distance;
    }
  }
  return best;
};

/** The lines of the snowflake: each yard to the yards it feeds. */
export const snowflakeLinks = (yards: readonly WastelandYard[]): { readonly from: string; readonly to: string }[] =>
  yards.flatMap((yard) => yard.fedBy.map((from) => ({ from, to: yard.baseid })));

const RING_WORD = ["Drift", "Gate", "Hollow", "Keep"] as const;

/** A yard's name on the map: "Drift 4", "Gate 2", … "Ice Throne". Numbered round the snowflake from the top. */
export const yardName = (yard: Pick<WastelandYard, "ring" | "arm" | "place">): string => {
  if (yard.ring === 4 || yard.arm === null) return "Ice Throne";
  const perArm = [3, 1, 2, 1][yard.ring] ?? 1;
  return `${RING_WORD[yard.ring]} ${yard.arm * perArm + yard.place + 1}`;
};

/** What a ring is, for the card. */
export const RING_KIND_WORDS = ["Outer leaf", "Outer junction", "Inner leaf", "Inner junction", "The throne"] as const;

/** The status's words. */
export const STATUS_WORDS: Readonly<Record<WastelandYardStatus, string>> = {
  cleared: "Cleared",
  open: "Open",
  locked: "Locked",
  waiting: "Opens soon",
};

/** "1d 4h", "3h 20m", "12m": the time from `now` to `at`. */
export const timeLeft = (at: number, now: number): string => {
  const seconds = Math.max(0, Math.floor(at - now));
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${Math.max(1, minutes)}m`;
};

/** When a yard's ring opens, from the answer; null once it has. */
export const opensAt = (state: Pick<WastelandState, "rings" | "now">, yard: Pick<WastelandYard, "ring">): number | null => {
  const at = state.rings.find((ring) => ring.ring === yard.ring)?.opensAt ?? null;
  return at !== null && at > state.now ? at : null;
};

/** The next ring still to open, and when; null once all are open. */
export const nextRing = (state: Pick<WastelandState, "rings" | "now">): { readonly name: string; readonly at: number } | null => {
  const next = state.rings.find((ring) => ring.opensAt > state.now);
  return next ? { name: next.name, at: next.opensAt } : null;
};

/** How many yards are cleared, of 43. */
export const clearedCount = (state: Pick<WastelandState, "yards">): number =>
  state.yards.filter((yard) => yard.status === "cleared").length;

/**
 * The map header's goal after "n/43 cleared" (patch 11.10, owner 16 Dec 2026):
 * "Clear inward to the Ice Throne" until it falls (it used to stay at 43/43),
 * then the unclaimed Krampus on the player's own map, then that it fell.
 */
export const goalWords = (state: Pick<WastelandState, "throne" | "owner">): string => {
  if (!state.throne.cleared) return "Clear inward to the Ice Throne";
  if (!state.owner && !state.throne.claimed) return "Claim Krampus at the Ice Throne";
  return "The Ice Throne has fallen";
};

/** The line under a yard on its card: why it cannot be attacked yet, or how damaged it is. */
export const yardLine = (state: Pick<WastelandState, "rings" | "now" | "yards">, yard: WastelandYard): string => {
  if (yard.status === "cleared") return "Cleared. Its loot is yours.";
  if (yard.status === "waiting") {
    const at = opensAt(state, yard);
    return at === null ? "Opens soon." : `Opens in ${timeLeft(at, state.now)}.`;
  }
  if (yard.status === "locked") {
    const left = yard.fedBy
      .map((baseid) => state.yards.find((one) => one.baseid === baseid))
      .filter((one): one is WastelandYard => one !== undefined && one.status !== "cleared");
    return `Clear ${left.map(yardName).join(", ")} first.`;
  }
  return yard.damage ? `${yard.damage}% damaged. Damage stays between attacks.` : "Untouched.";
};

/** The yard's difficulty in skulls, 1-5. */
export const toughnessSkulls = (toughness: number): string => "☠".repeat(Math.max(1, Math.min(5, Math.floor(toughness))));

/** The day of the run a ring opens on, 1 = the run's first day; null without a run. */
export const ringDay = (state: Pick<WastelandState, "rings" | "startsAt" | "daySeconds">, ring: number): number | null => {
  const at = state.rings.find((one) => one.ring === ring)?.opensAt;
  // A day is the server's: a real one, or a dev server's fast Frostmaw day.
  return at === undefined || state.startsAt === null ? null : Math.floor((at - state.startsAt) / (state.daySeconds ?? 86_400)) + 1;
};

/** A ring's yards cleared and in all. */
export const ringProgress = (state: Pick<WastelandState, "yards">, ring: number): { readonly cleared: number; readonly of: number } => {
  const yards = state.yards.filter((yard) => yard.ring === ring);
  return { cleared: yards.filter((yard) => yard.status === "cleared").length, of: yards.length };
};

/** One arm's seven yards, outside in: 3 outer leaves, its outer junction, 2 inner leaves, its inner junction. */
export const armYards = (state: Pick<WastelandState, "yards">, arm: number): WastelandYard[] =>
  state.yards.filter((yard) => yard.arm === arm).sort((a, b) => a.ring - b.ring || a.place - b.place);

/** An arm's progress: cleared and open counts of its seven. */
export const armProgress = (state: Pick<WastelandState, "yards">, arm: number): { readonly cleared: number; readonly open: number } => {
  const yards = armYards(state, arm);
  return { cleared: yards.filter((yard) => yard.status === "cleared").length, open: yards.filter((yard) => yard.status === "open").length };
};

/** The yards that may be attacked now, the most damaged first (a returning player finishes what they started). */
export const readyYards = (state: Pick<WastelandState, "yards">): WastelandYard[] =>
  state.yards.filter((yard) => yard.status === "open").sort((a, b) => (b.damage ?? 0) - (a.damage ?? 0) || b.ring - a.ring);

/** Roman numerals for the six arms. */
export const ARM_NAMES = ["I", "II", "III", "IV", "V", "VI"] as const;
