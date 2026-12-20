import { championEntry } from "../../game-data/championCatalogue.js";
import { OWNED_KRAMPUS_TYPE } from "../../game-data/events/wastelandNumbers.js";
import type { ChampionData } from "../../schemas/ChampionSchema.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { powerLevelFor } from "../events/championCrystals.js";
import { frozenBlob } from "../yard/chamber.js";
import {
  activeChampionIndex,
  buildingOfType,
  CHAMPION_CHAMBER_TYPE,
  CHAMPION_STATUS,
  eggIndex,
  entryOf,
  maxHealthOf,
  readChampions,
} from "../yard/champion.js";
import { yardRefusedErr } from "../yard/yardErrors.js";

/**
 * The Ice Throne's prize (owner, 8 Dec 2026): the player's own Krampus at
 * level 1, champion type {@link OWNED_KRAMPUS_TYPE} (G7; the raid's boss
 * Krampus, G6, keeps its own numbers). His numbers are `championStats.ts`
 * G7's, read here through the cage's catalogue (`championCatalogue.ts`).
 *
 * He is a basic champion: like Gorgo, Drull, Fomor and Korath he takes the
 * cage's one slot (`CREATURES._guardian`), defends from it and goes on
 * attacks as the attack's one champion. So the claim puts him:
 *
 * - in the cage (status 0, fed for one interval from now, full health) when
 *   no basic champion or egg is there (with or without a cage built yet, as
 *   a champion the Chamber thaws waits for one);
 * - else frozen in a finished Champion Chamber (status 1, his feed time kept
 *   relative as a freeze keeps it, the chamber's `fz` rewritten), to thaw
 *   when the player has made room;
 * - else nowhere: `409 krampusNoRoom`, and the claim stays open.
 *
 * A player who has one already gets nothing more (`added` false): the throne
 * pays one Krampus ever. Pure: hands back a fresh list.
 */
export interface KrampusGrant {
  readonly champions: ChampionData[];
  /** The save's `buildingdata` with the chamber's `fz` rewritten, when he went to the chamber. */
  readonly buildingdata?: BuildingDataMap;
  readonly added: boolean;
  /** Where he went: the cage or the chamber; null when nothing was added. */
  readonly into: "cage" | "chamber" | null;
}

export const grantOwnedKrampus = (
  save: { champion?: unknown; buildingdata?: BuildingDataMap | null; rewards?: unknown },
  now: number,
): KrampusGrant => {
  const entry = championEntry(OWNED_KRAMPUS_TYPE)!;
  const champions = readChampions(save.champion);
  if (champions.some((one) => Math.trunc(Number(one.t)) === OWNED_KRAMPUS_TYPE)) {
    return { champions, added: false, into: null };
  }
  const born: ChampionData = {
    t: OWNED_KRAMPUS_TYPE,
    hp: 0,
    l: 1,
    ft: now + entry.feedTime,
    fd: 0,
    fb: 0,
    // His crystal abilities (`championCrystals.ts`, patch 12.4): none on a
    // first claim, since a crystal goes only on a Krampus the player owns.
    pl: powerLevelFor(save.rewards, OWNED_KRAMPUS_TYPE, entry.powerLevel),
    status: CHAMPION_STATUS.ACTIVE,
  };
  born.hp = maxHealthOf(born, entry);

  if (activeChampionIndex(champions) < 0 && eggIndex(champions) < 0) {
    return { champions: [...champions, born], added: true, into: "cage" };
  }

  const chamber = buildingOfType(save, CHAMPION_CHAMBER_TYPE);
  if (chamber && !(Number(chamber.building.cB) > 0)) {
    const frozen: ChampionData = { ...born, ft: entry.feedTime, status: CHAMPION_STATUS.FROZEN };
    const next = [...champions, frozen];
    return {
      champions: next,
      buildingdata: {
        ...(save.buildingdata ?? {}),
        [chamber.key]: { ...chamber.building, fz: frozenBlob(next) },
      },
      added: true,
      into: "chamber",
    };
  }

  const caged = champions[activeChampionIndex(champions)];
  const name = (caged && entryOf(caged)?.name) ?? "a champion";
  throw yardRefusedErr(
    "krampusNoRoom",
    `Your cage holds ${caged?.nm || name}. Build a Champion Chamber, or freeze your champion in it, to make room for Krampus. Your claim is kept.`,
  );
};
