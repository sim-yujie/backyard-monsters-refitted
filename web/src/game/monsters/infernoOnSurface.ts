import type { AcademyData, BaseLoadResponse } from "@/api/types";
import { isInfernoMonster } from "./monsterCatalogue";

/**
 * Inferno monsters on the surface (main yard and outposts) fight, defend,
 * juice and house at their Inferno Academy level and with their Infernal Lab
 * rank (owner, desk inferno-ranks1, 15 Dec 2026: "Inferno monsters bring
 * their Infernal Lab ranks everywhere, like their levels"). The main yard's
 * Academy and Lab never train or research one, so the owner's build load of
 * a surface yard sends the Inferno yard's entries for them as
 * `infernoacademy`, whatever the Descent, exactly as the server's defence
 * (`withInfernoDefence`) and attack starts (`surfaceArmy`) read them
 * (`server/src/services/inferno/surfaceLevels.ts`). A player with no Inferno
 * yard gets none, and nothing is laid over.
 */

type SurfaceSave = Partial<Pick<BaseLoadResponse, "academy" | "infernoacademy" | "type">>;

/** The Inferno monsters' entries, `{ id: { level, powerup } }`, a surface yard's load sent; empty anywhere else. */
export const carriedInfernoAcademy = (save: SurfaceSave | null | undefined): AcademyData => {
  if (!save?.infernoacademy || save.type === "inferno") return {};
  const academy: AcademyData = {};
  for (const [id, entry] of Object.entries(save.infernoacademy)) {
    if (isInfernoMonster(id) && entry) academy[id] = entry;
  }
  return academy;
};

/**
 * The academy a surface yard's monsters are at: its own, with each Inferno
 * monster's Inferno Academy level and Infernal Lab rank laid over it
 * ({@link carriedInfernoAcademy}). The save's own `academy` itself when
 * nothing is carried.
 */
export const surfaceAcademy = (save: SurfaceSave | null | undefined): AcademyData | null => {
  const carried = Object.entries(carriedInfernoAcademy(save));
  if (carried.length === 0) return save?.academy ?? null;
  const academy: AcademyData = { ...(save?.academy ?? {}) };
  for (const [id, entry] of carried) academy[id] = { ...academy[id], ...entry };
  return academy;
};
