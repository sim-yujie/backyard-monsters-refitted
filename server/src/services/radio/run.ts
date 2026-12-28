import type { EntityManager } from "@mikro-orm/postgresql";

import { AWAY_SECONDS, CLAIM_AT_ONCE, NOTICE_WAIT_SECONDS, PRESENCE_RETRY_SECONDS, PRESENCE_WAIT_MS, RETRY_SECONDS, SEND_AT_ONCE, STALE_SECONDS, radioSetup, type RadioSetup } from "../../config/RadioTowerConfig.js";
import { logger } from "../../utils/logger.js";
import { decide } from "./decide.js";
import { discordCalls, type Answer, type CallFetch, type DiscordCalls } from "./discordCalls.js";
import { eventsOf, lookAt, readYards } from "./look.js";
import { forgetSignals, returnSignals, signalsWaiting, takeLost, takeSignals, type Signal } from "./signal.js";
import { radioSeenAt, readRadioOn, seenStored, seenToStore, setRadioHooks, setRadioOn } from "./state.js";
import {
  beginTry,
  budgetOf,
  claimLooks,
  clearNews,
  dropExpired,
  endTry,
  endTurn,
  finishLook,
  keepChannel,
  keepWaiting,
  lookSoon,
  markNoted,
  missedFinished,
  missedNotices,
  nextDue,
  onSince,
  noteNews,
  pastNonce,
  quietOf,
  RANK,
  readFinished,
  readNotices,
  seenByOnline,
  sendersAmong,
  storeSeen,
  takeTower,
  takeTurns,
  tryAgain,
  type CatchUp,
  type Heard,
  type LookJob,
  type Taken,
  type Turn,
} from "./store.js";
import { testText } from "./words.js";

/**
 * The Radio Tower's background work (docs/design/radio-tower.md): news from
 * the game, due looks, and the players whose turn it is to be sent something.
 * One pass does everything due, a batch at a time with the dashboard's switch
 * read before each, then sleeps until the nearest stored time, half a minute
 * at most. Nothing in the game waits for it. While it is off, all it does is
 * throw away what waited.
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
const NEWS_AT_ONCE = 200;
const EXPIRED_AT_ONCE = 1_000;
/** Between two looks for a notice whose attack has not committed yet. */
const NOTICE_SLEEP_MS = 5_000;
const LONGEST_SLEEP_MS = 30_000;
const SHORTEST_SLEEP_MS = 1_000;

export const makeRadio = (deps: RadioDeps) => {
  const { em, setup = radioSetup, nowMs = Date.now } = deps;
  const now = (): number => Math.floor(nowMs() / 1000);
  /** The first whole second that is `seconds`, one at least, away. */
  const secondsOn = (seconds: number): number => Math.ceil((nowMs() + Math.max(1, seconds) * 1000) / 1000);
  /** The server stops: nothing new is begun. */
  let halted = false;
  const calls: DiscordCalls = discordCalls({
    config: () => setup()?.discord ?? null,
    nowMs,
    ...(deps.fetch && { fetch: deps.fetch }),
    ...(deps.sleep && { sleep: deps.sleep }),
  });

  /**
   * The marks of these players' games that every server shares for two minutes,
   * or null when Redis does not say in time. Never asked while a row is locked:
   * a disconnecting player, and whoever waits for them, would wait for Redis.
   */
  const sharedSeen = async (userids: readonly number[]): Promise<(number | null)[] | null> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((done) => (timer = setTimeout(done, PRESENCE_WAIT_MS, null)));
    try {
      return await Promise.race([deps.lastSeen(userids), late]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
  /** The last sign of a player's game: the shared mark, this process's memory, or what was stored. */
  const lastSign = (shared: number | null | undefined, one: { readonly userid: number; readonly seen_at: number }): number =>
    Math.max(shared ?? 0, radioSeenAt(one.userid) ?? 0, one.seen_at);
  const storeLastSeen = async (all = false): Promise<void> => {
    const due = seenToStore(now(), all);
    await storeSeen(em(), due);
    seenStored(due);
  };

  /** Due looks, a batch at a time. Returns how many players were looked at. */
  const looks = async (): Promise<number> => {
    const at = now();
    const jobs = await claimLooks(em(), at, LOOKS_AT_ONCE);
    if (jobs.length === 0) return 0;
    const shared = await sharedSeen(jobs.map((job) => job.userid));
    // Their turn comes again in two minutes (`claimLooks`).
    if (shared === null) return jobs.length;
    const online: number[] = [];
    const away: [LookJob, number][] = [];
    jobs.forEach((job, i) => {
      const last = lastSign(shared[i], job);
      if (at - last < AWAY_SECONDS) online.push(job.userid);
      else away.push([job, last]);
    });
    if (online.length > 0) await seenByOnline(em(), online, at);
    const events = away.some(([job]) => job.kinds.includes("events")) ? eventsOf(at) : [];
    for (const [job, last] of away) {
      if (halted) break;
      try {
        const yards = await readYards(em(), job.userid, job.kinds);
        await finishLook(em(), job, lookAt(yards, job.kinds, Math.max(job.told_to, last, since ?? at, at - STALE_SECONDS), at, events), at);
      } catch (error) {
        // Its turn comes again in two minutes (`claimLooks`).
        logger.warn(`Radio Tower: the yards of user ${job.userid} could not be looked at: ${String(error)}`);
      }
    }
    return jobs.length;
  };

  /** Where the search for notices missed before the start is; null once it is done. */
  let catchUp: CatchUp | null = { until: now(), after: null };
  /** The same for the notices of finished jobs. */
  let catchUpJobs: CatchUp | null = catchUp;
  /** Since when it is on without a break; null while it is off. What happened before that is never told. */
  let since: number | null = null;

  /** Makes alerts of what was heard. Returns the players for whom it failed. */
  const note = async (heard: readonly Heard[], at: number): Promise<Set<number>> => {
    const senders = await sendersAmong(em(), [...new Set(heard.map((one) => one.userid))]);
    await markNoted(em(), heard.flatMap((one) => (one.notice === null || senders.has(one.userid) ? [] : [one.notice])), at);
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
    return failed;
  };

  /** News from the game becomes alerts. Returns how many pieces were read. */
  const news = async (): Promise<number> => {
    const lost = takeLost();
    if (lost > 0) logger.warn(`Radio Tower: ${lost} pieces of news found no room in memory and are lost`);
    const at = now();
    let read = 0;
    if (catchUp) {
      const { heard, next } = await missedNotices(em(), catchUp, since ?? catchUp.until, NEWS_AT_ONCE);
      const failed = await note(heard, at);
      returnSignals(heard.flatMap((one) => (failed.has(one.userid) ? [{ notice: one.notice, at }] : [])));
      catchUp = next;
      read = heard.length;
    }
    // Of a job that ended before it was switched on, only the notice may be of later.
    const recent = (heard: readonly Heard[]): Heard[] => heard.filter((one) => one.at > (since ?? at));
    if (catchUpJobs) {
      const { rows, next } = await missedFinished(em(), catchUpJobs, since ?? catchUpJobs.until, NEWS_AT_ONCE);
      const failed = await note(recent(rows.flatMap((row) => row.heard)), at);
      returnSignals(rows.flatMap((row) => (failed.has(row.userid) ? [{ finished: row.id, at }] : [])));
      catchUpJobs = next;
      read += rows.length;
    }
    const signals = takeSignals(NEWS_AT_ONCE);
    if (signals.length === 0) return read;
    let left: readonly Signal[] = signals;
    try {
      const committed = await readNotices(em(), signals.flatMap((one) => ("notice" in one ? [one.notice] : [])));
      const finished = await readFinished(em(), [...new Set(signals.flatMap((one) => ("finished" in one ? [one.finished] : [])))]);
      const direct = signals.flatMap((one) => ("userid" in one ? [{ ...one, notice: null }] : []));
      const failed = await note([...committed, ...recent(finished.flatMap((one) => one.heard)), ...direct], at);
      const byNotice = new Map<string | number, number>([...committed.map((one) => [one.notice, one.userid] as const), ...finished.map((one) => [one.id, one.userid] as const)]);
      left = signals.filter((one) => {
        const userid = "userid" in one ? one.userid : byNotice.get("notice" in one ? one.notice : one.finished);
        return userid === undefined || failed.has(userid);
      });
    } finally {
      // Not there after five minutes: rolled back, or the database is away.
      returnSignals(left.filter((one) => at - one.at < NOTICE_WAIT_SECONDS));
    }
    return read + signals.length - left.length;
  };

  type Verdict = { readonly do: "send"; readonly content: string; readonly rank: number } | { readonly do: "wait"; readonly until: number; readonly alerts: Taken["alerts"] } | { readonly do: "drop" };

  /** What is to become of this player's turn right now. The player's row is locked; the time and their last sign here are read last, with nothing waited for. */
  const judge = ({ tower, sends, account, alerts }: Taken, turn: Turn, shared: number | null | undefined, gameUrl: string): Verdict => {
    const at = now();
    if (pastNonce(turn.unsureAt, at)) return { do: "drop" };
    if (tower.test_until !== null) return tower.is_on && account !== null && at < tower.test_until ? { do: "send", content: testText(gameUrl), rank: RANK.chat } : { do: "drop" };
    if (!sends) return { do: "drop" };
    const decision = decide({
      now: at,
      alerts,
      kinds: tower.kinds,
      daily: tower.daily,
      quiet: quietOf(tower),
      tz: tower.tz,
      budget: budgetOf(tower),
      attackSentAt: tower.attack_sent_at,
      seenAt: lastSign(shared, tower),
      gameUrl,
    });
    if (decision.do !== "send") return decision;
    return { do: "send", content: decision.content, rank: decision.attack ? RANK.attack : RANK.other };
  };

  /**
   * Decides on all that waits for one player. When something is to be sent it
   * is written down first that a try begins, so a server that stops half way
   * never sends it again. Without a kept chat nothing is tried yet.
   */
  const prepare = async (turn: Turn, gameUrl: string): Promise<{ account: string; channel: string | null } | null> => {
    const shared = await sharedSeen([turn.userid]);
    if (shared === null) {
      await later(turn, PRESENCE_RETRY_SECONDS, false);
      return null;
    }
    return em().transactional(async (tx) => {
      // Of a message that may have arrived already, only its own alerts.
      const taken = await takeTower(tx, turn, { sent: turn.unsureAt !== null });
      // Switched off for everybody: the next round throws it away.
      if (!taken?.on) return null;
      const { tower, account } = taken;
      const verdict = judge(taken, turn, shared[0], gameUrl);
      if (verdict.do === "send") {
        const channel = tower.discord_id === account ? tower.channel_id : null;
        await beginTry(tx, turn, channel === null ? RANK.chat : verdict.rank, channel !== null, now());
        return { account: account!, channel };
      }
      if (verdict.do === "wait" && turn.unsureAt === null) await keepWaiting(tx, turn.userid, verdict.alerts, verdict.until);
      // One that may have arrived is not kept for later: it could come twice.
      else await endTry(tx, tower, turn.unsureAt, turn.unsureAt === null && tower.test_until === null);
      return null;
    });
  };

  /**
   * The one last gate, with the player's row locked until the request has
   * started: a disconnecting, a switch or a deletion is either before it, and
   * nothing is sent, or after it. So is the dashboard's switch, whose row is
   * held last and shared; saving it takes no other lock, so neither can wait
   * for the other in a circle. No start leaves the decision to the next turn.
   */
  const lastGate = async <T>(turn: Turn, account: string, channel: string | null, gameUrl: string, go: (what: T) => boolean, what: (content: string) => T): Promise<void> => {
    const shared = await sharedSeen([turn.userid]);
    if (shared === null || halted) return;
    await em().transactional(async (tx) => {
      await tx.execute(`SET LOCAL lock_timeout = '3s'`);
      // Only what was there when the try began, for that is what its end deletes.
      const taken = await takeTower(tx, turn, { sent: true, holdSwitch: true });
      if (!taken?.on || halted || taken.account !== account || (channel !== null && taken.tower.channel_id !== channel)) return;
      const verdict = judge(taken, turn, shared[0], gameUrl);
      if (verdict.do === "send") go(what(verdict.content));
    });
  };

  /** Asks again later what surely did not arrive this time (an earlier try may have), as long as the news is fresh. `tried`: Discord was really asked. */
  const later = async (turn: Turn, seconds: number | null, tried: boolean): Promise<void> => {
    const at = secondsOn(Math.max(seconds ?? RETRY_SECONDS[turn.tries] ?? RETRY_SECONDS.at(-1)!, calls.rest()));
    if (pastNonce(turn.unsureAt, at)) return end(turn, { how: "failed", unsureAt: turn.unsureAt }, "an earlier try may have arrived");
    await tryAgain(em(), turn, at, turn.tries + (tried ? 1 : 0), turn.unsureAt);
  };
  const end = async (turn: Turn, how: Parameters<typeof endTurn>[2], why: string): Promise<void> => {
    if (await endTurn(em(), turn, how, now())) logger.info(`Radio Tower: a message to user ${turn.userid} was dropped: ${why}`);
  };
  /** The last gate said no: what is true now is decided on at once. */
  const again = (turn: Turn): Promise<unknown> => tryAgain(em(), turn, now(), turn.tries, turn.unsureAt);

  /** 50007 or 50278: ask the server which it is. Anything unclear is our problem, never the player's. */
  const unreachable = async (turn: Turn, account: string): Promise<void> => {
    const member = await calls.member(account);
    const how = member.kind === "ok" ? "blocked" : member.kind === "refused" && (member.code === 10007 || member.code === 10013) ? "left" : null;
    return how ? end(turn, { how, unsureAt: turn.unsureAt }, how) : later(turn, 600, true);
  };

  /** Opens the account's chat and keeps it. True: go on. */
  const openChat = async (turn: Turn, account: string, gameUrl: string): Promise<boolean> => {
    const wait = calls.openIn();
    if (wait > 0) {
      await later(turn, wait, false);
      return false;
    }
    const opened = await calls.open((go) => lastGate(turn, account, null, gameUrl, go, () => ({ account })));
    if (opened.kind === "ok" && /^\d{1,21}$/.test(String(opened.data?.id))) {
      await keepChannel(em(), turn, account, String(opened.data.id));
      return true;
    }
    if (opened.kind === "stopped") await again(turn);
    else if (opened.kind === "refused" && UNREACHABLE.has(opened.code)) await unreachable(turn, account);
    // Opening twice gives the same chat, so an unclear answer is safe to repeat.
    else await later(turn, opened.kind === "later" ? opened.seconds : null, opened.kind !== "later" || opened.asked);
    return false;
  };

  const deliver = async (turn: Turn, gameUrl: string): Promise<void> => {
    let ready = await prepare(turn, gameUrl);
    if (ready && ready.channel === null) {
      if (!(await openChat(turn, ready.account, gameUrl))) return;
      ready = await prepare(turn, gameUrl);
    }
    if (!ready) return;
    const { account, channel } = ready;
    if (channel === null) return later(turn, null, true);

    const triedAt = now();
    const sent: Answer = await calls.send((go) => lastGate(turn, account, channel, gameUrl, go, (content) => ({ channel, content, nonce: `radio-${turn.tryId}` })));
    if (sent.kind === "stopped") return void (await again(turn));
    if (sent.kind === "ok") return void (await endTurn(em(), turn, { how: "arrived", account }, now()));
    if (sent.kind === "later") return later(turn, sent.seconds, sent.asked);
    if (sent.kind === "unsure") {
      const unsureAt = turn.unsureAt ?? triedAt;
      const at = secondsOn(Math.max(RETRY_SECONDS[0], calls.rest()));
      if (pastNonce(unsureAt, at)) return end(turn, { how: "failed", unsureAt }, "it may have arrived");
      return void (await tryAgain(em(), turn, at, turn.tries + 1, unsureAt));
    }
    if (UNREACHABLE.has(sent.code)) return unreachable(turn, account);
    // "Unknown Channel": the kept chat is gone; the next try opens it again.
    if (sent.code === 10003) {
      await keepChannel(em(), turn, account, null);
      return later(turn, turn.tries === 0 ? 1 : null, true);
    }
    logger.warn(`Radio Tower: Discord refused a message (${sent.status}, code ${sent.code || "none"})`);
    return end(turn, { how: "failed", unsureAt: turn.unsureAt }, "refused");
  };

  /** The players whose turn it is, a batch at a time. While Discord rests, news goes on joining. */
  const turns = async (gameUrl: string): Promise<number> => {
    if (calls.rest() > 0) return 0;
    // A test message usually opens a chat first, and those open one by one.
    const taken = await takeTurns(em(), now(), CLAIM_AT_ONCE, calls.openIn() > 0 ? 0 : 1);
    const queue = [...taken];
    const lane = async (): Promise<void> => {
      for (let turn = queue.shift(); turn && !halted; turn = queue.shift()) {
        try {
          await deliver(turn, gameUrl);
        } catch (error) {
          // Their turn comes again in a minute (`takeTurns`).
          logger.warn(`Radio Tower: the turn of user ${turn.userid} stopped: ${String(error)}`);
        }
      }
    };
    await Promise.all(Array.from({ length: SEND_AT_ONCE }, lane));
    return taken.length;
  };

  /** Off, and something is left to throw away. */
  let toClear = true;

  /** Everything due now, until {@link halt}. Returns the milliseconds to sleep. */
  const pass = async (): Promise<number> => {
    const current = setup();
    for (let busy = true; busy && !halted; ) {
      const on = await readRadioOn(em(), current);
      setRadioOn(on);
      if (!on || !current) {
        forgetSignals();
        catchUp = catchUpJobs = null;
        since = null;
        if (toClear) toClear = await clearNews(em(), now(), EXPIRED_AT_ONCE);
        return LONGEST_SLEEP_MS;
      }
      toClear = true;
      since ??= await onSince(em(), now());
      await storeLastSeen();
      const read = await news();
      const old = await dropExpired(em(), now(), EXPIRED_AT_ONCE);
      const [looked, sent]: number[] = await Promise.all([looks(), old >= EXPIRED_AT_ONCE ? 0 : turns(current.gameUrl)]);
      busy = read + looked + sent > 0 || old >= EXPIRED_AT_ONCE;
    }
    const next = await nextDue(em());
    const wait = next === null ? LONGEST_SLEEP_MS : next * 1000 - nowMs();
    const longest = signalsWaiting() > 0 ? NOTICE_SLEEP_MS : LONGEST_SLEEP_MS;
    return Math.min(longest, Math.max(SHORTEST_SLEEP_MS, wait, Math.min(LONGEST_SLEEP_MS, calls.rest() * 1000)));
  };

  const halt = (): void => void (halted = true);

  return { pass, news, storeLastSeen, halt, calls, now };
};
/** "Cannot send messages to this user", and the same "due to having no mutual guilds". */
const UNREACHABLE: ReadonlySet<number> = new Set([50007, 50278]);

export interface RunningRadio {
  /** At once when the server stops: begins nothing new, and stores the last signs without waiting for Discord. */
  readonly stop: () => Promise<void>;
  /** Once the last requests have ended, before the database closes: stores the signs they brought, then waits for calls still open. */
  readonly close: () => Promise<void>;
}

/** Starts it. */
export const startRadio = (deps: RadioDeps): RunningRadio => {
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
      .pass()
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
  const store = () => radio.storeLastSeen(true).catch((error) => logger.warn(`Radio Tower: ${String(error)}`));
  const stop = (): Promise<void> => {
    stopped = true;
    radio.halt();
    setRadioHooks(null);
    if (timer) clearTimeout(timer);
    return store();
  };
  return {
    stop,
    close: async () => {
      await stop();
      await running;
    },
  };
};

const setup = (deps: RadioDeps): RadioSetup | null => (deps.setup ?? radioSetup)();
