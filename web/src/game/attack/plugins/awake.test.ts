import { describe, expect, it, vi } from "vitest";
import type { AttackMounts } from "@/game/attack/attackPlugins";
import { onBattleOver } from "@/game/presence/battleOver";
import { createAwakePlugin } from "./awake";

const mount = () => {
  const release = vi.fn();
  const keep = vi.fn(() => release);
  let tell: (state: { phase: string }) => void = () => {};
  const unsubscribe = vi.fn();
  const session = {
    subscribe: (listener: typeof tell) => {
      tell = listener;
      return unsubscribe;
    },
  };
  const unmount = createAwakePlugin(keep)({ session } as unknown as AttackMounts) as () => void;
  return { keep, release, unsubscribe, unmount, tell: (phase: string) => tell({ phase }) };
};

describe("a battle keeps the screen awake", () => {
  it("from the attack's opening until the battle ends", () => {
    const over = vi.fn();
    const stop = onBattleOver(over);
    const battle = mount();
    expect(battle.keep).toHaveBeenCalledTimes(1);
    battle.tell("running");
    expect(battle.release).not.toHaveBeenCalled();
    battle.tell("ended");
    battle.tell("ended");
    battle.unmount();
    stop();
    expect(battle.release).toHaveBeenCalledTimes(1);
    expect(over).toHaveBeenCalledTimes(1);
  });

  it("lets go when the player leaves mid-battle", () => {
    const battle = mount();
    battle.unmount();
    expect(battle.release).toHaveBeenCalledTimes(1);
    expect(battle.unsubscribe).toHaveBeenCalledTimes(1);
  });
});
