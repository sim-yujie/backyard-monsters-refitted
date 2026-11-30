import { RaidAlert, frostmawRevealPopup, type RaidAlertRaid } from "./RaidScreens";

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
 * `frost`: "mystery" for a frost raid the player has not met Frostmaw in
 * (silhouettes, "???"), "open" for a later one; absent, the Abunakki raid.
 */
export const previewRaidAlert = (
  modal: HTMLElement,
  champion = 3,
  level = 3,
  frost?: "mystery" | "open",
): (() => void) => {
  const raid: RaidAlertRaid = frost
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
