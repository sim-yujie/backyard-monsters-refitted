/**
 * Says that the battle on the attack screen is over while the screen itself
 * stays, with the result on it: the idle disconnect, held off during the
 * battle, counts again from here (`app/idleScene.ts`).
 */
const listeners = new Set<() => void>();

export const tellBattleOver = (): void => {
  for (const listener of [...listeners]) listener();
};

export const onBattleOver = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
