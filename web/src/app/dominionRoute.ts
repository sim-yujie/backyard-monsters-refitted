import type { SceneFactory, SceneManager, SceneContext } from "./SceneManager";
import { SceneName } from "./sceneName";

// The entry card lives in two different windows. Both hand a new destination
// to the same scene manager, without putting event targets in the MR2 globals.
let manager: SceneManager | undefined;
let pending: SceneFactory | undefined;

export function bindDominion(scenes: SceneManager | undefined) {
  manager = scenes;
  pending = undefined;
}

export function goDominion(factory: SceneFactory, battle = false) {
  if (!manager) return;
  pending = factory;
  manager.goTo(battle ? SceneName.DOMINION_ATTACK : SceneName.DOMINION);
}

export function takeDominion() {
  const factory = pending;
  pending = undefined;
  return factory ? factory() : { enter: (ctx: SceneContext) => ctx.goTo(SceneName.YARD) };
}
