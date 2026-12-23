/**
 * Whether the Pepe emojis show (beta 13): the dashboard's switch, as the
 * game's mail check last brought it (`/player/mailstatus`). Off until told.
 */
let on = false;

export const pepeOn = (): boolean => on;

export const setPepeOn = (next: boolean): void => {
  on = next;
};
