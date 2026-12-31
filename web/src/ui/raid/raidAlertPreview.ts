import { RaidAlert, frostmawRevealPopup, raidResultPopup, type RaidAlertRaid } from "./RaidScreens";

/**
 * The layout check's way to the WILD MONSTER ALERT (web/e2e/layout) at its
 * busiest, and the pictures' way to every champion at every level: the real
 * alert with a fixed beta 10 raid (Threat 14, 4 sides, a champion, three
 * monster cards and "+N more"), with no server and nothing run. Installed as
 * `window.__raidAlert(champion, level)` in a dev build or one built with
 * VITE_LAYOUT_CHECK=1, never in a release build. Returns its close.
 */

/** Abunakki at threat 14 with Vorgs and Zafreetis: more types than the three cards. */
const BUSY_RAID: Omit<RaidAlertRaid, "champion"> = {
  id: "preview-raid",
  tribe: "Abunakki",
  monsters: { C6: 160, C9: 45, C15: 6, C16: 14, C12: 22, C2: 9 },
  threat: 14,
  sides: 4,
};

/** Seconds left on the alert's clock: a 4:25 that does not tick. */
const SECONDS_LEFT = 265;

/**
 * Frostmaw's frost raid at its busiest (beta 10): a level 45 yard's army at
 * threat 14 from 4 sides, healers and frost monsters, Krampus leading.
 */
const FROST_RAID: Omit<RaidAlertRaid, "champion"> = {
  id: "preview-frost-raid",
  tribe: "Frost",
  monsters: { C12: 38, C11: 64, C6: 30, C8: 22, C16: 9, C15: 4 },
  threat: 14,
  sides: 4,
  frost: true,
};

/**
 * Moloch's raid on the Inferno yard at its busiest (beta 11): 152
 * Inferno monsters at threat 14 from 4 sides, Korath at level 6 leading.
 */
const INFERNO_RAID: Omit<RaidAlertRaid, "champion"> = {
  id: "preview-inferno-raid",
  tribe: "Inferno",
  monsters: { IC2: 60, IC6: 32, IC7: 22, IC5: 20, IC8: 18 },
  threat: 14,
  sides: 4,
  inferno: true,
};

/** The Cinder Pit raid (beta 12, the server's `PIT_RAID_WAVES`): 21 monsters from the north. */
const PIT_RAID: RaidAlertRaid = {
  id: "preview-pit-raid",
  tribe: "Inferno",
  monsters: { IC1: 6, IC2: 5, IC3: 3, IC4: 1, IC7: 1 },
  inferno: true,
  pit: true,
};

/**
 * `frost`: "pit" for the Cinder Pit raid (beta 12); "mystery" for a frost raid the player has not met Frostmaw in
 * (silhouettes, "???"), "open" for a later one, "inferno" for Moloch's raid
 * on the Inferno yard (beta 11); absent, the Abunakki raid.
 */
export const previewRaidAlert = (
  modal: HTMLElement,
  champion = 3,
  level = 3,
  frost?: "mystery" | "open" | "inferno" | "pit",
): (() => void) => {
  const raid: RaidAlertRaid =
    frost === "pit"
      ? PIT_RAID
      : frost === "inferno"
      ? { ...INFERNO_RAID, champion: { t: 4, l: 6 } }
      : frost
        ? { ...FROST_RAID, champion: { t: 6, l: 6 }, ...(frost === "mystery" ? { mystery: true as const } : {}) }
        : { ...BUSY_RAID, champion: { t: champion, l: level } };
  const alert = new RaidAlert(raid, { onEngage: () => undefined, onPrepare: () => undefined }).mount(modal);
  alert.update(SECONDS_LEFT, null);
  return () => alert.close();
};

/** Frostmaw revealed (beta 10), for the layout check and the pictures. Returns its close. */
export const previewFrostReveal = (modal: HTMLElement): (() => void) => {
  const popup = frostmawRevealPopup(() => undefined).mount(modal);
  return () => popup.close();
};

/**
 * The result after beating Frostmaw's step 5 (the Christmas chain): held at
 * 93%, +10 Shiny, the winter trophy `type` (237), something taken. For
 * pictures of the trophy banner without fighting step 5 again.
 */
export const previewFrostPrize = (modal: HTMLElement, type = 237): (() => void) => {
  const popup = raidResultPopup(
    {
      id: "r_preview",
      tribe: "Frost",
      at: 0,
      defended: true,
      health: 0.93,
      stolen: { r1: 120_000, r2: 95_000, r3: 80_000, r4: 40_000 },
      shiny: 10,
      damaged: [1, 2, 3],
      housedLost: 0,
      threat: 7,
      nextThreat: 6,
      chainStep: 5,
      decoration: type,
    },
    null,
    () => undefined,
  ).mount(modal);
  return () => popup.close();
};
