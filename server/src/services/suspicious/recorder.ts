import { createHmac } from "node:crypto";

import {
  EvenRunTracker,
  deviceKind,
  hourBit,
  isScriptAgent,
  longerRun,
  networkOf,
  requestKind,
  shortPath,
  type EvenRun,
} from "./detectors.js";

/**
 * The Suspicious play tab's counters (sus-tab, owner 1 Dec 2026): what the
 * game server notes about each request, real action and sign-in, summed in
 * this process's memory and added to the database every
 * {@link FLUSH_INTERVAL_MS} (`playStore.ts`), never written per request.
 *
 * Postgres rather than Redis: Redis is capped at 160 MB with volatile-lru,
 * so counters with a life there would be pushed out first under pressure,
 * together with the presence and bot-check keys the game needs. A day row
 * here adds and ORs, so two servers sharing a database stay right.
 *
 * - Signed-in requests: per account and UTC day, requests, the script
 *   test's work calls and housekeeping polls, requests from a non-browser
 *   agent, server time, and the hours with a request.
 * - Real actions: per account and day, how many and in which hours, and the
 *   longest even-timing run ({@link EvenRunTracker}).
 * - Sign-ins: per account, network and device per day, how many and when
 *   (seconds into the day). Networks and devices are keyed hashes that
 *   change every UTC day ({@link PlayHasher}); no address or agent is kept.
 * - Signed-out requests: per client (network + agent hash) for the whole day
 *   in memory, written only once a client passes {@link SIGNED_OUT_FLOOR}
 *   requests (a looping tab), at most {@link SIGNED_OUT_MAX_CLIENTS} clients
 *   (a sender picks its own address and agent, so the map is capped), plus one
 *   `(all)` row with the day's totals.
 */

/** How often the sums go to the database. */
export const FLUSH_INTERVAL_MS = 60_000;
/** A signed-out client is written once it has this many requests in the day. */
export const SIGNED_OUT_FLOOR = 500;
/** Signed-out clients counted in memory per day; past this, new ones go only into the totals. */
export const SIGNED_OUT_MAX_CLIENTS = 100_000;
/** The paths kept per signed-out client to name the one it sends most. */
const PATHS_PER_CLIENT = 4;
/** Sign-in times kept per account, network and device per day. */
export const LOGIN_SECS_KEPT = 50;
/** The signed-out totals' client name. */
export const ALL_CLIENTS = "(all)";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** The UTC day of a time, `YYYY-MM-DD`. */
export const dayOf = (atMs: number): string => new Date(atMs).toISOString().slice(0, 10);
const hourOf = (atMs: number): number => Math.floor((atMs % DAY_MS) / HOUR_MS);
const secondOfDay = (atMs: number): number => Math.floor((atMs % DAY_MS) / 1000);

/**
 * Keyed hashes of networks and devices: HMAC-SHA256 under a key made from the
 * server's secret and the UTC day, cut to 12 hex. The same network gives the
 * same hash all day, a different one the next day, and nobody without the
 * secret can test an address against it.
 */
export class PlayHasher {
  private day = "";
  private key = Buffer.alloc(0);
  private readonly cache = new Map<string, string>();

  constructor(private readonly secret: string) {}

  hash(day: string, kind: "n" | "d", value: string): string {
    if (day !== this.day) {
      this.day = day;
      this.key = createHmac("sha256", this.secret).update(`suspicious-play:${day}`).digest();
      this.cache.clear();
    }
    const cacheKey = `${kind}|${value}`;
    let out = this.cache.get(cacheKey);
    if (out === undefined) {
      if (this.cache.size > 200_000) this.cache.clear();
      out = createHmac("sha256", this.key).update(cacheKey).digest("hex").slice(0, 12);
      this.cache.set(cacheKey, out);
    }
    return out;
  }
}

/** One account's sums since the last flush. */
export interface AccountSums {
  day: string;
  userid: number;
  requests: number;
  actions: number;
  work: number;
  housekeeping: number;
  scripted: number;
  busyMs: number;
  reqHours: number;
  actHours: number;
  evenRuns: number;
  evenBest: EvenRun | null;
}

/** One account's sign-ins on one network and device since the last flush. */
export interface LinkSums {
  day: string;
  userid: number;
  net: string;
  dev: string;
  device: string;
  logins: number;
  loginSecs: number[];
}

/** One signed-out client's day so far, and what of it is already written. */
interface ClientDay {
  net: string;
  device: string;
  requests: number;
  unauth: number;
  hours: number;
  /** This hour's count, for the busiest hour. */
  hourAt: number;
  hourCount: number;
  peakHour: number;
  paths: Map<string, number>;
  writtenRequests: number;
  writtenUnauth: number;
}

/** A signed-out client's rows to add: the part not yet written. */
export interface SignedOutSums {
  day: string;
  client: string;
  net: string;
  device: string;
  requests: number;
  unauth: number;
  hours: number;
  peakHour: number;
  topPath: string;
}

/** What one flush hands the store. */
export interface FlushBatch {
  accounts: AccountSums[];
  links: LinkSums[];
  signedOut: SignedOutSums[];
}

/** Where the sums go (`playStore.ts` writes them to the database). */
export interface PlaySink {
  write(batch: FlushBatch): Promise<void>;
}

/** What a request handler tells the recorder. */
export interface RequestNote {
  readonly userid: number | null;
  readonly ip: string | undefined;
  readonly ua: string | undefined;
  readonly path: string;
  readonly status: number;
  readonly ms: number;
  readonly atMs: number;
}

export class PlayRecorder {
  private accounts = new Map<string, AccountSums>();
  private links = new Map<string, LinkSums>();
  private clientsDay = "";
  private clients = new Map<string, ClientDay>();
  private allSignedOut: ClientDay = PlayRecorder.emptyClient("-", "-");
  /** The day before's unwritten signed-out counts, kept from the day change to the next flush. */
  private carry: SignedOutSums[] = [];
  private readonly even = new EvenRunTracker();
  private readonly hasher: PlayHasher;

  constructor(secret: string) {
    this.hasher = new PlayHasher(secret);
  }

  private static emptyClient(net: string, device: string): ClientDay {
    return {
      net,
      device,
      requests: 0,
      unauth: 0,
      hours: 0,
      hourAt: -1,
      hourCount: 0,
      peakHour: 0,
      paths: new Map(),
      writtenRequests: 0,
      writtenUnauth: 0,
    };
  }

  private account(userid: number, atMs: number): AccountSums {
    const day = dayOf(atMs);
    const key = `${day}|${userid}`;
    let sums = this.accounts.get(key);
    if (!sums) {
      sums = {
        day,
        userid,
        requests: 0,
        actions: 0,
        work: 0,
        housekeeping: 0,
        scripted: 0,
        busyMs: 0,
        reqHours: 0,
        actHours: 0,
        evenRuns: 0,
        evenBest: null,
      };
      this.accounts.set(key, sums);
    }
    return sums;
  }

  /** One answered request, signed in or not. */
  request(note: RequestNote): void {
    if (note.userid !== null) {
      const sums = this.account(note.userid, note.atMs);
      sums.requests++;
      sums.busyMs += Math.max(0, Math.round(note.ms));
      sums.reqHours |= hourBit(hourOf(note.atMs));
      const kind = requestKind(note.path);
      if (kind === "work") sums.work++;
      else if (kind === "housekeeping") sums.housekeeping++;
      if (isScriptAgent(note.ua)) sums.scripted++;
      return;
    }
    this.signedOut(note);
  }

  private signedOut(note: RequestNote): void {
    const day = dayOf(note.atMs);
    if (day !== this.clientsDay) {
      if (this.clientsDay !== "") this.carry.push(...this.signedOutDeltas());
      this.clientsDay = day;
      this.clients.clear();
      this.allSignedOut = PlayRecorder.emptyClient("-", "-");
    }
    const unauth = note.status === 401;
    PlayRecorder.count(this.allSignedOut, note.atMs, unauth, null);
    const net = this.hasher.hash(day, "n", networkOf(note.ip));
    const client = this.hasher.hash(day, "d", `${net}|${note.ua ?? ""}`);
    let entry = this.clients.get(client);
    if (!entry) {
      if (this.clients.size >= SIGNED_OUT_MAX_CLIENTS) return;
      entry = PlayRecorder.emptyClient(net, deviceKind(note.ua));
      this.clients.set(client, entry);
    }
    PlayRecorder.count(entry, note.atMs, unauth, shortPath(note.path));
  }

  private static count(entry: ClientDay, atMs: number, unauth: boolean, path: string | null): void {
    entry.requests++;
    if (unauth) entry.unauth++;
    const hour = hourOf(atMs);
    entry.hours |= hourBit(hour);
    const hourAt = Math.floor(atMs / HOUR_MS);
    if (entry.hourAt !== hourAt) [entry.hourAt, entry.hourCount] = [hourAt, 0];
    entry.hourCount++;
    if (entry.hourCount > entry.peakHour) entry.peakHour = entry.hourCount;
    if (path !== null) {
      const seen = entry.paths.get(path);
      if (seen !== undefined) entry.paths.set(path, seen + 1);
      else if (entry.paths.size < PATHS_PER_CLIENT) entry.paths.set(path, 1);
    }
  }

  /** One real game action (`realActions.ts`), for the action hours and the even-timing check. */
  action(userid: number, route: string, atMs: number): void {
    const sums = this.account(userid, atMs);
    sums.actions++;
    sums.actHours |= hourBit(hourOf(atMs));
    const seen = this.even.observe(userid, atMs, route);
    if (seen) {
      if (seen.started) sums.evenRuns++;
      sums.evenBest = longerRun(sums.evenBest, seen.run);
    }
  }

  /** One sign-in (`login.ts`), password or saved token. */
  login(userid: number, ip: string | undefined, ua: string | undefined, atMs: number): void {
    const day = dayOf(atMs);
    const net = this.hasher.hash(day, "n", networkOf(ip));
    const dev = this.hasher.hash(day, "d", `${net}|${ua ?? ""}`);
    const key = `${day}|${userid}|${net}|${dev}`;
    let sums = this.links.get(key);
    if (!sums) {
      sums = { day, userid, net, dev, device: deviceKind(ua), logins: 0, loginSecs: [] };
      this.links.set(key, sums);
    }
    sums.logins++;
    sums.loginSecs.push(secondOfDay(atMs));
    if (sums.loginSecs.length > LOGIN_SECS_KEPT) sums.loginSecs.shift();
  }

  /** The signed-out counts not yet written: the totals, and each client past the floor. */
  private signedOutDeltas(): SignedOutSums[] {
    const out: SignedOutSums[] = [];
    const delta = (client: string, entry: ClientDay): void => {
      const requests = entry.requests - entry.writtenRequests;
      const unauth = entry.unauth - entry.writtenUnauth;
      if (requests <= 0 && unauth <= 0) return;
      let topPath = "";
      let top = 0;
      for (const [path, n] of entry.paths) if (n > top) [topPath, top] = [path, n];
      out.push({
        day: this.clientsDay,
        client,
        net: entry.net,
        device: entry.device,
        requests,
        unauth,
        hours: entry.hours,
        peakHour: entry.peakHour,
        topPath,
      });
      entry.writtenRequests = entry.requests;
      entry.writtenUnauth = entry.unauth;
    };
    if (this.clientsDay === "") return out;
    delta(ALL_CLIENTS, this.allSignedOut);
    for (const [client, entry] of this.clients) if (entry.requests >= SIGNED_OUT_FLOOR) delta(client, entry);
    return out;
  }

  /** Takes everything not yet written, leaving the day's signed-out counts in memory. */
  take(): FlushBatch {
    const accounts = [...this.accounts.values()];
    const links = [...this.links.values()];
    this.accounts = new Map();
    this.links = new Map();
    const signedOut = [...this.carry, ...this.signedOutDeltas()];
    this.carry = [];
    return { accounts, links, signedOut };
  }

  /** Writes what {@link take} gives to `sink`; on a failure the sums are lost (a minute of counts), never retried twice. */
  async flush(sink: PlaySink): Promise<FlushBatch> {
    const batch = this.take();
    if (batch.accounts.length || batch.links.length || batch.signedOut.length) await sink.write(batch);
    return batch;
  }

  /** Forgets even-timing state of accounts idle for six hours. */
  sweep(nowMs: number): void {
    this.even.sweep(nowMs - 6 * HOUR_MS);
  }

  /** Counts in memory, for the scale numbers and tests. */
  get sizes(): { accounts: number; links: number; clients: number; evenTracked: number } {
    return { accounts: this.accounts.size, links: this.links.size, clients: this.clients.size, evenTracked: this.even.size };
  }
}

// ---- The process's recorder -----------------------------------------------------

let recorder: PlayRecorder | null = null;

/** Installs (or, with null, removes) the process's recorder; `server.ts` installs one at start-up. */
export const setPlayRecorder = (next: PlayRecorder | null): void => {
  recorder = next;
};

export const playRecorder = (): PlayRecorder | null => recorder;

/** Notes a sign-in; does nothing without a recorder (tests, scripts) and never throws. */
export const notePlayLogin = (userid: number, ip: string | undefined, ua: string | undefined, atMs = Date.now()): void => {
  try {
    recorder?.login(userid, ip, ua, atMs);
  } catch {
    // A lost sign-in mark only weakens one day's shared-network check.
  }
};
