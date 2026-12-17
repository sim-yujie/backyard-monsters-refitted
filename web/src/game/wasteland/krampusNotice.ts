import type { BaseLoadResponse } from "@/api/types";
import type { KrampusClaimReport } from "@/api/wasteland";
import {
  activeChampion,
  buildingOfType,
  CHAMPION_CAGE_TYPE,
  CHAMPION_CHAMBER_TYPE,
  championsOf,
  ChampionStatus,
} from "@/game/yard/championModel";

/**
 * "Krampus unlocked" (patch 11.10; owner 16 Dec 2026 "follow the prompt for
 * Korath", 17 Dec "I also dont need a claim button. Just the 'unlocked'
 * panel"): shown once, on the main yard's next load after the Ice Throne
 * falls while the claim is open (`krampusnotice`), then reported with
 * `POST /bm/wasteland/krampus/seen`. When it shows, the game claims him by
 * itself (`wasteland/krampus/claim`) and the pop-up's line says where he
 * went; its one button, "Nice!", only closes it. The server puts him in the
 * cage, else frozen in a finished Champion Chamber, else refuses
 * (`krampusNoRoom`) and keeps the claim open (`krampusclaim` on later loads),
 * so the game claims him again quietly once there is room.
 */

export const KRAMPUS_UNLOCKED_TITLE = "Krampus unlocked";

/** Above the line. */
export const KRAMPUS_UNLOCKED_LINE = "The Ice Throne fell. Krampus is yours!";

/** The line while the claim is on its way. */
export const KRAMPUS_CLAIMING_LINE = "Bringing him to your yard…";

/** The pop-up's one button: it only closes the pop-up. */
export const KRAMPUS_NICE = "Nice!";

/** What the claim came to. */
export type KrampusStep =
  /** In the cage. */
  | { readonly kind: "inCage" }
  /** In the cage's slot, with no cage built yet. */
  | { readonly kind: "buildCage" }
  | { readonly kind: "cageBuilding" }
  /** Frozen in the Chamber: the cage holds another champion. */
  | { readonly kind: "inChamber" }
  /** Claimed already (another device, or the Throne card). */
  | { readonly kind: "claimed" }
  /** No room (`krampusNoRoom`): a champion in the cage and no finished Chamber; he joins once there is one. */
  | { readonly kind: "noRoomBuild" }
  | { readonly kind: "noRoomWait" }
  /** Any other failure (the network): the next load claims him again. */
  | { readonly kind: "failed" };

/** Where a claim put him, read from the yard as the claim left it. */
export const krampusClaimedStep = (save: BaseLoadResponse, into: KrampusClaimReport["into"]): KrampusStep => {
  if (into === "chamber") return { kind: "inChamber" };
  const cage = buildingOfType(save, CHAMPION_CAGE_TYPE);
  if (!cage) return { kind: "buildCage" };
  if (cage.building) return { kind: "cageBuilding" };
  return { kind: "inCage" };
};

/** The refusal `krampusNoRoom`: build a Chamber, or wait for the one going up. */
export const krampusNoRoomStep = (save: BaseLoadResponse): KrampusStep =>
  buildingOfType(save, CHAMPION_CHAMBER_TYPE) ? { kind: "noRoomWait" } : { kind: "noRoomBuild" };

/**
 * Whether the claim would find room, by the server's rule
 * (`server/src/services/wasteland/ownedKrampus.ts`): the cage holds no basic
 * champion or egg, or a finished Champion Chamber stands. Only decides when
 * the game tries again within a visit; the server decides.
 */
export const krampusHasRoom = (save: BaseLoadResponse): boolean => {
  const caged =
    activeChampion(save) !== null || championsOf(save).some((one) => Number(one.status ?? 0) === ChampionStatus.EGG);
  if (!caged) return true;
  const chamber = buildingOfType(save, CHAMPION_CHAMBER_TYPE);
  return chamber !== null && !chamber.building;
};

/** The step's line, kept short (the owner wants little text). */
export const krampusStepLine = (step: KrampusStep): string => {
  switch (step.kind) {
    case "inCage":
      return "He is in your Champion Cage.";
    case "buildCage":
      return "Build a Champion Cage to raise him.";
    case "cageBuilding":
      return "He moves in once your Champion Cage is built.";
    case "inChamber":
      return "He waits frozen in your Champion Chamber.";
    case "claimed":
      return "He is already one of your champions.";
    case "noRoomBuild":
      return "Build a Champion Chamber to make room for him. He joins by himself.";
    case "noRoomWait":
      return "He joins by himself once your Champion Chamber is finished.";
    case "failed":
      return "He joins your champions on your next visit.";
  }
};

/** Whether the line is a "not yet" (drawn in the warning colour). */
export const krampusStepWaits = (step: KrampusStep): boolean => step.kind === "noRoomBuild" || step.kind === "noRoomWait";
