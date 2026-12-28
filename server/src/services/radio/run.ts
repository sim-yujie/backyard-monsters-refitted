import type { EntityManager } from "@mikro-orm/postgresql";

import { AWAY_SECONDS, NOTICE_WAIT_SECONDS, RETRY_SECONDS, SEND_AT_ONCE, STALE_SECONDS, radioSetup, type RadioSetup } from "../../config/RadioTowerConfig.js";
import { logger } from "../../utils/logger.js";
import { decide } from "./decide.js";
import { discordCalls, type Answer, type CallFetch, type DiscordCalls } from "./discordCalls.js";
import { eventsOf, lookAt, readYards } from "./look.js";
import { radioSeenAt, readRadioOn, setRadioHooks, setRadioOn } from "./state.js";
import { returnSignals, signalsWaiting, takeSignals, type Signal } from "./signal.js";
import {
  backToWaiting,
  budgetOf,
  claimLooks,
  claimMessages,
  dropAllAlerts,
  dropExpired,
  duePlayers,
  endMessage,
  finishLook,
  keepChannel,
  keepWaiting,
  lookSoon,
  markNoted,
  markTrying,
  missedNotices,
  nextDue,
  noteNews,
  pastNonce,
  postpone,
  queueMessage,
  quietOf,
  readNotices,
  retryAt,
  seenByOnline,
  sendersAmong,
  takeMessage,
  takeWaiting,
  type End,
  type LookJob,
  type MessageRow,
  type TowerRow,
} from "./store.js";

/**
 * The Radio Tower's background work (docs/design/radio-tower.md): news from
 * the game, due looks, due alerts, and the messages to Discord. One pass does
 * everything due, a batch at a time with the dashboard's switch read before
 * each, then sleeps until the nearest stored time, half a minute at most.
 * Nothing in the game waits for it.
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
const CLAIM_AT_ONCE = SEND_AT_ONCE * 2;
const NEWS_AT_ONCE = 200;
const EXPIRED_AT_ONCE = 1_000;
const CATCH_UP_MOST = 5_000;
/** Between two looks for a notice whose attack has not committed yet. */
const NOTICE_SLEEP_MS = 5_000;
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

  let caughtUp = false;
  /** News from the game becomes alerts. Returns how many pieces were read. */
  const news = async (): Promise<number> => {
    if (!caughtUp) {
      const at = now();
      returnSignals((await missedNotices(em(), at, CATCH_UP_MOST)).map((notice) => ({ notice, at })));
      caughtUp = true;
    }
    const signals = takeSignals(NEWS_AT_ONCE);
    if (signals.length === 0) return 0;
    const at = now();
    /** Asked again, unless it is too long ago: rolled back, or the database is away. */
    const again = (some: readonly Signal[]): void => returnSignals(some.filter((one) => at - one.at < NOTICE_WAIT_SECONDS));
    try {
      const committed = await readNotices(em(), signals.flatMap((one) => ("notice" in one ? [one.notice] : [])));
      const heard = [...committed, ...signals.flatMap((one) => ("notice" in one ? [] : [{ ...one, notice: null }]))];
      const senders = await sendersAmong(em(), [...new Set(heard.map((one) => one.userid))]);
      await markNoted(em(), committed.flatMap((one) => (senders.has(one.userid) ? [] : [one.notice!])), at);
      const failed = new Set<number>();
      for (const [userid, some] of Map.groupBy(heard, (one) => one.userid)) {
        if (!senders.has(userid)) continue;
        try {
          await noteNews(em(), userid, some, at);
        } catch (error) {
          failed.add(userid);
          logger.warn(`Radio Tower: news for user ${userid} not noted: ${String(error)}`);
        }
      }
      const byNotice = new Map(committed.map((one) => [one.notice, one.userid]));
      const left = signals.filter((one) => {
        const userid = "notice" in one ? byNotice.get(one.notice) : one.userid;
        return userid === undefined || failed.has(userid);
      });
      again(left);
      return signals.length - left.length;
    } catch (error) {
      again(signals);
      throw error;
    }
  };

  /** One player's waiting alerts: dropped, asked again later, or made into a message. False: another server has them. */
  const settle = async (userid: number, gameUrl: string): Promise<boolean> => {
    const [seen] = await seenAt([userid]);
    return em().transactional(async (tx) => {
      const at = now();
      const taken = await takeWaiting(tx, userid);
      if (!taken) return false;
      const { tower, sends, busy, alerts } = taken;
      if (!sends) await dropAllAlerts(tx, userid);
      // The last message is still on its way: one at a time.
      else if (busy) await postpone(tx, userid, at + 60);
      else {
        const decision = decide({ ...wishes(tower), now: at, alerts, budget: budgetOf(tower), seenAt: seen ?? null, gameUrl });
        if (decision.do === "drop") await dropAllAlerts(tx, userid);
        else if (decision.do === "wait") await keepWaiting(tx, userid, decision.alerts, decision.until);
        else await queueMessage(tx, tower, decision.alerts, decision, at);
      }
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

  const end = async (row: MessageRow, how: End, why: string): Promise<void> => {
    if (await endMessage(em(), row, how, now())) logger.info(`Radio Tower: a message to user ${row.userid} was dropped: ${why}`);
  };

  /** Tries again later what surely did not arrive this time; an earlier try may have (`row.unsure_at`). */
  const later = async (row: MessageRow, seconds: number | null, tries = row.tries): Promise<void> => {
    const how = row.unsure_at === null ? "failed" : "unsure";
    if (seconds === null && tries >= RETRY_SECONDS.length) return end(row, how, "no luck after every try");
    const at = now() + wholeSeconds(Math.max(seconds ?? RETRY_SECONDS[tries]!, calls.rest()));
    if (at >= row.expires_at) return end(row, how, "too late by the next try");
    if (pastNonce(row.unsure_at, at)) return end(row, how, "an earlier try may have arrived");
    await retryAt(em(), row, at, tries);
  };

  /** 50007 or 50278: ask the server which it is. Anything unclear is our problem, never the player's. */
  const unreachable = async (row: MessageRow): Promise<void> => {
    const member = await calls.member(row.account);
    const why = member.kind === "ok" ? "blocked" : member.kind === "refused" && (member.code === 10007 || member.code === 10013) ? "left" : null;
    return why ? end(row, why, why) : later(row, 600);
  };

  /**
   * The last word before a call: whether the message may still go to that
   * account, in that chat (null: its chat is opened first), and with what. All
   * of it is read again under the player's lock: the link, the test, the
   * switches, and for alerts also whether they are away, their quiet hours,
   * kinds and day.
   */
  const lastWord = async (row: MessageRow, channel: string | null, gameUrl: string): Promise<string | null> => {
    const [seen] = row.test ? [null] : await seenAt([row.userid]);
    let over: End | null = null;
    const content = await em().transactional(async (tx) => {
      const at = now();
      const taken = await takeMessage(tx, row, channel);
      // Switched off for everybody: it stays until it is too old.
      if (!taken?.on) return null;
      const maybe = row.unsure_at !== null;
      if (!taken.wanted || at >= row.expires_at || pastNonce(row.unsure_at, at)) {
        over = maybe ? "unsure" : "failed";
        return null;
      }
      if (row.test) {
        if (channel) await markTrying(tx, row, at, null);
        return taken.content;
      }
      const decision = decide({ ...wishes(taken.tower), now: at, alerts: taken.alerts, budget: taken.budget, seenAt: seen ?? null, gameUrl, leaving: true });
      if (decision.do === "wait" && !maybe) {
        await backToWaiting(tx, taken.tower, row, decision.alerts, decision.until, at);
        return null;
      }
      if (decision.do !== "send") {
        over = maybe ? "unsure" : "failed";
        return null;
      }
      if (channel) await markTrying(tx, row, at, decision);
      return decision.content;
    });
    if (over) await end(row, over, "no longer wanted, or too late");
    return content;
  };

  const deliver = async (row: MessageRow, gameUrl: string): Promise<void> => {
    let { channel } = row;
    if (!channel) {
      const wait = calls.takeOpening();
      if (wait > 0) return later(row, wait);
      const opened = await calls.open(row.account, async () => ((await lastWord(row, null, gameUrl)) === null ? null : true));
      if (opened.kind === "stopped") return;
      if (opened.kind === "ok" && /^\d{1,21}$/.test(String(opened.data?.id))) {
        channel = String(opened.data.id);
        await keepChannel(em(), row, channel);
      } else if (opened.kind === "refused" && UNREACHABLE.has(opened.code)) return unreachable(row);
      // Opening twice gives the same chat, so an unclear answer is safe to repeat.
      else return later(row, opened.kind === "later" ? opened.seconds : null, row.tries + 1);
    }

    const chat = channel;
    const sent: Answer = await calls.send(chat, () => lastWord(row, chat, gameUrl), `radio-${row.id}`);
    if (sent.kind === "stopped") return;
    if (sent.kind === "ok") return void (await endMessage(em(), row, "arrived", now()));
    if (sent.kind === "later") return later(row, sent.seconds, row.tries + 1);
    if (sent.kind === "unsure") {
      const at = now() + wholeSeconds(Math.max(RETRY_SECONDS[0], calls.rest()));
      if (pastNonce(row.unsure_at ?? now(), at)) return end(row, "unsure", "it may have arrived");
      return void (await retryAt(em(), row, at, row.tries + 1, true));
    }
    if (UNREACHABLE.has(sent.code)) return unreachable(row);
    // "Unknown Channel": the kept chat is gone; the next try opens it again.
    if (sent.code === 10003) {
      await keepChannel(em(), row, null);
      return later(row, 1, row.tries + 1);
    }
    logger.warn(`Radio Tower: Discord refused a message (${sent.status}, code ${sent.code || "none"})`);
    return end(row, row.unsure_at === null ? "failed" : "unsure", "refused");
  };

  const messages = async (gameUrl: string): Promise<number> => {
    if (calls.rest() > 0) return 0;
    const rows = await claimMessages(em(), now(), CLAIM_AT_ONCE);
    const queue = [...rows];
    const lane = async (): Promise<void> => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        try {
          await deliver(row, gameUrl);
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
    // While more messages wait than one round sends, news goes on joining.
    let full = false;
    for (let busy = true; busy && !stopped(); ) {
      const on = await readRadioOn(em(), current);
      setRadioOn(on);
      if (!on || !current) return LONGEST_SLEEP_MS;
      const read = await news();
      const old = await dropExpired(em(), now(), EXPIRED_AT_ONCE);
      const [looked, settled, sent]: number[] = await Promise.all([looks(), full || old >= EXPIRED_AT_ONCE ? 0 : alerts(current.gameUrl), messages(current.gameUrl)]);
      full = sent >= CLAIM_AT_ONCE;
      busy = read + looked + settled + sent > 0 || old >= EXPIRED_AT_ONCE;
    }
    const next = await nextDue(em());
    const wait = next === null ? LONGEST_SLEEP_MS : next * 1000 - nowMs();
    const longest = signalsWaiting() > 0 ? NOTICE_SLEEP_MS : LONGEST_SLEEP_MS;
    return Math.min(longest, Math.max(SHORTEST_SLEEP_MS, wait, Math.min(LONGEST_SLEEP_MS, calls.rest() * 1000)));
  };

  return { pass, news, calls, now };
};

/** What the player chose, as `decide` takes it. */
const wishes = (tower: TowerRow) => ({
  kinds: tower.kinds,
  daily: tower.daily,
  quiet: quietOf(tower),
  tz: tower.tz,
  attackSentAt: tower.attack_sent_at,
  since: tower.since,
});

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
