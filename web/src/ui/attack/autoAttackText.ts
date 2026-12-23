import type { AutoAttackPlanResponse, PlanShortfall, PlanSummary, RepeatAllowance, YardLabel } from "@/api/autoAttack";
import { ApiError, NetworkError } from "@/api/http";
import { championName, monsterName } from "@/ui/attack/ArmyPanel";
import { BOMBS } from "@/game/combat/rules";
import { bombSize } from "./bombSize";
import { formatShort } from "@/ui/format";

/**
 * What auto-attack says (issue #221): which attack a camp's Repeat attack
 * repeats, what it brings, what is missing, and why it was refused. Pure, so
 * the cell panel, the confirm sheet and the result screen say it the same way.
 */

/** "just now", "5 min ago", "2 h ago", "3 days ago". */
export const agoText = (seconds: number): string => {
  const span = Math.max(0, Math.floor(seconds));
  if (span < 60) return "just now";
  if (span < 3_600) return `${Math.floor(span / 60)} min ago`;
  if (span < 86_400) return `${Math.floor(span / 3_600)} h ago`;
  const days = Math.floor(span / 86_400);
  return days === 1 ? "1 day ago" : `${days} days ago`;
};

/**
 * Which attack this repeats (owner, #221: "the button says which attack it
 * repeats"): "Repeats your attack on the Kozu camp at 240, 208, 2 h ago".
 * The same camp says "on this camp".
 *
 * @param plan - The plan.
 * @param baseid - The camp the button is on.
 * @param nowSeconds - Local unix seconds.
 */
export const planSourceText = (plan: PlanSummary, baseid: string, nowSeconds: number): string => {
  const where =
    plan.recordedOn.baseid === baseid
      ? "this camp"
      : `the ${plan.tribe} camp at ${plan.recordedOn.x}, ${plan.recordedOn.y}`;
  return `Repeats your attack on ${where}, ${agoText(nowSeconds - plan.recordedAt)}`;
};

/** What a catapult flings, by resource: goo is the Goo Jam (beta 13). */
const RESOURCE_WORDS: Readonly<Record<number, string>> = { 1: "twigs", 2: "pebbles", 3: "putty", 4: "goo jam" };

/**
 * "Catapult, big twigs": one of the Catapult's shots in words (screen
 * readers, the camp panel). Repeat attack never says "bomb" (owner, 20 Nov
 * 2026: "it's not bombs but catapult").
 */
export const catapultLabel = (id: string): string => {
  const resource = BOMBS.find((one) => one.id === id)?.resource ?? 1;
  const size = bombSize(id).toLowerCase();
  return `Catapult, ${size ? `${size} ` : ""}${RESOURCE_WORDS[resource] ?? "resources"}`;
};

/**
 * Putty as short as it reads: "2.5M", "850K". A shortfall rounds UP, so
 * "1.3M short" is never less than what is missing.
 */
export const puttyAmount = (value: number, round: "down" | "up" = "down"): string => {
  const whole = Math.max(0, Math.ceil(value));
  if (round === "down" || whole < 1_000) return formatShort(whole);
  const unit = whole < 1_000_000 ? 1_000 : whole < 1_000_000_000 ? 1_000_000 : 1_000_000_000;
  const word = unit === 1_000 ? "K" : unit === 1_000_000 ? "M" : "B";
  return `${Math.ceil(whole / (unit / 10)) / 10}${word}`;
};

/** The fee, for a tooltip and a screen reader. */
export const feeLabel = (fee: number): string => `Repeat fee: ${fee.toLocaleString("en-US")} putty`;

/** One missing thing, as the button and the sheet list it. */
export const shortfallText = (item: PlanShortfall): string => {
  switch (item.kind) {
    case "monster":
      // Counted over every yard the monsters could move in from; the owner's
      // own words, "Pokey: 12 short" (Smart Repeat attack, 16 Nov 2026).
      return `${monsterName(item.id)}: ${(item.need - item.have).toLocaleString("en-US")} short`;
    case "champion": {
      const name = championName(item.t);
      if (item.reason === "hurt") return `${name} has no health left`;
      if (item.reason === "away") return `${name} is not ready (frozen or away)`;
      return `${name}: you no longer have this champion`;
    }
    case "fee":
      // The owner's words, "Putty: 1.2M short" (20 Nov 2026).
      return `Putty: ${puttyAmount(item.need - item.have, "up")} short`;
    case "bomb":
      if (item.reason === "catapult") return `${catapultLabel(item.id)}: your Catapult is too low`;
      if (item.reason === "cost") return `${catapultLabel(item.id)}: not enough resources to fire it`;
      return `${catapultLabel(item.id)}: not available`;
  }
};

/**
 * The refusal when the plan's biggest fling is more than the Flinger in range
 * holds now (patch 10.1, owner 4 Dec 2026): the room grows with the Flinger's
 * level, and a plan recorded under a bigger room is never trimmed.
 */
export const overRoomText = (over: { readonly biggest: number; readonly room: number }): string =>
  `This plan flings ${over.biggest.toLocaleString("en-US")} but your Flinger holds ${over.room.toLocaleString("en-US")}. ` +
  "Attack a fresh camp once by hand to record a new plan.";

/**
 * Why Repeat attack is greyed out, or null when it can run. The missing
 * things are listed in full by {@link shortfallText}; this is the one line.
 */
export const repeatRefusal = (answer: AutoAttackPlanResponse, context: "sheet" | "panel" = "sheet"): string | null => {
  if (!answer.plan) return null;
  if (answer.repeats && answer.repeats.left <= 0) return capReachedText(answer.repeats);
  if (answer.underAttack) return "Someone else is attacking this camp right now.";
  if (answer.outOfRange) return "This camp is out of your Flingers' range.";
  if (answer.overRoom) return overRoomText(answer.overRoom);
  if (answer.missing.length > 0) return missingHeadline(answer.missing, context);
  if (answer.noRoom) return NO_ROOM_TEXT;
  if ((answer.shielded?.length ?? 0) > 0) return SHIELDED_REPEAT_TEXT;
  return null;
};

/* ── Repeat attack's cap (owner, beta 12): 100 in any rolling 23 hours ─── */

/** The meter's label in the camp window. */
export const REPEATS_LEFT_LABEL = "Repeats left";
export const repeatsLeftLabel = (repeats: Pick<RepeatAllowance, "daily">): string =>
  repeats.daily ? "Attacks left today" : REPEATS_LEFT_LABEL;

/**
 * A wait in hours and minutes, rounded up to the minute so it never reads 0:
 * "2h 10m", "3h", "45m", "1m".
 */
export const waitText = (seconds: number): string => {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
};

/** "73 / 100" */
export const repeatsCountText = (repeats: RepeatAllowance): string => `${repeats.left} / ${repeats.cap}`;

/** The meter's small line: "Next one back in 2h 10m"; null when none is used (100 / 100). */
export const nextRepeatBackText = (repeats: RepeatAllowance, nowSeconds: number): string | null =>
  repeats.nextBackAt === null || repeats.left >= repeats.cap
    ? null
    : `${repeats.daily ? "Resets" : "Next one back"} in ${waitText(repeats.nextBackAt - nowSeconds)}`;

/** The greyed button at 0 left: "Next Repeat in 2h 10m". */
export const nextRepeatButtonText = (repeats: RepeatAllowance, nowSeconds: number): string =>
  repeats.nextBackAt === null ? "No Repeats left" : `Next Repeat in ${waitText(repeats.nextBackAt - nowSeconds)}`;

/**
 * Why Repeat attack is greyed at 0 left; the time is on the button and the
 * meter. Short, so it fits whole on an upright phone (owner, 16 Dec: "shorten it").
 */
export const capReachedText = (repeats: Pick<RepeatAllowance, "cap" | "daily">): string =>
  repeats.daily ? `All ${repeats.cap} attacks used today.` : `All ${repeats.cap} Repeats used. Attack by hand.`;

/**
 * The refusal when only the player's shielded outposts could fling the army
 * (desk card pvp-war1): Repeat attack never ends a shield on its own; an
 * attack by hand asks first.
 */
export const SHIELDED_REPEAT_TEXT = "Needs your shielded outposts. Attack by hand to use them.";

/* ── Smart Repeat attack (owner, 16 Nov 2026) ─────────────────────────── */

/**
 * The refusal when the only thing short is putty: the fee and the Catapult's
 * putty shots together (astra, round 2: "for the fee" read as if the fee
 * alone were too dear).
 */
export const NOT_ENOUGH_PUTTY = "Not enough putty.";

/** The refusal when the army could be gathered but not housed in range. */
export const NO_ROOM_TEXT = "Not enough Monster Housing in range.";

/** Under {@link NO_ROOM_TEXT}: the space the monsters that would move in take. */
export const ROOM_NEED_TEXT = (need: number): string => `Incoming monsters need ${need.toLocaleString("en-US")} space.`;

/** The confirm sheet's button when monsters move first. */
export const MOVE_AND_ATTACK = "Move and attack";

/** Over the confirm sheet again, when the server's plan changed since the player looked. */
export const MOVES_CHANGED = "Your yards changed. Here is the new plan.";

/** Over the confirm sheet again, when the plan itself (or its fee) changed since the window showed it (patch 10.1). */
export const PLAN_CHANGED = "Your plan changed. Check it again.";

/** "Main yard" or "Outpost". */
export const yardName = (label: YardLabel | undefined): string => (label?.main ? "Main yard" : "Outpost");

/** "244, 208": where a yard sits. */
export const yardPlace = (label: YardLabel | undefined): string => (label ? `${label.x}, ${label.y}` : "");

/** The camp panel's line when Repeat attack moves monsters in first. */
export const movesLineText = (moves: number): string =>
  moves === 1 ? "1 move needed" : `${moves} moves needed`;

/* ── Why an attack would not save a Repeat plan (patch 8.3, owner's B) ────
 * A plan is saved only from a hand attack with monsters (or a champion) on
 * a camp nobody damaged before it (owner, 22 Nov 2026, patch 8.2). The camp
 * panel says so before the attack, from the server's `fresh` flag, and the
 * Attack over box after it. Words from neon (23 Nov 2026): "Repeat plan"
 * everywhere, two lines at most, "12 h", the way out named. */

/** The camp panel's line when there is no plan; `warn` shows it with the warning sign and tint. */
export interface NoPlanHint {
  readonly text: string;
  readonly warn: boolean;
}

/** The camp to try instead: "full-health Lv 35 Abunakki camp". */
const freshCamp = (tribe: string, level: number | null): string =>
  level ? `full-health Lv ${level} ${tribe} camp` : `full-health ${tribe} camp`;

/**
 * The camp panel's line when the player has no plan for the camp.
 *
 * @param fresh - The server's `fresh` flag: false when a building of the camp
 *   is damaged, a scratch below 1% too. An older server sends none, and every
 *   camp then reads as fresh, so nothing warns that should not.
 */
export const noPlanHint = (tribe: string, level: number, fresh: boolean | undefined): NoPlanHint =>
  fresh === false
    ? { text: `Won't save a Repeat plan. Pick a ${freshCamp(tribe, level)}.`, warn: true }
    : { text: "Attack a full-health camp with monsters to save a Repeat plan.", warn: false };

/** Why an attack on a Map Room 2 camp saved no Repeat plan. */
export type PlanMissedReason = "camp-damaged" | "no-monsters";

/** The Attack over box's warning line under "Result saved." when the attack saved no Repeat plan. */
export const planMissedText = (reason: PlanMissedReason, tribe: string, level: number | null): string =>
  reason === "no-monsters"
    ? "Repeat plan not saved: bombs alone won't save. Send monsters too on a full-health camp."
    : `Repeat plan not saved: camp was damaged (heals in 12 h). Attack a ${freshCamp(tribe, level)}.`;

// Smart Repeat attack (astra): name the shortage without calling bombs or champions monsters.
const missingHeadline = (missing: readonly PlanShortfall[], context: "sheet" | "panel" = "sheet"): string =>
  missing.length > 0 && missing.every((item) => item.kind === "fee")
    ? NOT_ENOUGH_PUTTY
    : missing.some((item) => item.kind === "monster")
    ? context === "panel"
      ? "Missing monsters for that attack:"
      : "Not enough monsters for that attack."
    : "Missing from the attack:";

/** The server's refusal, in words a player can act on. */
export const autoAttackErrorText = (caught: unknown): { message: string; missing: readonly PlanShortfall[] } => {
  if (caught instanceof ApiError) {
    const data = caught.details?.data as { reason?: unknown; missing?: unknown } | undefined;
    const missing = Array.isArray(data?.missing) ? (data.missing as PlanShortfall[]) : [];
    if (caught.status === 429) return { message: "That is ten auto-attacks this minute. Wait a moment.", missing };
    if (data?.reason === "missing") return { message: missingHeadline(missing), missing };
    if (data?.reason === "capReached") {
      const repeats = (data as { repeats?: RepeatAllowance }).repeats;
      const cap = repeats?.cap ?? 100;
      const back = repeats?.nextBackAt ? ` Next one back in ${waitText(repeats.nextBackAt - Date.now() / 1000)}.` : "";
      return { message: `All ${cap} Repeats used in the last 23 hours.${back}`, missing };
    }
    return { message: caught.message || "The auto-attack was refused.", missing };
  }
  if (caught instanceof NetworkError || !(caught instanceof Error)) {
    return { message: "Could not reach the server. Nothing was spent.", missing: [] };
  }
  return { message: caught.message, missing: [] };
};
