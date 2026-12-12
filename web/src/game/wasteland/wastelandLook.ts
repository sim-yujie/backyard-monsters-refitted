import type { BaseLoadResponse, Resources } from "@/api/types";
import type { WastelandFriendCall, WastelandState, WastelandYard } from "@/api/wasteland";
import type { ViewTarget } from "@/game/attack/attackTarget";
import { yardLine, yardName } from "./wastelandMap";

/** The View's mode line: "Viewing only", with whose yard on a friend's map. */
export const lookMode = (ownerName: string | null): string => (ownerName ? `Viewing only · ${ownerName}'s yard` : "Viewing only");

/**
 * A Frozen Wasteland yard's View (owner, 12 Dec 2026, grilled): look at a
 * yard before attacking or helping. It shows the yard as it is now (what
 * earlier attacks left stays: destroyed buildings down, a dead Krampus gone),
 * drawn with the frost looks as the attack draws it, its bunkers' contents
 * hidden. Opened from the map room's yard card (any yard of the own map but a
 * cleared one, locked and waiting ones too; on a friend's map only the yard
 * they called for help on) and from a friend's call row. Read only: it never
 * locks the yard, costs nothing and starts no fight.
 *
 * The yard scene shows it as a visit (`YardScene`, `ViewTarget.wastelandLook`)
 * with its own bar (`ui/wasteland/WastelandViewBar.ts`): the yard's name and
 * damage, Attack (own map) or Help attack (the friend's called yard) on an
 * open yard, and Back to map.
 */

/** The View's title: "Drift 3 · 45% destroyed". */
export const lookTitle = (yard: Pick<WastelandYard, "ring" | "arm" | "place" | "damage">): string =>
  `${yardName(yard)} · ${Math.max(0, Math.min(100, Math.round(yard.damage ?? 0)))}% destroyed`;

/** Whether the map `state` offers a View of `yard`: any own yard but a cleared one; on a friend's map only their called yard. */
export const mayLook = (state: Pick<WastelandState, "owner" | "call">, yard: Pick<WastelandYard, "baseid" | "status">): boolean =>
  yard.status !== "cleared" && (state.owner === null || state.call?.baseid === yard.baseid);

/** The View's attack button: Attack on the own map's open yard, Help attack on the friend's called one, else none. */
export const lookGo = (
  state: Pick<WastelandState, "owner" | "call">,
  yard: Pick<WastelandYard, "baseid" | "status">,
): "Attack" | "Help attack" | null => {
  if (yard.status !== "open") return null;
  if (state.owner === null) return "Attack";
  return state.call?.baseid === yard.baseid ? "Help attack" : null;
};

/** The yard scene's target for the View of `yard` on the map `state`. */
export const lookTarget = (
  state: Pick<WastelandState, "owner" | "call" | "rings" | "now" | "yards">,
  yard: WastelandYard,
  own?: { readonly resources: Resources | null; readonly credits?: number | undefined },
): ViewTarget => ({
  baseid: yard.baseid,
  kind: "wild",
  name: yardName(yard),
  attack: null,
  refusal: null,
  ...(own && { own }),
  wastelandLook: {
    owner: state.owner?.userid ?? null,
    ownerName: state.owner?.username ?? null,
    title: lookTitle(yard),
    // Why it cannot be attacked yet; nothing on an open yard, whose title says its damage.
    line: yard.status === "open" ? null : yardLine(state, yard),
    go: lookGo(state, yard),
  },
});

/** The yard of a friend's call on their map, when the map still has it open to look at. */
export const calledYard = (state: WastelandState, call: Pick<WastelandFriendCall, "baseid">): WastelandYard | null => {
  const yard = state.yards.find((one) => one.baseid === call.baseid);
  return yard && mayLook(state, yard) ? yard : null;
};

/** The own pool a map's own-yard load holds, for the View's top bar, as a Map Room visit shows it. */
export const ownPoolOf = (save: BaseLoadResponse | null): ViewTarget["own"] =>
  save?.resources ? { resources: save.resources as Resources, credits: typeof save.credits === "number" ? save.credits : undefined } : undefined;
