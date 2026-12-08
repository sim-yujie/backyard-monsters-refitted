import type { WastelandState, WastelandYard, WastelandYardStatus } from "@/api/wasteland";

/**
 * The Frozen Wasteland's map, drawn (Frostmaw's Christmas event; the server's
 * rules are `services/wasteland/wasteland.ts`): where each of the 43 yards
 * sits on the snowflake, what it is called, and the words the screen shows.
 * Pure, so it is tested without a page.
 *
 * Positions are in a square of -1..1 (x right, y down), the throne in the
 * middle, arm 0 pointing up and the arms going round clockwise. On each arm's
 * spine: the inner junction, then the outer junction, then the arm's tip leaf;
 * the other leaves branch off the junction they feed.
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

const INNER_JUNCTION = 0.32;
const OUTER_JUNCTION = 0.62;
const TIP = 0.9;
/** How far a side leaf stands from its junction, and at what angle off the arm. */
const INNER_BRANCH = { length: 0.2, angle: 58 };
const OUTER_BRANCH = { length: 0.24, angle: 52 };

const armAngle = (arm: number): number => ((-90 + 60 * arm) * Math.PI) / 180;
const along = (arm: number, radius: number): Point => ({ x: Math.cos(armAngle(arm)) * radius, y: Math.sin(armAngle(arm)) * radius });
const branch = (arm: number, radius: number, length: number, degrees: number): Point => {
  const from = along(arm, radius);
  const angle = armAngle(arm) + (degrees * Math.PI) / 180;
  return { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length };
};

const round = (point: Point): Point => ({ x: Math.round(point.x * 1000) / 1000, y: Math.round(point.y * 1000) / 1000 });

/** Where a yard sits on the snowflake. */
export const yardPoint = (yard: Pick<WastelandYard, "ring" | "arm" | "place">): Point => {
  if (yard.ring === 4 || yard.arm === null) return { x: 0, y: 0 };
  const arm = yard.arm;
  switch (yard.ring) {
    case 0:
      // Outer leaves: the arm's tip, then one each side of the outer junction.
      if (yard.place === 1) return round(along(arm, TIP));
      return round(branch(arm, OUTER_JUNCTION, OUTER_BRANCH.length, yard.place === 0 ? -OUTER_BRANCH.angle : OUTER_BRANCH.angle));
    case 1:
      return round(along(arm, OUTER_JUNCTION));
    case 2:
      return round(branch(arm, INNER_JUNCTION, INNER_BRANCH.length, yard.place === 0 ? -INNER_BRANCH.angle : INNER_BRANCH.angle));
    default:
      return round(along(arm, INNER_JUNCTION));
  }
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
export const ringDay = (state: Pick<WastelandState, "rings" | "startsAt">, ring: number): number | null => {
  const at = state.rings.find((one) => one.ring === ring)?.opensAt;
  return at === undefined || state.startsAt === null ? null : Math.floor((at - state.startsAt) / 86_400) + 1;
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
