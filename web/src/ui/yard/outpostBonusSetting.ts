import { postJson } from "@/api/http";
import type { SettingsResponse } from "@/api/types";

/**
 * Whether the outpost view's bonus panel is folded (owner, 9 Dec 2026:
 * "the state ... should be synced across all outposts"). One choice for
 * every outpost, kept on the account (`user.outpost_bonus_collapsed`, sent
 * as `outpostBonusCollapsed` in the settings block), so it also holds on
 * every device. Each own outpost load says what the account has
 * (`outpostbonuscollapsed`); a choice made on this page wins over a load
 * that may have started before the account heard it.
 */

const SETTINGS_PATH = "/api/:apiVersion/player/settings";

/** This page's own choice, once the player has made one. */
let chosen: boolean | null = null;

/** Folded or not: this page's choice, else what the outpost's load said, else open. */
export const outpostBonusCollapsed = (fromLoad: unknown): boolean => chosen ?? fromLoad === true;

/**
 * Records a fold or an unfold for every outpost and stores it on the account.
 * A failed save keeps the choice for this page; the next one tries again.
 */
export const setOutpostBonusCollapsed = (collapsed: boolean): Promise<void> => {
  chosen = collapsed;
  return postJson<SettingsResponse>(SETTINGS_PATH, { outpostBonusCollapsed: collapsed }).then(
    () => undefined,
    () => undefined,
  );
};

/** Forgets this page's choice (tests). */
export const resetOutpostBonusSetting = (): void => {
  chosen = null;
};
