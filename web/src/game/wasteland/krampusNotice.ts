import type { BaseLoadResponse } from "@/api/types";
import type { KrampusClaimReport } from "@/api/wasteland";
import {
  activeChampion,
  buildingOfType,
  CHAMPION_CAGE_TYPE,
  CHAMPION_CHAMBER_TYPE,
  entryOfChampion,
} from "@/game/yard/championModel";

/**
 * "Krampus unlocked" (patch 11.10, owner 16 Dec 2026: "follow the prompt for
 * Korath"): shown once, on the main yard's next load after the Ice Throne
 * falls while the claim is open (`krampusnotice`), then reported with
 * `POST /bm/wasteland/krampus/seen`. Unlike Korath's, its button claims him
 * there and then (`wasteland/krampus/claim`); the pop-up then says where he
 * went, as Korath's next step does, with one button that goes there. The
 * server puts him in the cage, else frozen in a finished Champion Chamber,
 * else refuses (`krampusNoRoom`) and keeps the claim open on the Throne card.
 */

export const KRAMPUS_UNLOCKED_TITLE = "Krampus unlocked";

/** Above the button, before and after the claim. */
export const KRAMPUS_UNLOCKED_LINE = "The Ice Throne fell. Krampus is yours!";

/** Before the claim: the line and the button. */
export const KRAMPUS_CLAIM_TEXT = { line: "Claim him for your yard.", button: "Claim Krampus" } as const;

/** What the claim came to, and where the button goes. */
export type KrampusStep =
  /** In the cage. */
  | { readonly kind: "openCage"; readonly cage: number }
  /** In the cage's slot, with no cage built yet. */
  | { readonly kind: "buildCage" }
  | { readonly kind: "cageBuilding" }
  /** Frozen in the Chamber: the cage holds another champion. */
  | { readonly kind: "openChamber"; readonly chamber: number }
  /** No room (`krampusNoRoom`): a champion in the cage and no finished Chamber. */
  | { readonly kind: "noRoomBuild"; readonly champion: string }
  | { readonly kind: "noRoomWait"; readonly champion: string }
  /** Any other refusal: the server's own sentence. */
  | { readonly kind: "failed"; readonly message: string };

/** Where a claim put him, read from the yard as the claim left it. */
export const krampusClaimedStep = (save: BaseLoadResponse, into: KrampusClaimReport["into"]): KrampusStep => {
  if (into === "chamber") {
    const chamber = buildingOfType(save, CHAMPION_CHAMBER_TYPE);
    if (chamber) return { kind: "openChamber", chamber: chamber.id };
  }
  const cage = buildingOfType(save, CHAMPION_CAGE_TYPE);
  if (!cage) return { kind: "buildCage" };
  if (cage.building) return { kind: "cageBuilding" };
  return { kind: "openCage", cage: cage.id };
};

/** The refusal `krampusNoRoom`: what makes room, by the yard's Chamber. */
export const krampusNoRoomStep = (save: BaseLoadResponse): KrampusStep => {
  const active = activeChampion(save);
  const champion = (active && (active.nm?.trim() || entryOfChampion(active)?.name)) || "A champion";
  return buildingOfType(save, CHAMPION_CHAMBER_TYPE) ? { kind: "noRoomWait", champion } : { kind: "noRoomBuild", champion };
};

/** The step's line and button. */
export const krampusStepText = (step: KrampusStep): { readonly line: string; readonly button: string } => {
  switch (step.kind) {
    case "openCage":
      return { line: "He is in your Champion Cage.", button: "Open Cage" };
    case "buildCage":
      return { line: "Build a Champion Cage to raise him.", button: "Build Cage" };
    case "cageBuilding":
      return { line: "He moves in once your Champion Cage is built.", button: "OK" };
    case "openChamber":
      return { line: "He waits frozen in your Champion Chamber.", button: "Open Chamber" };
    case "noRoomBuild":
      return {
        line: `No room: ${step.champion} is in your cage. Build a Champion Chamber, then claim him on the Ice Throne's card.`,
        button: "Build Chamber",
      };
    case "noRoomWait":
      return {
        line: `No room: ${step.champion} is in your cage. Claim him on the Ice Throne's card once your Champion Chamber is built.`,
        button: "OK",
      };
    case "failed":
      return { line: step.message, button: "OK" };
  }
};
