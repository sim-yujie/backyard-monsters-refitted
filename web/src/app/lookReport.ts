import { getSession } from "@/api/auth";
import { postJson } from "@/api/http";
import type { ApiEnvelope } from "@/api/types";
import { noteStyleSent, styleUnsent } from "@/game/accountStyle";
import { savedClassicLook, savedMusicChoice, type MusicChoice } from "@/game/classicLook";
import { mapHoldHere, type MapHold } from "@/game/maproom/prepareRescue";
import { quality, type Quality } from "@/game/quality";
import { smoothMapLow } from "@/game/smooth/smoothMarks";
import { savedFontChoice, type FontChoice } from "@/ui/fontChoice";

/**
 * Tells the server which look the player uses (owner, 4 Nov 2026: "can we log
 * down which players are using modern vs classic for beta6? would be nice to
 * know"), for the owner's dashboard (server `services/user/lookReport.ts`).
 * The player sees nothing.
 *
 * The Style is also the account's own setting (`game/accountStyle.ts`), so it
 * goes along only when it was picked here and the server does not have it yet:
 * a tab left open elsewhere never puts an old Style back. The other choices
 * stay in the browser and are only copied.
 *
 * Sent after the own main yard loads, and again whenever Account settings
 * changes one of them. The same choices are sent at most once an hour.
 */
const LOOK_PATH = "/api/:apiVersion/player/look";

export interface LookChoices {
  /** Only a pick the server does not have yet; left out, the account keeps its own. */
  readonly style?: "modern" | "classic";
  readonly music: MusicChoice;
  readonly quality: Quality;
  readonly font: FontChoice;
  /**
   * Whether Map Room 2 is held back on this device (patch 10.3, `maproom/prepareRescue.ts`):
   * `low`, `plain`, or `ok` for a device nothing holds back. A settled state, counted with SQL
   * over `user.look_map`, instead of an error row on every page load. `low` also when the
   * smoothness guard holds the map at Low (patch 12.1; before, that device was sent as `ok`).
   */
  readonly map: MapHold;
}

/** The map's hold with the smoothness guard's Low hold counted in: the rescue's `plain` stays first. */
const mapHoldWithGuard = (hold: MapHold, guardLow: boolean): MapHold => (hold === "ok" && guardLow ? "low" : hold);

/** The choices as saved in this browser: what the game uses from the next load on. */
export const currentLook = (account: number = getSession()?.userId ?? 0): LookChoices => ({
  ...(styleUnsent(account) && { style: savedClassicLook() ? ("classic" as const) : ("modern" as const) }),
  music: savedMusicChoice(),
  quality: quality(),
  font: savedFontChoice(),
  map: mapHoldWithGuard(mapHoldHere(), smoothMapLow()),
});

export type LookSender = (look: LookChoices) => Promise<unknown>;

const sendLook: LookSender = (look) => postJson<ApiEnvelope>(LOOK_PATH, { ...look });

/** An unchanged look is sent again after this long, so a tab left open for days still counts as seen. */
export const LOOK_RESEND_MS = 60 * 60 * 1000;

/** The account and choices last sent in this tab, and when, so an unchanged look is not sent again. */
let lastSent: string | null = null;
let lastSentAt = 0;

/**
 * Sends the current choices unless this tab sent the same ones within the hour. A
 * failed send is forgotten, so the next yard load or change tries again; it
 * never shows the player anything.
 */
export const reportLook = (
  send: LookSender = sendLook,
  look: LookChoices = currentLook(),
  account: number = getSession()?.userId ?? 0,
  now: number = Date.now(),
): void => {
  const key = JSON.stringify([account, look]);
  if (key === lastSent && now - lastSentAt < LOOK_RESEND_MS) return;
  lastSent = key;
  lastSentAt = now;
  void send(look).then(
    () => {
      if (look.style) noteStyleSent(account, look.style);
    },
    () => {
      if (lastSent === key) lastSent = null;
    },
  );
};

/** Tests only: forget what was sent. */
export const resetLookReport = (): void => {
  lastSent = null;
  lastSentAt = 0;
};
