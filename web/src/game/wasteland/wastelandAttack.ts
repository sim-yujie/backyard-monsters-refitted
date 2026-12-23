import {
  startWastelandAttack,
  wastelandAttackLoad,
  type WastelandAttackStart,
  type WastelandLanded,
} from "@/api/wastelandAttack";
import type { BaseLoadResponse } from "@/api/types";
import type { RoomEntry } from "./roomEntry";
import { mainYardRoster } from "@/game/attack/attackEntry";
import type { AttackTarget } from "@/game/attack/attackTarget";
import { attackBlocker } from "@/game/eventYards/eventYardAttack";
import { flingerState } from "@/game/maproom1/mr1Model";
import { frostPrizeName } from "@/game/raid/frostRaid";
import { heldWords } from "./helperCap";

/**
 * Attacking a Frozen Wasteland yard from its map (Frostmaw): the map's Attack
 * (`wastelandEntry.ts`, its `attack(baseid, owner)` dep) starts the server's
 * attack (`POST /bm/wasteland/attack/start`) and opens the attack scene on
 * the yard it serves. Fought as a Brukkarg event yard is: from the main
 * yard's housing, the yard drawn and fought as a tribe (`wild`, Map Room 1)
 * under the Frostmaw rules (`frostmaw`), its way out leading home, where the
 * player's OWN map opens again ({@link takeWastelandReturn},
 * {@link wastelandReturnEntry}) with the landing's word: a help on a friend's
 * yard too (owner, 16 Dec 2026: a player never sees a friend's map).
 */

/** Frostmaw's yards are anonymous on the map: the name the attack scene shows. */
export const WASTELAND_NAME = "Frostmaw";

/** What a Wasteland attack carries on its target. */
export interface WastelandTarget {
  /** Whose map: null for the player's own. */
  readonly owner: number | null;
  /** A help: the caller's player name for the helper's words; absent when the server did not send it. */
  readonly ownerName?: string;
  readonly throne: boolean;
  /** Frostmaw is angry: towers +1 level, loot +25% (the player's trash talk after their last battle). */
  readonly angry?: boolean;
}

/** The attack scene's target for a started Wasteland attack. */
export const wastelandTarget = (save: BaseLoadResponse, start: WastelandAttackStart, baseid: string): AttackTarget => {
  const flinger = flingerState(save);
  return {
    baseid,
    kind: "wild",
    name: WASTELAND_NAME,
    roster: mainYardRoster(save, flinger.state === "ready" ? flinger.level : 0),
    mapversion: 1,
    load: wastelandAttackLoad(start),
    frostmaw: true,
    wasteland: {
      owner: start.owner,
      ...(start.owner !== null && start.ownerName && { ownerName: start.ownerName }),
      throne: start.throne,
      ...(start.angry === true && { angry: true }),
    },
  };
};

export interface WastelandAttackerDeps {
  /** The own main yard's load as it stands now. */
  readonly save: () => BaseLoadResponse;
  readonly notice: (message: string) => void;
  readonly openAttack: (target: AttackTarget) => void;
  /** Closes the map before the attack opens. */
  readonly closeMap?: () => void;
  readonly start?: (baseid: string, owner: number | null) => Promise<WastelandAttackStart>;
}

/**
 * The map's `attack(baseid, owner)`: refused at once with the card's words
 * when the main yard cannot attack (no Flinger, nothing housed); the
 * server's refusals are thrown for the map to say (`wastelandEntry.ts`).
 */
export const wastelandAttacker =
  (deps: WastelandAttackerDeps) =>
  async (baseid: string, owner: number | null): Promise<void> => {
    const save = deps.save();
    const blocker = attackBlocker(save);
    if (blocker) {
      deps.notice(blocker);
      return;
    }
    const start = await (deps.start ?? startWastelandAttack)(baseid, owner);
    returning = { help: start.owner !== null, ...(start.owner !== null && start.ownerName && { ownerName: start.ownerName }) };
    deps.closeMap?.();
    deps.openAttack(wastelandTarget(save, start, baseid));
  };

/** What home opens after a Wasteland attack: whether it was a help, and the caller's name for its words. */
export interface WastelandReturn {
  readonly help: boolean;
  readonly ownerName?: string;
  readonly landed: WastelandLanded | null;
}

let returning: Omit<WastelandReturn, "landed"> | null = null;
let landed: WastelandLanded | null = null;

/** The end panel keeps the landing, for the map's word once home. */
export const noteWastelandLanded = (value: WastelandLanded | null): void => {
  if (value) landed = value;
};

/**
 * Back home from a Wasteland attack: the landing's word for the map, taken
 * once; null after any other attack.
 */
export const takeWastelandReturn = (): WastelandReturn | null => {
  const value = returning ? { ...returning, landed } : null;
  returning = null;
  landed = null;
  return value;
};

/**
 * The map room's entry home from a Wasteland attack (won, lost, retreated or
 * left): ALWAYS the player's own map, a help on a friend's yard included,
 * with the landing's word, a help's naming the friend's yard (owner, 16 Dec
 * 2026: "Don't let players see other players' Frozen Wasteland").
 */
export const wastelandReturnEntry = (save: BaseLoadResponse | null, back: WastelandReturn): RoomEntry => {
  const words = back.landed ? wastelandLandedWords(back.landed, back.ownerName) : null;
  return {
    save,
    // Said over the own map, a help's words name whose yard it was: "pal's yard 30% destroyed."
    notice: words && back.help && words.startsWith("Yard ") ? `${back.ownerName ?? "Your friend"}'s yard ${words.slice(5)}` : words,
    owner: null,
  };
};

/** A clear's prize in words: " +10 Glimmers.", " +3 Shiny.", or "" for none. */
const prizeWords = (prize: WastelandLanded["prize"]): string => {
  const parts = [
    ...(prize && prize.glimmers > 0 ? [`${prize.glimmers} Glimmers`] : []),
    ...(prize && prize.shiny > 0 ? [`${prize.shiny} Shiny`] : []),
  ];
  return parts.length > 0 ? ` +${parts.join(", +")}.` : "";
};

/** The landing in a few words, for the map's notice; `ownerName` names the caller a helper weakened the yard for. */
export const wastelandLandedWords = (value: WastelandLanded, ownerName?: string | null): string =>
  value.capped
    ? `${heldWords(value.damage, ownerName)}${value.helperShiny > 0 ? ` +${value.helperShiny} Shiny for helping.` : ""}`
    : value.throneCleared
    ? `The Ice Throne has fallen!${prizeWords(value.prize)}${value.decoration !== undefined ? ` +1 ${frostPrizeName(value.decoration)} (Build → Decorations).` : ""}`
    : value.cleared
      ? value.helperShiny > 0
        ? `Yard cleared! +${value.helperShiny} Shiny for helping.`
        : `Yard cleared!${prizeWords(value.prize)}`
      : value.helperShiny > 0
        ? `Yard ${Math.round(value.damage)}% destroyed. +${value.helperShiny} Shiny for helping.`
        : `Yard ${Math.round(value.damage)}% destroyed. The damage stays.`;
