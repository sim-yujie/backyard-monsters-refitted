import type { EntityManager } from "@mikro-orm/core";

import { yardEventByKey, type YardEventDefinition } from "../../../game-data/events/yardEvents.js";
import {
  bonusNumberOf,
  EVENT_COPY_YARDS,
  EVENT_OF_YARD,
  EVENT_YARDS,
  EVENT_YARDS_MAP,
  eventYardOrder,
  isCopyYardId,
  mainYardCount,
} from "../../../game-data/tribes/events/index.js";
import { Env } from "../../../enums/Env.js";
import { eventYardRefusedErr } from "../../../errors/errors.js";
import type { SaveData } from "../../../types/EntityData.js";
import { eventPlayerOf, type EventPlayerSave } from "../eventPlayer.js";
import { waveProgressStore } from "../waves/waveProgress.js";
import { brukwarScore } from "./brukwarScore.js";
import { ensureBonusCopy } from "./bonusYardCopy.js";
import { copyOfOwnYard } from "./ownYardCopy.js";
import { liveYardEventRun } from "./yardEventRun.js";
import { buildingsNow, type TimedRow } from "../../yard/yardNow.js";
import { readBonusCopy, readYardCopy, readYardStates, repairsAt, standingChampions, standingHealth, writeYardCopyOnce, yardStanding, type YardState } from "./yardStore.js";

/**
 * Who may attack which Brukkarg event yard, and the event's yards as the
 * player sees them (beta 10, bruk-port).
 *
 * - An event must be on (`yardEventRun.ts`, the dashboard's event control) and the yard one of its own.
 * - Creature Carnage: Town Hall 2 to 4 (Flash `Battletoads.doesQualify`).
 * - The yards fall in order: only the first one not yet wrecked can be
 *   attacked (Flash attacks the lowest yard not destroyed).
 * - Brukkarg War: yard k (1-based) opens once 5k waves are beaten (Flash
 *   `readyToAttackNextYard`); the fifth is a scrambled copy of the player's own
 *   yard (`ownYardCopy.ts`), made once per run the first time it opens
 *   ({@link ensureYardCopy}). Three optional bonus yards follow it one by
 *   one, with no more waves: copies of other players' yards
 *   (`bonusYardCopy.ts`), also made at the first attack.
 */

/**
 * Waves beaten in the Brukkarg War run, as the wave events keep them
 * (`waveProgressStore`, `event_progress.counter` of the run's row).
 * Swappable for the tests, and for trying the yards without the waves.
 */
export type WavesBeaten = (em: EntityManager, userid: number, runId: string) => Promise<number>;

const sqlWavesBeaten: WavesBeaten = async (em, userid, runId) => (await waveProgressStore().read(em, userid, runId)).beaten;

/** Local only: `BRUKWAR_NO_WAVES=1` opens every Brukkarg yard without waves (never on production). */
export const noWaves = (env: NodeJS.ProcessEnv = process.env): boolean =>
  env.ENV !== Env.PROD && env.BRUKWAR_NO_WAVES === "1";

let wavesBeatenOf: WavesBeaten = async (em, userid, runId) => (noWaves() ? 1_000 : sqlWavesBeaten(em, userid, runId));

/** Swaps the waves source (tests); returns the one it replaced. */
export const useWavesBeaten = (next: WavesBeaten): WavesBeaten => {
  const before = wavesBeatenOf;
  wavesBeatenOf = next;
  return before;
};

/** One yard of the event as the Events card shows it. */
export interface EventYardView {
  readonly baseid: string;
  /** 1-based place in the attack order. */
  readonly index: number;
  readonly destroyed: boolean;
  /** The damage the player's last attack left, 0-100 (0 once repaired). */
  readonly damage: number;
  /** When a damaged yard is whole again (unix s), 0 for none. */
  readonly repairsAt: number;
  /** The yard to attack now. */
  readonly next: boolean;
  /** Brukkarg War: waves to beat before it opens; 0 when open. */
  readonly wavesNeeded: number;
  /** The copy of the player's own yard. */
  readonly copy: boolean;
  /** An optional yard after the event's last: 1, 2 or 3; absent on the event's own yards. */
  readonly bonus?: number;
}

export interface EventYardsAnswer {
  readonly event: string;
  readonly runId: string;
  readonly endsAt: number;
  readonly yards: readonly EventYardView[];
  /** Yards wrecked, the bonus ones too. */
  readonly beaten: number;
  /** Why the player cannot take part, or null. */
  readonly locked: string | null;
  /** Brukkarg War: waves beaten so far. */
  readonly waves?: number;
  /** Brukkarg War: the run's score, 1 per wave and 1,000 per yard (`brukwarScore.ts`). */
  readonly score?: number;
  /** The prizes, by yards beaten (`game-data/events/yardEvents.ts`). */
  readonly prizes: YardEventDefinition["prizes"];
}

/** Why the player is outside the event, or null. */
export const playerLockOf = (event: YardEventDefinition, save: EventPlayerSave | null | undefined): "townHall" | "tutorial" | null => {
  const player = eventPlayerOf(save);
  if (!player.tutorialDone) return "tutorial";
  const hall = event.townHall;
  if (hall && (player.townHall < hall.min || player.townHall > hall.max)) return "townHall";
  return null;
};

const LOCK_WORDS = { townHall: "For Town Hall 2 to 4.", tutorial: "Finish the guided start first." } as const;

/** The yards with the player's progress, and which one is next. */
export const eventYardViews = (
  event: YardEventDefinition,
  states: ReadonlyMap<string, YardState>,
  waves: number,
  now: number
): EventYardView[] => {
  const order = eventYardOrder(event.key);
  const nextIndex = order.findIndex((baseid) => !states.get(baseid)?.destroyed);
  return order.map((baseid, index) => {
    const state = states.get(baseid);
    const health = standingHealth(state, now);
    const bonus = bonusNumberOf(baseid);
    const need = event.wavesPerYard && !bonus ? event.wavesPerYard * (index + 1) : 0;
    return {
      baseid,
      index: index + 1,
      destroyed: Boolean(state?.destroyed),
      damage: Object.keys(health).length > 0 ? (state?.damage ?? 0) : 0,
      repairsAt: repairsAt(state, now),
      next: index === nextIndex,
      wavesNeeded: Math.max(0, need - waves),
      copy: isCopyYardId(baseid),
      ...(bonus ? { bonus } : {}),
    };
  });
};

/** `GET /bm/events/yards`: the event on now with the player's yards, or null when none runs. */
export const eventYardsAnswer = async (
  em: EntityManager,
  userid: number,
  save: EventPlayerSave | null | undefined,
  now: number
): Promise<EventYardsAnswer | null> => {
  const live = liveYardEventRun(now);
  if (!live) return null;
  const [states, waves] = await Promise.all([
    readYardStates(em, userid, live.id),
    live.event.wavesPerYard ? wavesBeatenOf(em, userid, live.id) : Promise.resolve(0),
  ]);
  const yards = eventYardViews(live.event, states, waves, now);
  const lock = playerLockOf(live.event, save);
  const beaten = yards.filter((yard) => yard.destroyed).length;
  // The score counts the waves really won, also with the local no-waves switch on.
  const scored = live.event.wavesPerYard && noWaves() ? await sqlWavesBeaten(em, userid, live.id) : waves;
  return {
    event: live.event.key,
    runId: live.id,
    endsAt: live.run.endsAt,
    yards,
    beaten,
    locked: lock ? LOCK_WORDS[lock] : null,
    ...(live.event.wavesPerYard
      ? { waves, score: brukwarScore(scored, beaten, live.event.wavesPerYard * mainYardCount(live.event.key)) }
      : {}),
    prizes: live.event.prizes,
  };
};

/** What an attack start needs of the yard it may attack. */
export interface AttackableEventYard {
  readonly event: YardEventDefinition;
  readonly runId: string;
  readonly baseid: string;
  /** The yard as it is fought: the template (or the player's copy) with its standing health. */
  readonly yard: SaveData;
  readonly state: YardState | null;
}

/**
 * The yard `baseid` if the player may attack it now; otherwise the refusal
 * (`eventYardRefusedErr`), before anything is written.
 */
export const requireAttackableEventYard = async (
  em: EntityManager,
  userid: number,
  save: EventPlayerSave | null | undefined,
  baseid: string,
  now: number
): Promise<AttackableEventYard> => {
  const live = liveYardEventRun(now);
  if (!live) throw eventYardRefusedErr("noEvent");
  if (EVENT_OF_YARD.get(baseid) !== live.event.key) throw eventYardRefusedErr("notThisEvent");
  const lock = playerLockOf(live.event, save);
  if (lock) throw eventYardRefusedErr(lock);

  const states = await readYardStates(em, userid, live.id);
  const waves = live.event.wavesPerYard ? await wavesBeatenOf(em, userid, live.id) : 0;
  const views = eventYardViews(live.event, states, waves, now);
  const view = views.find((one) => one.baseid === baseid)!;
  const next = views.find((one) => one.next);
  if (view.destroyed) throw eventYardRefusedErr("destroyed", { next: next?.baseid ?? null });
  if (!view.next) throw eventYardRefusedErr("notNext", { next: next?.baseid ?? null });
  if (view.wavesNeeded > 0) throw eventYardRefusedErr("waves", { waves: view.wavesNeeded });

  const own = save && standingSource(save);
  const template = view.bonus
    ? await ensureBonusCopy(em, userid, live.id, baseid, own)
    : view.copy
      ? await ensureYardCopy(em, userid, live.id, live.event.key, own)
      : EVENT_YARDS_MAP.get(baseid)!;
  const state = states.get(baseid) ?? null;
  return {
    event: live.event,
    runId: live.id,
    baseid,
    yard: yardStanding(template, baseid, standingHealth(state, now), standingChampions(state, now)),
    state,
  };
};

/** What a copy of a yard is made of, its buildings as they stand now: a tower finished since the last write is copied finished. */
const standingSource = (save: object): Record<string, unknown> => {
  const { level, academy, champion, storedata } = save as Record<string, unknown>;
  return { level, buildingdata: buildingsNow(save as TimedRow), academy, champion, storedata };
};

/** The run's copy of the player's yard: the one stored, or one made now from `save` and stored. */
export const ensureYardCopy = async (
  em: EntityManager,
  userid: number,
  runId: string,
  key: keyof typeof EVENT_YARDS,
  save: Record<string, unknown> | null | undefined
): Promise<SaveData> => {
  const template = EVENT_COPY_YARDS[key]!;
  const stored = await readYardCopy(em, userid, runId);
  if (stored) return stored as SaveData;
  return (await writeYardCopyOnce(em, userid, runId, copyOfOwnYard(template, save))) as SaveData;
};

/**
 * A wave just won, in its landing's transaction: the one that opens the run's
 * copy yard (Brukkarg War's 25th) takes the copy there and then, of the very
 * yard that held (owner, 24 Dec 2026), so nobody can strip the yard first and
 * then attack an easy copy. A player past that wave with no copy still gets
 * one as the yard opens ({@link ensureYardCopy}).
 */
export const copyYardAfterWave = async (
  tx: EntityManager,
  userid: number,
  runId: string,
  eventKey: string,
  wave: number,
  save: Record<string, unknown>
): Promise<boolean> => {
  const event = yardEventByKey(eventKey);
  if (!event?.wavesPerYard || !EVENT_COPY_YARDS[event.key]) return false;
  if (wave !== event.wavesPerYard * mainYardCount(event.key)) return false;
  await ensureYardCopy(tx, userid, runId, event.key, save && standingSource(save));
  return true;
};

/** The yard a landing replays over: the template, or the stored copy. */
export const fightTemplateOf = async (em: EntityManager, userid: number, runId: string, baseid: string): Promise<SaveData | null> => {
  if (bonusNumberOf(baseid)) return (await readBonusCopy(em, userid, runId, baseid)) as SaveData | null;
  if (!isCopyYardId(baseid)) return EVENT_YARDS_MAP.get(baseid) ?? null;
  return (await readYardCopy(em, userid, runId)) as SaveData | null;
};

/**
 * An event yard opened to look at (`wmview`): the yard the event on now
 * serves, with the player's standing damage, or null outside its event. The
 * copy yard shows only once it is made.
 */
export const viewEventYard = async (em: EntityManager, userid: number, baseid: string, now: number): Promise<SaveData | null> => {
  const live = liveYardEventRun(now);
  if (!live || EVENT_OF_YARD.get(baseid) !== live.event.key) return null;
  const template = await fightTemplateOf(em, userid, live.id, baseid);
  if (!template) return null;
  const states = await readYardStates(em, userid, live.id);
  const state = states.get(baseid);
  return yardStanding(template, baseid, standingHealth(state, now), standingChampions(state, now));
};
