/**
 * The Suspicious play tab's checks (sus-tab, owner 1 Dec 2026), as pure
 * functions over the day's counters, so each has known-answer tests
 * (`detectors.test.ts`). `scan.ts` reads the tables and calls these.
 *
 * The thresholds follow the hand-run scan they replace
 * (`archive/bot-scan/scripts/README.md`, 29 Nov - 1 Dec 2026): the even-timing
 * run, the no-housekeeping script test, the 22-hour day, a shared key, login
 * lockstep and help-feeding. Every flag says why in numbers; nothing here
 * acts on a player.
 */

// ---- Thresholds ---------------------------------------------------------

/** An even-timing run: this many gaps in a row ... */
export const EVEN_RUN_GAPS = 20;
/** ... each at least this long (a hand tapping a row of buildings is faster) ... */
export const EVEN_MIN_GAP_MS = 2_000;
/** ... and each within this share of the run's mean gap. */
export const EVEN_TOLERANCE = 0.1;

/** The script test: more work calls than this ... */
export const NO_HOUSEKEEPING_WORK = 2_000;
/** ... with the browser's housekeeping polls under this share of all requests. */
export const NO_HOUSEKEEPING_SHARE = 0.01;
/** Requests from a non-browser agent (script, headless, none) on a signed-in account. */
export const SCRIPTED_MIN_REQUESTS = 20;

/** Long play: real actions in at least this many hours of a full day ... */
export const LONG_ACTION_HOURS = 18;
/** ... "no break" when the longest hour-run without an action is this short. */
export const NO_BREAK_MAX_SILENCE_HOURS = 3;
/** A tab left open: requests in at least this many hours of a full day ... */
export const TAB_OPEN_REQUEST_HOURS = 20;
/** ... and at least this many of them with no real action. */
export const TAB_OPEN_IDLE_HOURS = 6;
/** A part day (Scan now) is judged on the same shares of the hours so far, once this many have passed. */
export const PART_DAY_MIN_HOURS = 6;

/** A network shown once this many accounts signed in on it in the day. */
export const SHARED_NETWORK_ACCOUNTS = 3;
/** A device (network + browser) shown once this many accounts signed in on it. */
export const SHARED_DEVICE_ACCOUNTS = 2;
/** Two sign-ins this close count as "together". */
export const LOCKSTEP_SECONDS = 30;
/** A pair shown once this many of their sign-ins were together. */
export const LOCKSTEP_MIN_TOGETHER = 3;
/** The most accounts compared pair by pair on one network (a shared mobile address can hold hundreds). */
export const LOCKSTEP_MAX_GROUP = 25;

/** Help-feeding: a helper's link to one yard counts when it is at least this many helps ... */
export const HELP_EDGE_MIN = 2;
/** ... and at least this share of everything that helper gave. */
export const HELP_EDGE_SHARE = 0.25;
/** A group shown at this many accounts ... */
export const HELP_GROUP_MIN_SIZE = 3;
/** ... giving at least this many helps ... */
export const HELP_GROUP_MIN_HELPS = 10;
/** ... with at least this share of them to each other ... */
export const HELP_GROUP_INSIDE_SHARE = 0.7;
/** ... and at most this many accounts: a bigger cluster is friends of friends chained together, not one feeder. */
export const HELP_GROUP_MAX_SIZE = 15;
/** An account made this recently is "new". */
export const NEW_ACCOUNT_DAYS = 14;

/** Empire: this many biggest gains are listed, per day and per week. */
export const EMPIRE_TOP_GAINS = 10;
/** A climb: up at least this many places ... */
export const CLIMB_MIN_PLACES = 20;
/** ... into this top. */
export const CLIMB_INTO_TOP = 50;
/** New accounts listed when they are in this top. */
export const NEW_IN_TOP = 100;

/** A signed-out client is a looping tab at this many requests in a day ... */
export const LOOP_REQUESTS = 5_000;
/** ... or a 401 storm at this many refused (401) requests ... */
export const STORM_UNAUTH = 1_000;
/** ... or this many requests in one hour. */
export const STORM_PEAK_HOUR = 300;
/** The heaviest signed-in accounts listed. */
export const HEAVY_TOP = 10;
/** A signed-in account flagged at this many requests in a day (half the account rate cap's day budget). */
export const HEAVY_FLAG_REQUESTS = 40_000;

// ---- Hours --------------------------------------------------------------

export const HOURS_IN_DAY = 24;

/** The bit for UTC hour `hour` (0-23) in a 24-bit hours mask. */
export const hourBit = (hour: number): number => 1 << hour;

/** How many hours a mask has, among the first `upTo`. */
export const hoursIn = (mask: number, upTo: number = HOURS_IN_DAY): number => {
  let n = 0;
  for (let hour = 0; hour < upTo; hour++) if (mask & hourBit(hour)) n++;
  return n;
};

/** The longest run of hours without a bit, among the first `upTo` (a day's covered hours). */
export const longestGapHours = (mask: number, upTo: number = HOURS_IN_DAY): number => {
  let best = 0;
  let run = 0;
  for (let hour = 0; hour < upTo; hour++) {
    if (mask & hourBit(hour)) run = 0;
    else best = Math.max(best, ++run);
  }
  return best;
};

/** The hours a mask holds as "00-05, 07, 09-23" (UTC). */
export const hourRanges = (mask: number, upTo: number = HOURS_IN_DAY): string => {
  const parts: string[] = [];
  let start = -1;
  const pad = (hour: number) => String(hour).padStart(2, "0");
  for (let hour = 0; hour <= upTo; hour++) {
    const on = hour < upTo && (mask & hourBit(hour)) !== 0;
    if (on && start < 0) start = hour;
    if (!on && start >= 0) {
      parts.push(start === hour - 1 ? pad(start) : `${pad(start)}-${pad(hour - 1)}`);
      start = -1;
    }
  }
  return parts.join(", ");
};

// ---- Agents and devices ------------------------------------------------

export type DeviceKind = "phone" | "tablet" | "pc" | "script" | "other";

/** A user agent that is not a browser: none, a headless browser, or a script's HTTP library. */
export const isScriptAgent = (ua: string | undefined): boolean => {
  const u = ua ?? "";
  if (u === "" || u === "none") return true;
  if (u.includes("HeadlessChrome")) return true;
  const lower = u.toLowerCase();
  return (
    lower.startsWith("node") ||
    lower.includes("undici") ||
    lower.includes("axios") ||
    lower.includes("python") ||
    lower.includes("curl") ||
    lower.includes("go-http") ||
    lower.includes("okhttp") ||
    lower.includes("wget") ||
    lower.includes("bot")
  );
};

/** What kind of device an agent says it is, for the short labels ("Device D2 · phone"). */
export const deviceKind = (ua: string | undefined): DeviceKind => {
  const u = ua ?? "";
  if (isScriptAgent(u)) return "script";
  if (u.includes("iPhone") || (u.includes("Android") && u.includes("Mobile"))) return "phone";
  if (u.includes("iPad") || u.includes("Android")) return "tablet";
  if (u.includes("Windows") || u.includes("Macintosh") || u.includes("Mac OS") || u.includes("CrOS") || u.includes("Linux")) {
    return "pc";
  }
  return "other";
};

/** A device kind in the tab's words. */
export const deviceWord = (kind: string): string =>
  kind === "pc" ? "PC" : kind === "script" ? "script client" : kind === "other" ? "other client" : kind;

/**
 * The part of an address that names a network: an IPv4 address whole (also
 * written `::ffff:1.2.3.4`), an IPv6 address by its first four groups (the
 * /64 a home connection gets).
 */
export const networkOf = (ip: string | undefined): string => {
  const raw = (ip ?? "").trim();
  if (raw === "") return "-";
  const v4 = raw.startsWith("::ffff:") ? raw.slice(7) : raw;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v4)) return v4;
  if (!raw.includes(":")) return raw;
  const [head, tail = ""] = raw.toLowerCase().split("::");
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const groups = raw.includes("::") ? [...front, ...Array(Math.max(0, 8 - front.length - back.length)).fill("0"), ...back] : front;
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
};

/** Which work a request is, for the script test (`archive/bot-scan/scripts/common.py`, WORK and HK). */
export type RequestKind = "work" | "housekeeping" | "other";

const WORK_PATHS = ["/bm/yard/state", "/hatchery/add", "/transferassets"];
const HOUSEKEEPING_PATHS = [
  "/player/mailstatus",
  "/maintenance",
  "/mod/status",
  "/bm/announcements",
  "/player/look",
  "/moderation/notice",
];

export const requestKind = (path: string): RequestKind => {
  if (WORK_PATHS.some((p) => path.includes(p))) return "work";
  if (HOUSEKEEPING_PATHS.some((p) => path.includes(p))) return "housekeeping";
  return "other";
};

/** A path without the API prefix and version, and without numbers: `/api/v1.0.0/bm/yard/state` -> `/bm/yard/state`. */
export const shortPath = (path: string): string => {
  const trimmed = path.startsWith("/api/") ? `/${path.split("/").slice(3).join("/")}` : path;
  return trimmed.replace(/\/\d+(?=\/|$)/g, "/:n").slice(0, 80);
};

/** Common paths in the tab's words; the rest as their words (`/bm/yard/build` -> "yard build"). */
const PATH_WORDS: readonly (readonly [string, string])[] = [
  ["/bm/yard/bank", "banking"],
  ["/hatchery/add", "hatching"],
  ["/bm/yard/quests/state", "quest checks"],
  ["/bm/yard/state", "yard refreshes"],
  ["/base/save", "saving the yard"],
  ["/base/load", "loading yards"],
  ["/transferassets", "moving monsters"],
  ["/bm/friends/help", "helping friends"],
  ["/bm/presence/stay", "Stay protected"],
  ["/player/mailstatus", "mail checks"],
];

/** A path in plain words for the tab: "banking", "quest checks", "yard build". */
export const pathWords = (path: string): string => {
  const short = shortPath(path.replace(/^\w+ /, ""));
  const known = PATH_WORDS.find(([p]) => short.includes(p));
  if (known) return known[1];
  return short.split("/").filter((part) => part && part !== "bm" && !part.startsWith(":")).join(" ") || short;
};

// ---- Even timing ----------------------------------------------------------

/** An even-timing run, as stored on the day's row (`play_day.even_best`). */
export interface EvenRun {
  /** Gaps in the run (actions - 1). */
  readonly gaps: number;
  readonly meanMs: number;
  /** The widest gap's distance from the mean, as a share of it (0.047 = 4.7%). */
  readonly spread: number;
  /** Unix ms of the run's first and last action. */
  readonly startAt: number;
  readonly endAt: number;
  /** The route of the run's last action. */
  readonly route: string;
}

/** Whether every gap is at least the floor and within the tolerance of their mean. */
export const isEven = (gaps: readonly number[]): boolean => {
  if (gaps.length === 0 || gaps.some((gap) => gap < EVEN_MIN_GAP_MS)) return false;
  const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  return gaps.every((gap) => Math.abs(gap - mean) <= EVEN_TOLERANCE * mean);
};

interface RunState {
  last: number;
  /** The newest gaps, at most {@link EVEN_RUN_GAPS}. */
  window: number[];
  /** The run under way, as running sums (never every gap: a steady script's run can last all day), or null. */
  run: { startAt: number; gaps: number; sum: number; min: number; max: number } | null;
}

/**
 * Finds even-timing runs as actions come in, one account at a time, in this
 * server's memory: a run starts when the newest {@link EVEN_RUN_GAPS} gaps
 * are even ({@link isEven}) and grows while each new window still is. The
 * caller gets the run each time it starts or grows, and keeps the longest.
 * A restart forgets runs under way; {@link sweep} drops accounts idle for a
 * while. Separate from the in-game check's `regular` rule (`botPatterns.ts`),
 * which stops counting while a check waits and starts over when one is solved.
 */
export class EvenRunTracker {
  private readonly states = new Map<number, RunState>();

  /**
   * Notes one real action at `atMs`.
   * @returns The run and whether it just started, or null when the action is in none.
   */
  observe(userid: number, atMs: number, route: string): { run: EvenRun; started: boolean } | null {
    const state = this.states.get(userid);
    if (!state) {
      this.states.set(userid, { last: atMs, window: [], run: null });
      return null;
    }
    const gap = atMs - state.last;
    state.last = atMs;
    state.window.push(gap);
    if (state.window.length > EVEN_RUN_GAPS) state.window.shift();
    if (state.window.length < EVEN_RUN_GAPS || !isEven(state.window)) {
      state.run = null;
      return null;
    }
    let started = false;
    if (state.run === null) {
      started = true;
      const sum = state.window.reduce((total, g) => total + g, 0);
      state.run = { startAt: atMs - sum, gaps: state.window.length, sum, min: Math.min(...state.window), max: Math.max(...state.window) };
    } else {
      const run = state.run;
      run.gaps++;
      run.sum += gap;
      run.min = Math.min(run.min, gap);
      run.max = Math.max(run.max, gap);
    }
    const { gaps, sum, min, max, startAt } = state.run;
    const meanMs = sum / gaps;
    const spread = Math.max(max - meanMs, meanMs - min) / meanMs;
    return { run: { gaps, meanMs: Math.round(meanMs), spread, startAt, endAt: atMs, route }, started };
  }

  /** Forgets accounts with no action since `beforeMs`. */
  sweep(beforeMs: number): void {
    for (const [userid, state] of this.states) if (state.last < beforeMs) this.states.delete(userid);
  }

  get size(): number {
    return this.states.size;
  }
}

/** The longer of two runs (more gaps; the newer on a tie). */
export const longerRun = (a: EvenRun | null | undefined, b: EvenRun | null | undefined): EvenRun | null => {
  if (!a) return b ?? null;
  if (!b) return a;
  return b.gaps >= a.gaps ? b : a;
};

// ---- Per-account day checks -----------------------------------------------

/** One account's day, as `play_day` holds it. */
export interface PlayDay {
  readonly userid: number;
  readonly requests: number;
  readonly actions: number;
  readonly work: number;
  readonly housekeeping: number;
  readonly scripted: number;
  readonly busyMs: number;
  readonly reqHours: number;
  readonly actHours: number;
  readonly evenRuns: number;
  readonly evenBest: EvenRun | null;
}

/** A flag on one account: which check, and why in words with the numbers. */
export interface AccountFlag {
  readonly userid: number;
  readonly check: string;
  readonly why: string;
  /** Sorts the list, highest first. */
  readonly score: number;
}

const fmt = (n: number): string => Math.round(n).toLocaleString("en-US");
const pct = (share: number, digits = 1): string => `${(share * 100).toFixed(digits)}%`;
const clock = (ms: number): string => new Date(ms).toISOString().slice(11, 16);

/** Section 1: even-timing runs. */
export const evenTimingFlags = (days: readonly PlayDay[]): AccountFlag[] =>
  days
    .filter((day) => day.evenBest !== null && day.evenBest.gaps >= EVEN_RUN_GAPS)
    .map((day) => {
      const run = day.evenBest!;
      const runs = day.evenRuns > 1 ? ` (${day.evenRuns} runs; the longest)` : "";
      return {
        userid: day.userid,
        check: "even",
        why:
          `${run.gaps + 1} actions in a row ${(run.meanMs / 1000).toFixed(1)} s apart (widest gap ` +
          `${pct(run.spread)} off the average), ${clock(run.startAt)}-${clock(run.endAt)} UTC, last: ${pathWords(run.route)}${runs}`,
        score: run.gaps * 10 + day.evenRuns,
      };
    })
    .sort((a, b) => b.score - a.score);

/** Section 1: many work calls and almost none of the browser's housekeeping polls. */
export const noHousekeepingFlags = (days: readonly PlayDay[]): AccountFlag[] =>
  days
    .filter((day) => day.work > NO_HOUSEKEEPING_WORK && day.housekeeping < NO_HOUSEKEEPING_SHARE * day.requests)
    .map((day) => ({
      userid: day.userid,
      check: "nohk",
      why:
        `${fmt(day.work)} yard, hatch and transfer calls but only ${fmt(day.housekeeping)} background checks (mail, news) ` +
        `(${pct(day.requests ? day.housekeeping / day.requests : 0, 2)} of ${fmt(day.requests)} requests; a game tab sends 1%+)`,
      score: day.work,
    }))
    .sort((a, b) => b.score - a.score);

/** Section 1: a signed-in account sending from a non-browser agent. */
export const scriptedAgentFlags = (days: readonly PlayDay[]): AccountFlag[] =>
  days
    .filter((day) => day.scripted >= SCRIPTED_MIN_REQUESTS)
    .map((day) => ({
      userid: day.userid,
      check: "agent",
      why: `${fmt(day.scripted)} of ${fmt(day.requests)} requests from a script or tool, not a browser`,
      score: day.scripted,
    }))
    .sort((a, b) => b.score - a.score);

/** How a long-hours threshold reads on a day with `covered` hours (24 for a full day). */
const scaledHours = (fullDay: number, covered: number): number =>
  covered >= HOURS_IN_DAY ? fullDay : Math.ceil((fullDay / HOURS_IN_DAY) * covered);

/**
 * Section 2: long play, and tabs left open, on a day of `covered` hours
 * (24, or the hours so far for Scan now). A part day shorter than
 * {@link PART_DAY_MIN_HOURS} flags nothing.
 */
export const longHoursFlags = (
  days: readonly PlayDay[],
  covered: number = HOURS_IN_DAY,
): { long: AccountFlag[]; tabOpen: AccountFlag[] } => {
  if (covered < PART_DAY_MIN_HOURS) return { long: [], tabOpen: [] };
  const of = covered >= HOURS_IN_DAY ? "" : ` of ${covered} so far`;
  const long: AccountFlag[] = [];
  const tabOpen: AccountFlag[] = [];
  for (const day of days) {
    const actHours = hoursIn(day.actHours, covered);
    const reqHours = hoursIn(day.reqHours, covered);
    const silence = longestGapHours(day.actHours, covered);
    if (actHours >= scaledHours(LONG_ACTION_HOURS, covered)) {
      const noBreak = silence <= NO_BREAK_MAX_SILENCE_HOURS;
      long.push({
        userid: day.userid,
        check: noBreak ? "nobreak" : "long",
        why:
          `real actions in ${actHours} hours${of}; longest break ${silence} h${noBreak ? " (no sleep-sized break)" : ""}; ` +
          `${fmt(day.actions)} actions, ${fmt(day.requests)} requests; action hours ${hourRanges(day.actHours, covered)} UTC`,
        score: actHours * 100 + (noBreak ? 50 : 0) - silence,
      });
    } else if (
      reqHours >= scaledHours(TAB_OPEN_REQUEST_HOURS, covered) &&
      reqHours - actHours >= scaledHours(TAB_OPEN_IDLE_HOURS, covered)
    ) {
      tabOpen.push({
        userid: day.userid,
        check: "tab",
        why: `the game was open in ${reqHours} hours${of} but played in only ${actHours}; longest break in actions ${silence} h`,
        score: reqHours * 100 - actHours,
      });
    }
  }
  return { long: long.sort((a, b) => b.score - a.score), tabOpen: tabOpen.sort((a, b) => b.score - a.score) };
};

/** Section 5: the heaviest signed-in accounts, flagged past {@link HEAVY_FLAG_REQUESTS}. */
export const heaviestAccounts = (
  days: readonly PlayDay[],
  allRequests: number,
): (AccountFlag & { flagged: boolean })[] =>
  [...days]
    .sort((a, b) => b.requests - a.requests || b.busyMs - a.busyMs)
    .slice(0, HEAVY_TOP)
    .map((day) => ({
      userid: day.userid,
      check: "heavy",
      why:
        `${fmt(day.requests)} requests (${pct(allRequests ? day.requests / allRequests : 0)} of the day's), ` +
        `${(day.busyMs / 60_000).toFixed(1)} min of server time, in ${hoursIn(day.reqHours)} hours`,
      score: day.requests,
      flagged: day.requests >= HEAVY_FLAG_REQUESTS,
    }));

// ---- Shared networks and devices ------------------------------------------

/** One account's sign-ins on one network and device in the day (`play_link`). */
export interface LinkRow {
  readonly userid: number;
  readonly net: string;
  readonly dev: string;
  readonly device: string;
  readonly logins: number;
  /** Seconds into the day, oldest first. */
  readonly loginSecs: readonly number[];
}

/** Accounts sharing a network or device. Labels are given by the scan, never the hashes. */
export interface SharedGroup {
  readonly kind: "network" | "device";
  /** The hash, for the scan only; `scan.ts` swaps it for a label before storing. */
  readonly key: string;
  readonly device: string | null;
  readonly userids: number[];
  readonly logins: number;
}

/**
 * Section 3: devices with {@link SHARED_DEVICE_ACCOUNTS}+ accounts and
 * networks with {@link SHARED_NETWORK_ACCOUNTS}+ accounts, biggest first. A
 * network whose accounts are exactly one device's is left out (the device
 * says it already).
 */
export const sharedGroups = (links: readonly LinkRow[]): SharedGroup[] => {
  const byDev = new Map<string, { device: string; users: Set<number>; logins: number }>();
  const byNet = new Map<string, { users: Set<number>; logins: number }>();
  for (const link of links) {
    const dev = byDev.get(link.dev) ?? { device: link.device, users: new Set<number>(), logins: 0 };
    dev.users.add(link.userid);
    dev.logins += link.logins;
    byDev.set(link.dev, dev);
    const net = byNet.get(link.net) ?? { users: new Set<number>(), logins: 0 };
    net.users.add(link.userid);
    net.logins += link.logins;
    byNet.set(link.net, net);
  }
  const sorted = (users: Set<number>) => [...users].sort((a, b) => a - b);
  const devices: SharedGroup[] = [...byDev]
    .filter(([, dev]) => dev.users.size >= SHARED_DEVICE_ACCOUNTS)
    .map(([key, dev]) => ({ kind: "device" as const, key, device: dev.device, userids: sorted(dev.users), logins: dev.logins }));
  const deviceSets = new Set(devices.map((group) => group.userids.join(",")));
  const networks: SharedGroup[] = [...byNet]
    .filter(([, net]) => net.users.size >= SHARED_NETWORK_ACCOUNTS)
    .map(([key, net]) => ({ kind: "network" as const, key, device: null, userids: sorted(net.users), logins: net.logins }))
    .filter((group) => !deviceSets.has(group.userids.join(",")));
  return [...devices, ...networks].sort((a, b) => b.userids.length - a.userids.length || b.logins - a.logins);
};

/** Two accounts signing in together on one network. */
export interface LockstepPair {
  readonly a: number;
  readonly b: number;
  /** The network's hash (swapped for a label by the scan). */
  readonly net: string;
  /** Whether they were on the same device too. */
  readonly sameDevice: boolean;
  /** Sign-ins of the account with fewer that had one of the other's within {@link LOCKSTEP_SECONDS}. */
  readonly together: number;
  /** That account's sign-ins on the network. */
  readonly of: number;
}

/** Of `mine`, how many have one of `theirs` within the window. Both oldest first. */
export const togetherCount = (mine: readonly number[], theirs: readonly number[], window = LOCKSTEP_SECONDS): number => {
  let n = 0;
  let j = 0;
  for (const t of mine) {
    while (j < theirs.length && theirs[j]! < t - window) j++;
    if (j < theirs.length && Math.abs(theirs[j]! - t) <= window) n++;
  }
  return n;
};

/**
 * Section 3: pairs of accounts on one network whose sign-ins came within
 * {@link LOCKSTEP_SECONDS} of each other at least {@link LOCKSTEP_MIN_TOGETHER}
 * times, counted on the account with fewer sign-ins.
 */
export const lockstepPairs = (links: readonly LinkRow[]): LockstepPair[] => {
  const byNet = new Map<string, Map<number, { secs: number[]; devs: Set<string> }>>();
  for (const link of links) {
    const users = byNet.get(link.net) ?? new Map<number, { secs: number[]; devs: Set<string> }>();
    const user = users.get(link.userid) ?? { secs: [], devs: new Set<string>() };
    user.secs.push(...link.loginSecs);
    user.devs.add(link.dev);
    users.set(link.userid, user);
    byNet.set(link.net, users);
  }
  const pairs: LockstepPair[] = [];
  for (const [net, users] of byNet) {
    if (users.size < 2 || users.size > LOCKSTEP_MAX_GROUP) continue;
    const list = [...users].map(([userid, u]) => ({ userid, secs: [...u.secs].sort((x, y) => x - y), devs: u.devs }));
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [few, many] = list[i]!.secs.length <= list[j]!.secs.length ? [list[i]!, list[j]!] : [list[j]!, list[i]!];
        const together = togetherCount(few.secs, many.secs);
        if (together < LOCKSTEP_MIN_TOGETHER) continue;
        const a = Math.min(list[i]!.userid, list[j]!.userid);
        const b = Math.max(list[i]!.userid, list[j]!.userid);
        const sameDevice = [...list[i]!.devs].some((dev) => list[j]!.devs.has(dev));
        pairs.push({ a, b, net, sameDevice, together, of: few.secs.length });
      }
    }
  }
  return pairs.sort((x, y) => y.together - x.together || y.together / y.of - x.together / x.of);
};

// ---- Help-feeding ------------------------------------------------------------

/** Helps one account gave another's yards in the window (`friend_help`). */
export interface HelpEdge {
  readonly helper: number;
  readonly owner: number;
  readonly helps: number;
}

export interface HelpGroup {
  readonly userids: number[];
  /** Helps the members gave in all, and to each other. */
  readonly given: number;
  readonly inside: number;
}

/**
 * Section 3: help-feeding groups. A helper's link to a yard is strong when it
 * is {@link HELP_EDGE_MIN}+ helps and {@link HELP_EDGE_SHARE}+ of what that
 * helper gave; strong links join accounts into groups. A group of
 * {@link HELP_GROUP_MIN_SIZE}+ accounts that gave {@link HELP_GROUP_MIN_HELPS}+
 * helps, {@link HELP_GROUP_INSIDE_SHARE}+ of them to each other, is listed,
 * the most closed first.
 */
export const helpGroups = (edges: readonly HelpEdge[]): HelpGroup[] => {
  const given = new Map<number, number>();
  for (const edge of edges) given.set(edge.helper, (given.get(edge.helper) ?? 0) + edge.helps);

  const parent = new Map<number, number>();
  const find = (x: number): number => {
    let root = x;
    while (parent.get(root) !== undefined && parent.get(root) !== root) root = parent.get(root)!;
    let at = x;
    while (parent.get(at) !== undefined && parent.get(at) !== root) {
      const next = parent.get(at)!;
      parent.set(at, root);
      at = next;
    }
    return root;
  };
  const join = (a: number, b: number) => {
    if (!parent.has(a)) parent.set(a, a);
    if (!parent.has(b)) parent.set(b, b);
    const [ra, rb] = [find(a), find(b)];
    if (ra !== rb) parent.set(Math.max(ra, rb), Math.min(ra, rb));
  };
  for (const edge of edges) {
    const total = given.get(edge.helper) ?? 0;
    if (edge.helps >= HELP_EDGE_MIN && edge.helps >= HELP_EDGE_SHARE * total) join(edge.helper, edge.owner);
  }

  const members = new Map<number, number[]>();
  for (const userid of parent.keys()) {
    const root = find(userid);
    members.set(root, [...(members.get(root) ?? []), userid]);
  }
  const groups: HelpGroup[] = [];
  for (const userids of members.values()) {
    if (userids.length < HELP_GROUP_MIN_SIZE || userids.length > HELP_GROUP_MAX_SIZE) continue;
    const inGroup = new Set(userids);
    let total = 0;
    let inside = 0;
    for (const edge of edges) {
      if (!inGroup.has(edge.helper)) continue;
      total += edge.helps;
      if (inGroup.has(edge.owner)) inside += edge.helps;
    }
    if (total >= HELP_GROUP_MIN_HELPS && inside >= HELP_GROUP_INSIDE_SHARE * total) {
      groups.push({ userids: userids.sort((a, b) => a - b), given: total, inside });
    }
  }
  return groups.sort((a, b) => b.inside / b.given - a.inside / a.given || b.userids.length - a.userids.length);
};

/**
 * Whether a closed help group looks like feeding rather than a circle of
 * friends (who also help mostly each other): at least half its accounts new
 * ({@link NEW_ACCOUNT_DAYS} days), or two or more of them signing in on one
 * network that day, as the hand-run scan found its groups (shared keys first).
 */
export const isFeedingGroup = (size: number, newAccounts: number, onOneNetwork: number): boolean =>
  newAccounts * 2 >= size || onOneNetwork >= 2;

// ---- Empire growth ------------------------------------------------------------

/** One player's place on the board at a time. */
export interface BoardPoint {
  readonly userid: number;
  readonly points: number;
  readonly rank: number;
  readonly outposts: number;
}

export interface EmpireMove {
  readonly userid: number;
  readonly gain: number;
  readonly points: number;
  readonly rank: number;
  /** Rank before; null when they were not on the earlier board. */
  readonly rankBefore: number | null;
  readonly outposts: number;
  readonly outpostsBefore: number | null;
}

/**
 * Each player's move from `before` to `now`. A player missing from `before`
 * counts from 0 only when `isNewSince` says their account is newer than that
 * board; anyone else missing (back after a long break, below the snapshot's
 * cut) has no known start and is left out, so a return never reads as a gain.
 */
const moves = (
  now: readonly BoardPoint[],
  before: readonly BoardPoint[],
  isNewSince: (userid: number) => boolean,
): EmpireMove[] => {
  const old = new Map(before.map((row) => [row.userid, row]));
  return now
    .filter((row) => old.has(row.userid) || isNewSince(row.userid))
    .map((row) => {
      const was = old.get(row.userid);
      return {
        userid: row.userid,
        gain: row.points - (was?.points ?? 0),
        points: row.points,
        rank: row.rank,
        rankBefore: was?.rank ?? null,
        outposts: row.outposts,
        outpostsBefore: was?.outposts ?? null,
      };
    });
};

/** The {@link EMPIRE_TOP_GAINS} biggest gains from `before` to `now`. */
export const biggestGains = (
  now: readonly BoardPoint[],
  before: readonly BoardPoint[],
  isNewSince: (userid: number) => boolean = () => false,
): EmpireMove[] =>
  moves(now, before, isNewSince)
    .filter((move) => move.gain > 0)
    .sort((a, b) => b.gain - a.gain)
    .slice(0, EMPIRE_TOP_GAINS);

/** Players up {@link CLIMB_MIN_PLACES}+ places and now in the top {@link CLIMB_INTO_TOP}, the biggest climb first. */
export const bigClimbs = (now: readonly BoardPoint[], before: readonly BoardPoint[]): EmpireMove[] =>
  moves(now, before, () => false)
    .filter((move) => move.rank <= CLIMB_INTO_TOP && move.rankBefore !== null && move.rankBefore - move.rank >= CLIMB_MIN_PLACES)
    .sort((a, b) => b.rankBefore! - b.rank - (a.rankBefore! - a.rank));

/** Accounts made in the last {@link NEW_ACCOUNT_DAYS} days that are in the top {@link NEW_IN_TOP}. */
export const newInTop = (now: readonly BoardPoint[], isNew: (userid: number) => boolean): BoardPoint[] =>
  now.filter((row) => row.rank <= NEW_IN_TOP && isNew(row.userid)).sort((a, b) => a.rank - b.rank);

// ---- Signed-out clients -------------------------------------------------------

/** One signed-out client's day (`play_signedout`). */
export interface SignedOutDay {
  readonly client: string;
  readonly net: string;
  readonly device: string;
  readonly requests: number;
  readonly unauth: number;
  readonly hours: number;
  readonly peakHour: number;
  readonly topPath: string;
}

export interface LoopFlag {
  readonly client: string;
  readonly net: string;
  readonly device: string;
  readonly kind: "loop" | "storm";
  readonly why: string;
  readonly requests: number;
}

/** Section 5: looping signed-out tabs and 401 storms, the busiest first. */
export const signedOutLoops = (clients: readonly SignedOutDay[], allRequests: number): LoopFlag[] =>
  clients
    .filter(
      (c) =>
        c.requests >= LOOP_REQUESTS ||
        c.unauth >= STORM_UNAUTH ||
        (c.peakHour >= STORM_PEAK_HOUR && c.unauth * 2 >= c.requests),
    )
    .map((c) => ({
      client: c.client,
      net: c.net,
      device: c.device,
      kind: c.requests >= LOOP_REQUESTS ? ("loop" as const) : ("storm" as const),
      why:
        `${fmt(c.requests)} requests signed out (${pct(allRequests ? c.requests / allRequests : 0)} of the day's), ` +
        `${fmt(c.unauth)} refused as signed out, busiest hour ${fmt(c.peakHour)}, ` +
        `in hours ${hourRanges(c.hours)} UTC${c.topPath ? `, mostly ${pathWords(c.topPath)}` : ""}`,
      requests: c.requests,
    }))
    .sort((a, b) => b.requests - a.requests);
