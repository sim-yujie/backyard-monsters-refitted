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

/** The `state` of the connection started in the tower's window: only coming back from that one opens the window again and turns alerts on. */
const KEY = "bymr.radioConnect";

export const keepRadioConnect = (startUrl: string): void => {
  try {
    const state = new URL(startUrl).searchParams.get("state");
    if (state) sessionStorage.setItem(KEY, state);
  } catch {
    // No storage: coming back shows "Connect Discord"'s own window.
  }
};
/** Whether the return with this `state` is of the tower's own connection. Once: a second look finds none. */
export const takeRadioConnect = (state: string | undefined): boolean => {
  try {
    const kept = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return kept !== null && kept === state;
  } catch {
    return false;
  }
};
