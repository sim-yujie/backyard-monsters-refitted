import type { RaidApi, RaidPreference, RaidResult } from "@/api/raid";
import { GIFT_TRIBE } from "@/game/gift/christmasGift";
import { TROJAN_TRIBE } from "@/game/trojan/trojanHorse";
import { hidesFrostmaw, isFrostRaid, showsReveal } from "./frostRaid";
import { raidTaunt } from "./frostmawVoice";

/**
 * After a raid has landed (issue #226 WP4, `docs/design/wild-raids.md` §4.3):
 * the result popup, "well defended" with its +10 Shiny or "poor defence"
 * with what was stolen and Repair now, then the frequency popup, as Flash's
 * `CleanUp` followed one with the other (`WMATTACK.as:867-871`).
 *
 * Closing the frequency popup without an answer keeps the last choice, as
 * Flash's close button did.
 *
 * Frostmaw's frost raid (beta 10, `frostRaid.ts`): the player's first shows
 * the reveal before the result; every one thaws the yard once the frequency
 * popup is closed (`frostSnow.ts`).
 *
 * A landed Trojan Horse fight (`tribe: "wild"`, issue #327,
 * `docs/design/trojan-horse.md` §6) skips the frequency popup entirely:
 * Flash never asked after it (`_isAI` false), and it is not a recurring raid
 * to tune. Nor is the Christmas present's (`tribe: "gift"`, beta 13).
 */

export interface RaidAftermathView {
  /** Frostmaw revealed (beta 10): after the player's first frost raid, before the result; resolves once closed. */
  reveal?(result: RaidResult): Promise<void>;
  /** A frost raid's snowfield thaws (beta 10): once its last pop-up is closed. */
  thaw?(): void;
  /** Shows the result; resolves once the player has closed it. */
  result(result: RaidResult): Promise<void>;
  /** A wave event's wave (`result.wave`): its own result in place of the raid's; resolves once closed. */
  wave(result: RaidResult): Promise<void>;
  /**
   * Asks more, same or less; resolves with the answer, or null when closed
   * without one. `mystery`: the Christmas chain's step 3 or 4, Frostmaw still
   * hidden (`hidesFrostmaw`). `taunt`: the raiders' leaving words in place
   * of the tribe's own (Frostmaw's line for the chain's step 3, 4 or 5,
   * `frostmawLines.ts`), absent for the tribe's.
   */
  frequency(tribe: string, defended: boolean, mystery: boolean, taunt?: string): Promise<RaidPreference | null>;
  /** A short line when the answer could not be saved. */
  notice(message: string): void;
}

export interface RaidAftermathOptions {
  readonly api: Pick<RaidApi, "frequency">;
  readonly view: RaidAftermathView;
}

/** Runs the two popups for one landed raid; resolves when both are done. */
export const runRaidAftermath = async (options: RaidAftermathOptions, result: RaidResult): Promise<void> => {
  const { api, view } = options;
  // A wave event's wave has its own result and is no recurring raid to tune.
  // A late answer kept without its wave part (`landedResult`) shows nothing;
  // the Events card has the new count.
  if (result.wave || result.tribe === "wave") {
    if (result.wave) await view.wave(result);
    return;
  }
  // Frostmaw's frost raid (beta 10): the reveal first, once; the snow thaws
  // when the last pop-up is closed, however it is closed.
  const frost = isFrostRaid(result);
  let preference: RaidPreference | null;
  try {
    if (showsReveal(result)) await view.reveal?.(result);
    await view.result(result);
    if (result.tribe === TROJAN_TRIBE || result.tribe === GIFT_TRIBE) return;
    // The Cinder Pit raid (beta 12) is no recurring raid to tune: its result alone.
    if (result.pit) return;
    const taunt = frost ? raidTaunt(result.chainStep) : null;
    preference = await (taunt === null
      ? view.frequency(result.tribe, result.defended, hidesFrostmaw(result))
      : view.frequency(result.tribe, result.defended, hidesFrostmaw(result), taunt));
  } finally {
    if (frost) view.thaw?.();
  }
  if (preference === null) return;
  try {
    await api.frequency(preference);
  } catch {
    view.notice("Your choice could not be saved. Raids will come as before.");
  }
};
