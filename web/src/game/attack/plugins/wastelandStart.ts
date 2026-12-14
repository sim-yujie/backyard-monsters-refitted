import { ATTACK_PLUGINS, type AttackPlugin } from "@/game/attack/attackPlugins";
import { frostmawSaying } from "@/game/raid/frostmawVoice";
import { frostmawStartDialogue } from "@/ui/frostmaw/frostmawDialogue";

/**
 * Frostmaw's line as a Frozen Wasteland yard opens for the attack (owner, 13
 * Dec 2026: "a line as the battle starts too"), as Moloch's taunt as a
 * Descent yard opens (`descent.ts`): "Welcome to my backyard. / Mind the
 * ice.", and the player's answer. When he is angry (the player's trash talk
 * after their last battle, the server's `angry` on the start) one more line
 * says this yard's towers stand a level higher and its loot pays 25% more.
 * His word after the fight is the end package's (`end.ts`).
 */
export const wastelandStartPlugin: AttackPlugin = ({ target, modal }) => {
  const wasteland = target.wasteland;
  if (!wasteland) return;
  const welcome = frostmawStartDialogue(modal, frostmawSaying("wastelandStart"), wasteland.angry === true);
  return () => welcome.close();
};

ATTACK_PLUGINS.push(wastelandStartPlugin);
