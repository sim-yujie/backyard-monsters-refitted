import type { Loaded } from "@mikro-orm/core";

import type { Save } from "../../database/models/save.model.js";
import { logger } from "../../utils/logger.js";
import {
  readInfernoPlayerCheckpoint,
  readInfernoPlayerSession,
  storeInfernoPlayerCheckpoint,
} from "../inferno/infernoPlayerSession.js";
import {
  checkpointAhead,
  checkpointExtends,
  newCheckpoint,
  parseCheckpoint,
  type AttackCheckpoint,
} from "./attackCheckpoint.js";
import { readCheckpoint, storeCheckpoint } from "./attackCheckpointStore.js";
import { holdForLanding } from "./attackHold.js";
import type { AttackSession } from "./attackSession.js";
import { readAttackSession } from "./attackSessionStore.js";
import { battleTick } from "./combat/battle.js";
import { readRowlessCheckpoint, readRowlessSession, storeRowlessCheckpoint, type RowlessKind } from "./rowlessCheckpoint.js";

/**
 * A final save whose replay did not come back in time (`combat/saveBattle.ts`):
 * the page has finished its battle and sends no more checkpoints, so the last
 * one held can be seconds short of it. The finaliser stops at the checkpoint
 * (owner, 28 Dec 2026), and those seconds may be the ones that won. So the
 * save's own log and tick become the attack's checkpoint, and it is landed
 * from there.
 *
 * Held to what any checkpoint is held to (`controllers/base/attackCheckpoint.ts`):
 * it extends the one stored, and claims no more battle than the clock allows.
 * The save has passed the Flinger's room check already, and an Inferno log is
 * cut to its Flinger when it is fought. One that fails changes nothing: the
 * attack lands from the checkpoint it had.
 */

/** Where the attack's session and checkpoint are kept. */
export type AttackPlace =
  | { readonly kind: "row"; readonly row: Loaded<Save, never, "basesaveid" | "attackid" | "attacks" | "saveuserid"> }
  | { readonly kind: "inferno-player"; readonly basesaveid: number; readonly defenderid: number }
  | { readonly kind: RowlessKind; readonly baseid: string; readonly flingerCapacity: number };

/** What the save said of its battle. */
interface SentBattle {
  readonly flinglog?: unknown;
  readonly tick?: unknown;
  readonly left?: boolean | undefined;
  readonly monsterupdate?: unknown;
}

const rowlessRef = (place: Extract<AttackPlace, { baseid: string }>, userid: number) => ({
  kind: place.kind,
  userid,
  baseid: place.baseid,
});

/** The attack open there now: gone, or another, once this one has landed. */
const openAttackId = async (place: AttackPlace, userid: number): Promise<number | undefined> => {
  if (place.kind === "row") return (await readAttackSession(place.row.basesaveid))?.attackid;
  if (place.kind === "inferno-player") return (await readInfernoPlayerSession(place.basesaveid))?.session.attackid;
  return (await readRowlessSession(rowlessRef(place, userid)))?.session.attackid;
};

const heldCheckpoint = async (place: AttackPlace, userid: number): Promise<AttackCheckpoint | null> => {
  if (place.kind === "row") return readCheckpoint(place.row.basesaveid);
  if (place.kind === "inferno-player") return readInfernoPlayerCheckpoint(place.basesaveid);
  return (await readRowlessCheckpoint(rowlessRef(place, userid)))?.checkpoint ?? null;
};

const store = async (place: AttackPlace, userid: number, checkpoint: AttackCheckpoint): Promise<void> => {
  if (place.kind === "row") {
    await storeCheckpoint(place.row.basesaveid, checkpoint);
    await holdForLanding(place.row);
  } else if (place.kind === "inferno-player") {
    await storeInfernoPlayerCheckpoint(place.basesaveid, checkpoint);
  } else {
    await storeRowlessCheckpoint({ ...rowlessRef(place, userid), flingerCapacity: place.flingerCapacity, checkpoint });
  }
};

/** The attacker's cells the save spent from, in its order, where no checkpoint has named them. */
const sentSources = (monsterupdate: unknown, session: AttackSession): string[] => {
  const housed = session.entryHoused ?? {};
  const sent = Array.isArray(monsterupdate)
    ? monsterupdate.map((entry: { baseid?: unknown } | null) => String(entry?.baseid ?? "")).filter((id) => id in housed)
    : [];
  return [...new Set([...sent, ...Object.keys(housed)])];
};

/**
 * Keeps the finished battle of a save that could not be replayed in time.
 * The caller holds the attack's final lock. Never throws: the save is answered
 * the same either way.
 *
 * @param arrivedAt - Server seconds when the save's replay began: the wait for it is no time played.
 * @returns Whether it is now what the attack lands from.
 */
export const keepDeferredSave = async (
  place: AttackPlace,
  session: AttackSession,
  sent: SentBattle,
  arrivedAt: number
): Promise<boolean> => {
  const userid = session.attackerid;
  const kept = (outcome: string): boolean => {
    logger.info("The battle of deferred save {attackid} by {userid}: {outcome}", {
      event: "attack-deferred-save",
      attackid: session.attackid,
      userid,
      kind: place.kind,
      outcome,
    });
    return outcome === "kept";
  };
  try {
    // The lock runs out by itself: whoever took it since may have landed the attack.
    if ((await openAttackId(place, userid)) !== session.attackid) return kept("over");

    const held = await heldCheckpoint(place, userid);
    const own = held?.attackid === session.attackid ? held : null;
    // A Repeat attack lands by its own plan.
    if (own?.fightOn) return kept("repeat");

    const input = parseCheckpoint({
      tick: battleTick(sent.tick),
      flinglog: sent.flinglog,
      sources: own?.sources ?? sentSources(sent.monsterupdate, session),
    });
    if ("refused" in input) return kept(input.refused);
    if (checkpointAhead(session.startedat, input.tick, arrivedAt)) return kept("ahead");
    const refusal = checkpointExtends(own, input);
    if (refusal) return kept(refusal);

    const defenderid =
      place.kind === "row" ? place.row.saveuserid : place.kind === "inferno-player" ? place.defenderid : userid;
    await store(place, userid, {
      ...newCheckpoint(session, defenderid, input, arrivedAt),
      saved: sent.left === true ? "left" : "ended",
    });
    return kept("kept");
  } catch (err) {
    logger.error(`The battle of deferred save ${session.attackid} by ${userid} was not kept: ${err}`);
    return false;
  }
};
