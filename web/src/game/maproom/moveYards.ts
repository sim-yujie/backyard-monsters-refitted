import { isPlayerCell, type MapCell } from "@/api/types";
import { formatCountdown } from "@/ui/format";
import { RESOURCE_KEYS, type ResourceKey } from "@/ui/resourceIcon";

/**
 * Moving between the player's own yards on Map Room 2 (outposts WP7, #186):
 * "Move main yard here" on an own outpost, and reading an own cell's monsters
 * (the yard card, the relocate warning). Moving monsters between yards is the
 * map's move mode since beta 9 (`transferPlan.ts`, `ui/maproom/TransferMode.ts`).
 * Pure: the texts and the monster sums. The price is the rule both sides share
 * (`rules/movePrice.ts`); the server checks all of it again (`migrateBase.ts`, `transferBatch.ts` and `transferRules.ts`).
 */

/* ── Move main yard here (`PopupRelocateMe.as`) ───────────────────────── */

/** Flash's words (`english.json`), kept as the owner decided (2026-09-28). */
export const RELOCATE_TEXT = {
  button: "Move here",
  title: "Move Main Yard Here",
  warning:
    "Relocating your yard to this outpost will destroy the outpost and all buildings on it. " +
    "Wild Monsters will claim your old main yard location.",
  lost: "The monsters living here are lost with the outpost:",
  noneLost: "No monsters live here, so none are lost.",
  shinyLocked: "Your Shiny is locked.",
  noPool: "Your resources could not be read. Close this and try again.",
  busy: "Relocating Main Yard...",
  problem: "There was a problem relocating your yard: ",
  free: "Free move",
  useFree: "Use free move",
} as const;

/** The free move's end (patch 13.1), in the player's own time: "You can use it once, until 8 January 2027, 14:30." */
export const freeMoveText = (until: number): string => {
  const end = new Date(until * 1000);
  const day = end.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const time = end.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return `You can use it once, until ${day}, ${time}.`;
};

/** Flash's `movebase_warning`: "You have already moved your main yard. Try again in 5h 3m". */
export const cooldownText = (cantMoveTill: number, now: number): string =>
  `You have already moved your main yard. Try again in ${formatCountdown(Math.max(1, cantMoveTill - now))}`;

/** One monster type and how many. */
export interface MonsterCount {
  readonly id: string;
  readonly count: number;
}

/** A yard's housed monsters from its map cell (`m.housed`), for the player's own cells only. */
export const housedOf = (payload: MapCell | undefined): Record<string, number> => {
  if (!payload || !isPlayerCell(payload)) return {};
  const housed = payload.m?.["housed"];
  const counts: Record<string, number> = {};
  if (typeof housed !== "object" || housed === null) return counts;
  for (const [id, raw] of Object.entries(housed as Record<string, unknown>)) {
    const count = Math.floor(Number(raw));
    if (Number.isFinite(count) && count > 0) counts[id] = count;
  }
  return counts;
};

/** A yard's housing capacity from its map cell (`m.space`, which the server's catch-up keeps). */
export const spaceOf = (payload: MapCell | undefined): number => {
  if (!payload || !isPlayerCell(payload)) return 0;
  const space = Number(payload.m?.["space"]);
  return Number.isFinite(space) && space > 0 ? space : 0;
};

/** The housed monsters as a list, in roster order (`C1`, `C2`, ... `C19`, then the rest). */
export const countsList = (housed: Readonly<Record<string, number>>): MonsterCount[] =>
  Object.entries(housed)
    .filter(([, count]) => count > 0)
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => rosterOrder(a.id) - rosterOrder(b.id) || a.id.localeCompare(b.id));

const rosterOrder = (id: string): number => {
  const match = /^C(\d+)$/.exec(id);
  return match ? Number(match[1]) : 1_000;
};

/** The resources the player holds less of than the price, in the bar's order. */
export const shortOf = (
  held: Readonly<Record<string, number | undefined>> | null | undefined,
  price: number,
): ResourceKey[] => RESOURCE_KEYS.filter((key) => !(Number(held?.[key] ?? 0) >= price));
