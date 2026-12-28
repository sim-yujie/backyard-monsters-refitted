import { ATTACK_PLUGINS, type AttackMounts, type AttackPlugin } from "@/game/attack/attackPlugins";
import { tellBattleOver } from "@/game/presence/battleOver";
import { keepScreenAwake } from "@/game/yard/ambient/wakeLock";

/**
 * Keeps a phone's screen on for as long as the attack lasts (owner, 28 Dec
 * 2026): a battle is mostly watched, and a phone that fell asleep in it
 * dropped out of the attack. Let go when the battle ends, so the result does
 * not keep the phone awake, and the idle disconnect counts again from there.
 */
export const createAwakePlugin =
  (keep: () => () => void = keepScreenAwake): AttackPlugin =>
  ({ session }: AttackMounts) => {
    let release: (() => void) | null = keep();
    const letGo = (): void => {
      release?.();
      release = null;
    };
    const unsubscribe = session.subscribe((state) => {
      if (state.phase !== "ended" || !release) return;
      letGo();
      tellBattleOver();
    });
    return () => {
      unsubscribe();
      letGo();
    };
  };

ATTACK_PLUGINS.push(createAwakePlugin());
