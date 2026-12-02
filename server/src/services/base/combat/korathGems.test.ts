import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { FlingLog } from "../../../game-rules/combat/index.js";
import { RULES_VERSION } from "../../defences/rulesVersion.js";
import type { AttackSession } from "../attackSession.js";
import { replayAbandonedAttack } from "./abandonedAttack.js";
import { battleReplayInput, type BattleDefender } from "./battle.js";

/**
 * Korath's abilities unlock only with event gems in beta 10 (owner, 1 Dec
 * 2026): a gem lifts his row's power level (`championCrystals.ts`), and an
 * attack started on these rules fights him with it.
 *
 * A tripwire for merging patch 9.6 back: beta 9 took his powers away in the
 * fight rules (`BattleOptions.powerlessKorath`, on by default there). On
 * revamp that rule must hold only for an attack started on 9.6's rules; if
 * it came across as the default, his gems would do nothing here.
 */

const SANDBOX = fileURLToPath(new URL("../../../../../web/test/fixtures/baseload-sandbox-yard.json", import.meta.url));
const sandbox = JSON.parse(readFileSync(SANDBOX, "utf8"));
const REPLAY_TIMEOUT_MS = 60_000;

const defender: BattleDefender = {
  type: "main",
  buildingdata: sandbox.buildingdata,
  buildinghealthdata: sandbox.buildinghealthdata,
  resources: sandbox.resources,
};

const session: AttackSession = {
  attackerid: 2505,
  attackid: 10,
  startedat: 0,
  rules: RULES_VERSION,
};

/** A level 6 Korath whose gems unlocked `pl` of his three powers, flung alone. */
const replayWith = (pl: number) => {
  const log = {
    v: 1,
    seed: 96001,
    events: [{ kind: "fling", t: 10, x: 180, y: -480, r: 300, monsters: {}, champion: { t: 4, l: 6, pl, fb: 3 } }],
  } as FlingLog;
  const attacker = {
    academy: {},
    champion: [{ t: 4, l: 6, hp: 175000, pl, fb: 3 }],
    catapult: 0,
    buildingdata: {},
  };
  return replayAbandonedAttack(battleReplayInput({ flinglog: log, session, defender, attacker, tick: 6_000 })!);
};

describe("Korath's gem-unlocked powers fight in an attack on these rules (beta 10)", () => {
  test(
    "three gems' worth of powers is not the battle a Korath with none fights",
    () => {
      const powered = replayWith(3);
      const none = replayWith(0);
      expect(powered.buildinghealthdata).not.toEqual(none.buildinghealthdata);
    },
    REPLAY_TIMEOUT_MS
  );
});
