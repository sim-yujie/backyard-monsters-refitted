import type Router from "@koa/router";
import type { Context } from "koa";
import { z } from "zod";

import { PIT_WIN_DAMAGE } from "../../config/PitConfig.js";
import { pitTestEnabled } from "../../config/PitTestConfig.js";
import type { Save } from "../../database/models/save.model.js";
import { User } from "../../database/models/user.model.js";
import { Status } from "../../enums/StatusCodes.js";
import { housingSpace } from "../../game-data/monsterCatalogue.js";
import { designedYard, designedYards } from "../../game-data/tribes/inferno/designedYards.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { parseFlingLog } from "../../services/base/attackCheckpoint.js";
import { newAttackSession } from "../../services/base/attackSession.js";
import { servedDefenderForces } from "../../services/base/combat/defenderForces.js";
import { replayAbandonedInWorker } from "../../services/base/combat/replayRunner.js";
import { buildSaveData } from "../../services/base/mapSaveData.js";
import { servedDescentYard } from "../../services/inferno/descent.js";
import { NO_INFERNO_PROGRESS } from "../../services/inferno/infernoProgress.js";
import { defendersAfterBattle } from "../../services/inferno/infernoPvp.js";
import { tribeReplayInput } from "../../services/inferno/infernoTribeLanding.js";
import { pitBaseidOf, pitProgressAfter } from "../../services/inferno/pit.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";

/**
 * The Pit test page's routes (local servers only, `PitTestConfig.ts`):
 *
 *   GET  /api/:apiVersion/dev/pit-test/floors  every floor that has a yard file, open or not
 *   POST /api/:apiVersion/dev/pit-test/start   a floor to fight, as `pitAttack.ts` answers a real start
 *   POST /api/:apiVersion/dev/pit-test/land    the server's own battle of the attack just fought
 *
 * They keep NOTHING: no sign-in is asked, no user, row or Redis key is read or
 * written (the server's own count of signed-out requests, `suspicious/recorder.ts`,
 * counts them like any other). What a floor keeps between attacks (its damage and the defenders
 * left) goes to the page in `land`'s answer and comes back with the next
 * `start`. The rules are the real ones: the floor is served, replayed and
 * landed by the functions `pitAttack.ts` and `pitLanding.ts` use.
 */

const PREFIX = "/api/:apiVersion/dev/pit-test";

const count = z.number().int().min(0).max(100_000);
const monsterId = z.string().regex(/^IC\d+$/);
const amounts = z.object({ r1: z.number(), r2: z.number(), r3: z.number(), r4: z.number() });

/** A structured field: the server hands every body on with these as JSON text (`middleware/jsonBody.ts`). */
const structured = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => {
    if (typeof value !== "string") return value;
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return value;
    }
  }, schema);

/** What a floor keeps between attacks: the pit's own `DescentYardState`. */
const KeptSchema = z.object({
  health: z.record(z.string(), z.number().min(0)),
  looted: amounts,
  monsters: z.record(monsterId, count).optional(),
});

const StartSchema = z.object({
  floor: z.number().int().min(1),
  kept: structured(KeptSchema.nullable().optional()),
  army: structured(z.record(monsterId, count)),
  levels: structured(z.record(monsterId, z.number().int().min(1).max(6))),
  /** The Compounds' room together: what one fling may carry. */
  room: z.number().int().min(1).max(100_000),
});

const LandSchema = StartSchema.extend({ flinglog: structured(z.unknown()), tick: z.number().int().min(0).max(100_000) });

type TestAttack = z.infer<typeof StartSchema>;

/** Why this army cannot be sent, or null. The army stands in the Compounds, so it is never bigger than their room. */
export const armyRefusal = ({ army, levels, room }: Pick<TestAttack, "army" | "levels" | "room">): string | null => {
  let used = 0;
  for (const [id, n] of Object.entries(army)) {
    const space = housingSpace(id, levels[id] ?? 1);
    if (space === undefined) return `No monster ${id}`;
    used += n * space;
  }
  if (used <= 0) return "Pick some monsters first.";
  return used > room ? `The army needs ${used} room, the Compounds hold ${room}.` : null;
};

/** The floor as this attack finds it, or null when it has no yard file. */
const servedFloor = ({ floor, kept }: Pick<TestAttack, "floor" | "kept">): Save | null => {
  const template = designedYard("gauntlet", floor)?.yard;
  return template ? servedDescentYard(template, pitBaseidOf(floor), kept ?? undefined) : null;
};

export const pitTestFloors = () => ({
  error: 0,
  win: PIT_WIN_DAMAGE,
  floors: Object.values(designedYards("gauntlet"))
    .map(({ n, label }) => ({ floor: n, label }))
    .sort((one, other) => one.floor - other.floor),
});

/** The start's answer, shaped as `PitAttackStart`; null for a floor with no yard. */
export const pitTestStart = async (attack: TestAttack, now: number) => {
  const yard = servedFloor(attack);
  if (!yard) return null;
  yard.attackid = Math.floor(Math.random() * 99999) + 1;
  const nobody = Object.assign(new User(), { userid: -1 });
  return {
    error: 0,
    kind: "pit" as const,
    yardkind: "inferno" as const,
    attackid: yard.attackid,
    floor: attack.floor,
    level: attack.floor,
    base: buildSaveData(yard, nobody, null, { attack: true }),
    defenderforces: await servedDefenderForces(yard, null, now),
    armybaseid: "0",
    army: attack.army,
    attackeracademy: attack.levels,
    flingercapacity: attack.room,
  };
};

/** What the attack left, by the pit's landing rules; null for a floor with no yard or a log with no battle. */
export const pitTestLand = async (
  attack: z.infer<typeof LandSchema>,
  now: number,
  replay: typeof replayAbandonedInWorker = replayAbandonedInWorker
) => {
  const yard = servedFloor(attack);
  const log = parseFlingLog(attack.flinglog);
  if (!yard || !log) return null;
  const forces = await servedDefenderForces(yard, null, now);
  const session = newAttackSession(-1, 1, { "0": attack.army }, undefined, undefined, undefined, forces, undefined, attack.levels);
  const input = tribeReplayInput({ baseid: yard.baseid, flingerCapacity: attack.room, session }, yard, log, attack.tick, false);
  if (!input) return null;
  // Nobody to note a refused drop against: this attack is no player's.
  delete input.dropsBy;
  const battle = await replay(input);

  const after = pitProgressAfter(
    { ...NO_INFERNO_PROGRESS, pitYards: attack.kept ? { [yard.baseid]: attack.kept } : {} },
    {
      floor: attack.floor,
      damage: battle.damage,
      health: battle.buildinghealthdata,
      loot: { r1: 0, r2: 0, r3: 0, r4: 0 },
      monsters: defendersAfterBattle(yard, battle),
    },
    now
  );
  return {
    error: 0,
    won: after.won,
    damage: Math.max(0, Math.min(100, Math.floor(battle.damage))),
    kept: after.pitYards[yard.baseid] ?? null,
    /** Every monster sent: a pit attack spends them all, dead or alive (`pitLanding.ts`). */
    flung: battle.flung,
    /** Those of them that died. */
    died: Object.fromEntries((battle.attackers ?? []).map((one) => [one.monsterId, Math.min(one.lost, one.sent)])),
    /** Drops the server would not have counted (on a standing building); 0 for every honest attack. */
    refused: battle.refusedDrops?.length ?? 0,
  };
};

/** Answers 404 unless the page is on: a second lock behind the routes not being registered at all. */
const whenOn = (handler: (ctx: Context) => Promise<void> | void) => async (ctx: Context) => {
  if (!pitTestEnabled()) {
    ctx.status = Status.NOT_FOUND;
    ctx.body = { error: "Not found" };
    return;
  }
  await handler(ctx);
};

const refuse = (ctx: Context, why: string): void => {
  ctx.status = Status.BAD_REQUEST;
  ctx.body = { error: why };
};

/** A handler for a checked body, whose null answer is a floor (or a battle) that is not there. */
const answering = <T extends TestAttack>(
  schema: z.ZodType<T>,
  run: (attack: T, now: number) => Promise<object | null>,
  missing: string
) =>
  whenOn(async (ctx) => {
    const parsed = schema.safeParse(ctx.request.body);
    if (!parsed.success) return refuse(ctx, parsed.error.issues[0]?.message ?? "bad request");
    const why = armyRefusal(parsed.data);
    if (why) return refuse(ctx, why);
    const answer = await run(parsed.data, getCurrentDateTime());
    if (!answer) return refuse(ctx, missing);
    ctx.status = Status.OK;
    ctx.body = answer;
  });

export const registerPitTestRoutes = (router: Router, enabled: boolean = pitTestEnabled()): boolean => {
  if (!enabled) return false;
  router.get(
    `${PREFIX}/floors`,
    apiVersion,
    whenOn((ctx) => {
      ctx.status = Status.OK;
      ctx.body = pitTestFloors();
    })
  );
  router.post(`${PREFIX}/start`, apiVersion, answering(StartSchema, pitTestStart, "This floor has no yard."));
  router.post(`${PREFIX}/land`, apiVersion, answering(LandSchema, (attack, now) => pitTestLand(attack, now), "No battle to replay."));
  return true;
};
