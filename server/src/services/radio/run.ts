import type { EntityManager } from "@mikro-orm/postgresql";

import { AWAY_SECONDS, RETRY_SECONDS, SEND_AT_ONCE, STALE_SECONDS, radioSetup, type RadioSetup } from "../../config/RadioTowerConfig.js";
import { logger } from "../../utils/logger.js";
import { decide } from "./decide.js";
import { discordCalls, type Answer, type CallFetch, type DiscordCalls } from "./discordCalls.js";
import { eventsOf, lookAt, readYards } from "./look.js";
import { radioSeenAt, readRadioOn, setRadioHooks, setRadioOn } from "./state.js";
import {
  claimLooks,
  claimMessages,
  deleteMessage,
  dropAlerts,
  dropAllAlerts,
  duePlayers,
  finishLook,
  keepChannel,
  lookSoon,
  markTrying,
  nextDue,
  pastNonce,
  pause,
  postpone,
  queueMessage,
  retryAt,
  seenByOnline,
  takeWaiting,
  testArrived,
  testLost,
  type LookJob,
  type MessageRow,
} from "./store.js";

/**
 * The Radio Tower's background work (docs/design/radio-tower.md): due looks,
 * due alerts, and the messages to Discord. One pass does everything due, then
 * it sleeps until the nearest stored time, half a minute at most (which is
 * also how often the switch is read again). Nothing in the game waits for it.
 */

export interface RadioDeps {
  readonly em: () => EntityManager;
  /** When each player's game last pinged (`last-seen:main:<id>`), null for none kept. */
  readonly lastSeen: (userids: readonly number[]) => Promise<(number | null)[]>;
  readonly setup?: () => RadioSetup | null;
  readonly fetch?: CallFetch;
  readonly nowMs?: () => number;
  readonly sleep?: (ms: number) => Promise<unknown>;
}

const LOOKS_AT_ONCE = 50;
const DECIDE_AT_ONCE = 50;
const LONGEST_SLEEP_MS = 30_000;
const SHORTEST_SLEEP_MS = 1_000;

const wholeSeconds = (seconds: number): number => Math.max(1, Math.ceil(seconds));

export const makeRadio = (deps: RadioDeps) => {
  const { em, setup = radioSetup, nowMs = Date.now } = deps;
  const now = (): number => Math.floor(nowMs() / 1000);
  const calls: DiscordCalls = discordCalls({
    config: () => setup()?.discord ?? null,
    nowMs,
    ...(deps.fetch && { fetch: deps.fetch }),
    ...(deps.sleep && { sleep: deps.sleep }),
  });

  /** The last sign of each player's game: this process's memory, or the mark every server shares. */
  const seenAt = async (userids: readonly number[]): Promise<(number | null)[]> => {
    const shared = await deps.lastSeen(userids);
    return userids.map((userid, i) => Math.max(shared[i] ?? 0, radioSeenAt(userid) ?? 0) || null);
  };

  /** Due looks, a batch at a time. Returns how many players were looked at. */
  const looks = async (): Promise<number> => {
    const at = now();
    const jobs = await claimLooks(em(), at, LOOKS_AT_ONCE);
    if (jobs.length === 0) return 0;
    const seen = await seenAt(jobs.map((job) => job.userid));
    const online: number[] = [];
    const away: [LookJob, number | null][] = [];
    jobs.forEach((job, i) => {
      const last = seen[i] ?? null;
      if (last !== null && at - last < AWAY_SECONDS) online.push(job.userid);
      else away.push([job, last]);
    });
    if (online.length > 0) await seenByOnline(em(), online, at);
    const events = away.some(([job]) => job.kinds.includes("events")) ? eventsOf(at) : [];
    for (const [job, last] of away) {
      try {
        const yards = await readYards(em(), job.userid, job.kinds);
        const { found, next } = lookAt(yards, job.kinds, Math.max(job.told_to, last ?? 0, at - STALE_SECONDS), at, events);
        await finishLook(em(), job, found, at, next);
      } catch (error) {
        // Its turn comes again in two minutes (`claimLooks`).
        logger.warn(`Radio Tower: the yards of user ${job.userid} could not be looked at: ${String(error)}`);
      }
    }
    return jobs.length;
  };

  /** One player's waiting alerts: dropped, asked again later, or made into a message. False: another server has them. */
  const settle = async (userid: number, gameUrl: string): Promise<boolean> => {
    const [seen] = await seenAt([userid]);
    return em().transactional(async (tx) => {
      const at = now();
      const taken = await takeWaiting(tx, userid);
      // Another server has it.
      if (!taken) return false;
      const { tower, sends, busy, alerts } = taken;
      if (!tower || !sends) {
        await dropAllAlerts(tx, userid);
        return true;
      }
      // The last message is still on its way: one at a time.
      if (busy) {
        await postpone(tx, userid, at + 60);
        return true;
      }
      const decision = decide({
        now: at,
        alerts,
        kinds: tower.kinds,
        daily: tower.daily,
        quiet: { on: tower.quiet_on, from: tower.quiet_from, to: tower.quiet_to },
        tz: tower.tz,
        day: tower.day,
        dayCount: tower.day_count,
        attackSentAt: tower.attack_sent_at,
        seenAt: seen ?? null,
        gameUrl,
      });
      if (decision.do === "drop") await dropAlerts(tx, alerts.map((alert) => alert.id));
      else if (decision.do === "wait") {
        await dropAlerts(tx, decision.drop);
        await postpone(tx, userid, decision.until);
      } else await queueMessage(tx, tower, alerts, decision, at);
      return true;
    });
  };

  const alerts = async (gameUrl: string): Promise<number> => {
    // While Discord rests, news goes on joining instead of piling up as messages.
    if (calls.rest() > 0) return 0;
    const players = await duePlayers(em(), now(), DECIDE_AT_ONCE);
    let settled = 0;
    for (const userid of players) if (await settle(userid, gameUrl)) settled += 1;
    return settled;
  };

  const giveUp = async (row: MessageRow, why: string): Promise<void> => {
    await deleteMessage(em(), row.id);
    if (row.test) await testLost(em(), row.userid);
    logger.info(`Radio Tower: a message to user ${row.userid} was dropped: ${why}`);
  };

  /** Tries again later what surely did not arrive. */
  const later = async (row: MessageRow, seconds: number | null, tries = row.tries): Promise<void> => {
    if (seconds === null && tries >= RETRY_SECONDS.length) return giveUp(row, "no luck after every try");
    const at = now() + wholeSeconds(Math.max(seconds ?? RETRY_SECONDS[tries]!, calls.rest()));
    if (at >= row.expires_at) return giveUp(row, "too late by the next try");
    await retryAt(em(), row.id, at, true);
  };

  /** 50007 or 50278: ask the server which it is. Anything unclear is our problem, never the player's. */
  const unreachable = async (row: MessageRow, account: string): Promise<void> => {
    const member = await calls.member(account);
    const why = member.kind === "ok" ? "blocked" : member.kind === "refused" && (member.code === 10007 || member.code === 10013) ? "left" : null;
    if (!why) return later(row, 600);
    await deleteMessage(em(), row.id);
    await pause(em(), row.userid, why);
    if (row.test) await testLost(em(), row.userid);
  };

  const deliver = async (row: MessageRow): Promise<void> => {
    const { account } = row;
    if (!account || !row.wanted) return void (await deleteMessage(em(), row.id));
    if (now() >= row.expires_at) return giveUp(row, "too old");
    if (pastNonce(row, now())) return giveUp(row, "it may have arrived already");

    let { channel } = row;
    if (!channel) {
      const wait = calls.takeOpening();
      if (wait > 0) return later(row, wait);
      const opened = await calls.open(account);
      if (opened.kind === "ok" && /^\d{1,21}$/.test(String(opened.data?.id))) {
        channel = String(opened.data.id);
        await keepChannel(em(), row.userid, account, channel);
      } else if (opened.kind === "refused" && UNREACHABLE.has(opened.code)) return unreachable(row, account);
      // Opening twice gives the same chat, so an unclear answer is safe to repeat.
      else {
        await markTrying(em(), row.id, now());
        return later(row, opened.kind === "later" ? opened.seconds : null, row.tries + 1);
      }
    }

    await markTrying(em(), row.id, now());
    const sent: Answer = await calls.send(channel, row.content, `radio-${row.id}`);
    if (sent.kind === "ok") {
      await deleteMessage(em(), row.id);
      if (row.test) await testArrived(em(), row.userid, account, now());
      return;
    }
    if (sent.kind === "later") return later(row, sent.seconds, row.tries + 1);
    if (sent.kind === "unsure") return void (await retryAt(em(), row.id, now() + RETRY_SECONDS[0], false));
    if (UNREACHABLE.has(sent.code)) return unreachable(row, account);
    // "Unknown Channel": the kept chat is gone; the next try opens it again.
    if (sent.code === 10003) {
      await keepChannel(em(), row.userid, account, null);
      return later(row, 1, row.tries + 1);
    }
    logger.warn(`Radio Tower: Discord refused a message (${sent.status}, code ${sent.code || "none"})`);
    return giveUp(row, "refused");
  };

  const messages = async (): Promise<number> => {
    if (calls.rest() > 0) return 0;
    const rows = await claimMessages(em(), now(), SEND_AT_ONCE * 2);
    const queue = [...rows];
    const lane = async (): Promise<void> => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        try {
          await deliver(row);
        } catch (error) {
          // It is tried again in a minute (`claimMessages`).
          logger.warn(`Radio Tower: message ${row.id} stopped: ${String(error)}`);
        }
      }
    };
    await Promise.all(Array.from({ length: SEND_AT_ONCE }, lane));
    return rows.length;
  };

  /** Everything due now. Returns the milliseconds to sleep. */
  const pass = async (stopped: () => boolean = () => false): Promise<number> => {
    const current = setup();
    const on = await readRadioOn(em(), current);
    setRadioOn(on);
    if (!on || !current) return LONGEST_SLEEP_MS;
    for (let busy = true; busy && !stopped(); ) {
      const sending = messages();
      const [looked, settled, sent] = await Promise.all([looks(), alerts(current.gameUrl), sending]);
      busy = looked + settled + sent > 0;
    }
    const next = await nextDue(em());
    const wait = next === null ? LONGEST_SLEEP_MS : next * 1000 - nowMs();
    return Math.min(LONGEST_SLEEP_MS, Math.max(SHORTEST_SLEEP_MS, wait, Math.min(LONGEST_SLEEP_MS, calls.rest() * 1000)));
  };

  return { pass, calls, now };
};

/** "Cannot send messages to this user", and the same "due to having no mutual guilds". */
const UNREACHABLE: ReadonlySet<number> = new Set([50007, 50278]);

/** Starts it; returns the stop, which waits for the message being sent. */
export const startRadio = (deps: RadioDeps): (() => Promise<void>) => {
  const radio = makeRadio(deps);
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> | null = null;
  let again = false;
  let plannedAt = Infinity;

  /** Runs in `ms`, or when it already would if that is sooner: a stream of wakes never puts it off. */
  const plan = (ms: number): void => {
    if (stopped || Date.now() + ms >= plannedAt) return;
    if (timer) clearTimeout(timer);
    plannedAt = Date.now() + ms;
    timer = setTimeout(run, ms);
    timer.unref?.();
  };
  const run = (): void => {
    plannedAt = Infinity;
    if (running) {
      again = true;
      return;
    }
    running = radio
      .pass(() => stopped)
      .catch((error) => {
        logger.warn(`Radio Tower: ${String(error)}`);
        return LONGEST_SLEEP_MS;
      })
      .then((ms) => {
        running = null;
        plan(again ? SHORTEST_SLEEP_MS : ms);
        again = false;
      });
  };
  setRadioHooks({
    // A second later, so the transaction that wrote it has ended.
    wake: () => (running ? void (again = true) : plan(SHORTEST_SLEEP_MS)),
    onReturn: (userid) => {
      if (setup(deps)) void lookSoon(deps.em(), userid, radio.now()).catch((error) => logger.warn(`Radio Tower: ${String(error)}`));
    },
  });
  run();
  return async () => {
    stopped = true;
    setRadioHooks(null);
    if (timer) clearTimeout(timer);
    await running;
  };
};

const setup = (deps: RadioDeps): RadioSetup | null => (deps.setup ?? radioSetup)();
