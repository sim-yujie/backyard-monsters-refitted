/** End-state differential, including the destroyed IDs absent from the saved outcome. */
import {
  academyRanks,
  battleDefence,
  buildEngineYard,
  createBattle,
  sessionEnd,
  toCombatYard,
} from "../../../game-rules/combat/index.js";
import {
  fightableSiege,
  siegeLevelsOf,
} from "../../../game-rules/combat/siege.js";
import {
  academyLevels,
  combatKindOf,
  type AbandonedInput,
} from "./abandonedAttack.js";
import { handEnded } from "./abandonedAttack.frozen.js";

export function terminalSnapshot(input: AbandonedInput, frozen: boolean) {
  const kind = input.defender.kind ?? combatKindOf(input.defender.type);
  const yardInput = { ...input.defender, buildingdata: input.defender.buildingdata ?? {}, kind };
  const yard = toCombatYard(yardInput);
  const battle = createBattle(buildEngineYard(yardInput), {
    seed: input.log.seed,
    levels: academyLevels(input.attacker.academy),
    ranks: academyRanks(input.attacker.academy),
    siege: siegeLevelsOf(input.attacker.siege),
    declareWar: input.declareWar,
    playerLevel: input.playerLevel,
    ...battleDefence(input.defence),
    descentYard: input.descentYard,
    flashKrallen: input.flashKrallen,
    wholeHealth: input.wholeHealth,
    wholeZombieHealth: input.wholeZombieHealth,
    learn: true,
  });
  const ended = (allIn: boolean) =>
    frozen
      ? handEnded(battle, yard, allIn)
      : sessionEnd(battle.endFacts(), battle.over(), true, allIn) !== undefined;
  const events = fightableSiege(
    [...input.log.events].sort((a, b) => a.t - b.t),
    input.attacker.siege,
  );
  for (let i = 0; i < events.length; i++) {
    const event = events[i]!;
    if (i === 0) battle.runTo(Math.max(0, Math.floor(event.t)));
    else
      while (battle.tick < Math.floor(event.t) && !battle.over()) {
        battle.step();
        if (ended(false)) return battle.state();
      }
    battle.apply(event);
    if (event.kind === "retreat" || ended(i === events.length - 1))
      return battle.state();
  }
  const cap = Math.max(
    Math.floor(input.tick),
    ...events.map((e) => Math.floor(e.t)),
  );
  if (!events.length) battle.runTo(cap);
  else
    while (battle.tick < cap && !battle.over()) {
      battle.step();
      if (ended(true)) break;
    }
  return battle.state();
}
