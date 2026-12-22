/**
 * The way into the player's Monster Dominion yard from the main yard's list of
 * yards. The events plugin sets it while the player has a season to enter;
 * `YardSwitcher` shows it as one more row.
 */
export interface DominionDoor {
  readonly label: string;
  readonly open: () => void;
}

let door: DominionDoor | null = null;
const listeners = new Set<() => void>();

export const dominionDoor = (): DominionDoor | null => door;

export const setDominionDoor = (next: DominionDoor | null): void => {
  if (door === next) return;
  door = next;
  for (const listener of listeners) listener();
};

export const onDominionDoor = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
