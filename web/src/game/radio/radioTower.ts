import type { YardBuilding } from "@/game/yard/yardModel";

/**
 * Whether the Radio Tower is on (the Events answer's `radioTower`, read when
 * the yard opens): the build menu offers it only then
 * (docs/design/radio-tower.md). A tower already built stays either way.
 */
export const RADIO_TOWER_TYPE = 113;

let on = false;
export const radioTowerOn = (): boolean => on;
export const setRadioTowerOn = (value: boolean): void => {
  on = value;
};

/** Whether a tap opens the tower's window: built, whole and on no job. */
export const opensRadio = ({ type, level, hp, maxHp, countdown }: Pick<YardBuilding, "type" | "level" | "hp" | "maxHp" | "countdown">): boolean =>
  type === RADIO_TOWER_TYPE && level > 0 && !countdown && (hp === null || maxHp === null || hp >= maxHp);

/** Set when "Connect Discord" was pressed in the tower's window, so coming back opens that window again. */
const KEY = "bymr.radioConnect";
const KEEP_MS = 10 * 60_000;

export const keepRadioConnect = (now = Date.now()): void => {
  try {
    sessionStorage.setItem(KEY, String(now));
  } catch {
    // No storage: coming back shows "Connect Discord"'s own window.
  }
};
/** Once: a second look finds none. */
export const takeRadioConnect = (now = Date.now()): boolean => {
  try {
    const at = Number(sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY);
    return at > 0 && now - at < KEEP_MS;
  } catch {
    return false;
  }
};
