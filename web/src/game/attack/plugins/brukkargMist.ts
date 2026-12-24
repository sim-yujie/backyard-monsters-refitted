import { ATTACK_PLUGINS, type AttackPlugin } from "@/game/attack/attackPlugins";
import { mistPercent } from "@/game/attack/mistText";
import { brukkargPowersOf, MIST_SECONDS } from "@/game/combat/rules/brukkarg";

/** What the mist does, with this yard's own number (`share` of full health, 0.03 for 3%). */
export const mistWords = (share: number): string =>
  `Swamp mist: your monsters lose ${mistPercent(share)}% health every ${MIST_SECONDS} seconds. Slimeattikus is immune.`;

/** One line as a misty yard of Brukkarg War opens (owner, 23 Dec 2026); yard 1 has no mist and says nothing. */
export const brukkargMistPlugin: AttackPlugin = ({ target, notices }) => {
  const share = brukkargPowersOf(target.baseid)?.mist;
  if (share) notices.show("swamp-mist", mistWords(share), { level: "warning", timeoutMs: 9000 });
};

ATTACK_PLUGINS.push(brukkargMistPlugin);
