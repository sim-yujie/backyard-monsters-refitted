import { restoreStoredSession } from "@/api/auth";
import {
  ApiError,
  NetworkError,
  apiUrl,
  get,
  getAuthToken,
  postJson,
  send,
  type FormBody,
  type JsonBody,
} from "@/api/http";
import type { ApiEnvelope } from "@/api/types";

/**
 * The owner dashboard's server routes (docs/design/admin-dashboard-api.md).
 * Every one is behind the owner-only check: anyone else gets a plain 404,
 * the same as an unknown address, which the page shows as "Not found".
 */

const ADMIN = "/api/:apiVersion/admin";

export type TicketStatus = "new" | "working" | "fixed" | "wontfix";
export const TICKET_STATUSES: readonly TicketStatus[] = ["new", "working", "fixed", "wontfix"];

export type BugFilter = "all" | "open" | "closed" | "replies";
export type ErrorSource = "browser" | "server";
export type DashboardSection = "health" | "backups" | "errors" | "bugs";

/** The most Shiny one award can give, and above how much the page asks "are you sure?". */
export const MAX_SHINY_AWARD = 10_000;
export const CONFIRM_SHINY_ABOVE = 500;
export const MAX_AWARD_REASON = 200;
/** The longest message to a player (the game's mail limit). */
export const MAX_REPLY = 580;

export interface AdminMe {
  admin: true;
  userid: number;
  username: string;
}

export interface DailyStat {
  day: string;
  newPlayers: number;
  totalPlayers: number;
  activePlayers: number | null;
  activeSource: "tracked" | "logs" | "partial" | null;
  attacks: number;
  tribeRaids: number | null;
  eventNewPlayers: Record<string, number>;
  eventPlayers: Record<string, number> | null;
  bugReports: number;
  browserErrors: number | null;
  serverErrors: number | null;
}

/** How real players split between the Look and sound choices, over the last `days` days. */
export interface LookTotals {
  days: number;
  /** Players whose game sent its look in the window. */
  reported: number;
  style: { modern: number; classic: number };
  music: { style: number; new: number; flash: number };
  quality: { high: number; medium: number; low: number };
  font: { game: number; clear: number; readable: number };
}

/** Where new players stop in the tutorial (server `onboarding/tutorialStuck.ts`). */
export interface TutorialStuck {
  rules: { windowHours: number; idleHours: number; minPlayers: number; share: number };
  /** Real sign-ups in the window, old enough to count, shown the guided start. */
  started: number;
  startedByDevice: Record<string, number>;
  /** The steps players are stuck at, in the guide's order. */
  steps: { step: string; stuck: number; byDevice: Record<string, number> }[];
  alarms: { step: string; device: string; stuck: number; started: number; share: number }[];
}

export interface StatsOverview {
  generatedAt: string;
  players: { total: number; activeToday: number; active7: number; active30: number };
  /** Missing from a server older than beta 6. */
  looks?: LookTotals;
  /** Missing from a server older than the tutorial alarm (beta 12). */
  tutorial?: TutorialStuck;
  today: DailyStat;
  days: DailyStat[];
}

export interface BugReportSummary {
  id: number;
  createdAt: string;
  userid: number | null;
  username: string | null;
  preview: string;
  gameVersion: string;
  screen: string;
  device: string;
  hasScreenshot: boolean;
  hasPicture: boolean;
  emailed: boolean;
  status: TicketStatus;
  statusChangedAt: string | null;
  hasNotes: boolean;
  /** The player's answers in the report's mail thread not opened yet. */
  unreadReplies: number;
  /** `discord`: from a Discord ticket (`discordBot.ts`); it has no player and is answered there. */
  source?: "game" | "discord";
  /** Its Discord ticket has something new since the owner last opened it. */
  discordNews?: boolean;
  /** Its Discord ticket's critical mark. */
  critical?: "open" | "solved" | null;
}

export interface TicketChange {
  at: string;
  by: number | null;
  status: { from: TicketStatus | null; to: TicketStatus } | null;
  notes: string | null;
}

/** One mail in a report's thread: the owner's (as "The game team") or the player's. */
export interface SupportMessage {
  id: string;
  from: "team" | "player";
  text: string;
  at: string;
  /** A player's answer not seen before this read. */
  unread: boolean;
}

/** Why the owner cannot write to a report's player in the game. */
export type NoReplyReason = "signedOut" | "noPlayer" | "discord";

export interface ShinyAwardView {
  id: number;
  userid: number;
  username: string;
  amount: number;
  reason: string;
  /** The report it was given from, or null from the Shiny section. */
  bugReportId: number | null;
  by: number | null;
  at: string;
}

export interface PlayerMatch {
  userid: number;
  username: string;
  /** The earlier name the search matched (from an old bug report or gift), when it is not their name now. */
  formerName: string | null;
  /** A computer-run neighbour: shown, marked, after the players. */
  bot: boolean;
  lastSeenAt: string | null;
  /** The Style the player's game last sent (`modern`/`classic`); null before beta 6 or on other clients. */
  look?: string | null;
  /** The critter they picked and their photo's upload number, for `game/playerPicture.ts`. */
  picture?: { pic: string | null; photo: number | null };
}

export type ShinyAwardRequest = {
  userid: number;
  amount: number;
  reason: string;
  bugReportId?: number;
  /** The id of this press of Give: sent again on a retry, so it gives once. */
  requestId: string;
};

export interface BugReportDetail extends Omit<BugReportSummary, "preview" | "unreadReplies"> {
  message: string;
  contactEmail: string | null;
  userAgent: string;
  browser: string;
  screenSize: string;
  errors: string[];
  screenshotType: string | null;
  pictureType: string | null;
  emailedAt: string | null;
  ownerNotes: string;
  notesChangedAt: string | null;
  changes: TicketChange[];
  thread: SupportMessage[];
  cannotReply: NoReplyReason | null;
  /** Set for a report from a Discord ticket. */
  discord?: {
    /** Null once the ticket was deleted on Discord. */
    url: string | null;
    pictures: string;
    sure: boolean;
    openedAt: string | null;
    changedAt: string | null;
    closedAt: string | null;
    /** What was found out and the proposed fix, plain text. */
    finding?: string;
  } | null;
  awards: ShinyAwardView[];
}

/**
 * The Errors list's three lists (owner, 17 Dec 2026): Needs action (errors in the game's own code
 * or on the server, the only ones counted), Watch (not crashes: graphics fallbacks kept as info,
 * graphics trouble on some devices, dropped connections), Noise (browser add-ons and apps).
 */
export type ErrorBucket = "action" | "watch" | "noise";

/** One message that folded into a group, with its own total. */
export interface ErrorVersion {
  message: string;
  place: string;
  count: number;
  lastSeen: string;
}

export interface ErrorGroup {
  id: number;
  source: ErrorSource;
  /** Which list it is in; missing from an older server (read as Needs action). */
  bucket?: ErrorBucket;
  /** Why it is in that list, in plain words. */
  why?: string;
  /** `info` for a graphics fallback the game handled, not an error. */
  level?: "error" | "info";
  /** How many stored kinds folded into this group (near-copies of one message). */
  kinds?: number;
  /** The different messages folded in, most frequent first (the first 20). */
  versions?: ErrorVersion[];
  /** How many different messages folded in, in all. */
  versionCount?: number;
  message: string;
  place: string;
  stack: string;
  count: number;
  firstSeen: string;
  lastSeen: string;
  gameVersion: string;
  screen: string;
  userids: number[];
  /** The last few who hit it, newest first. Their addresses are for this page only. */
  reporters: ErrorReporter[];
  /** Points only at code that is not the game's (an extension, an injected script). */
  thirdParty: boolean;
}

export interface ErrorReporter {
  /** Null when not signed in. */
  userid: number | null;
  username: string;
  ip: string;
  lastSeen: string;
}

export interface ErrorTotals {
  browser: { kinds: number; occurrences: number };
  server: { kinds: number; occurrences: number };
}

/** Groups (after folding) and reports in one list. */
export interface BucketCount {
  groups: number;
  reports: number;
}

/** Each source's three lists, counted. */
export type BucketTotals = Record<ErrorSource, Record<ErrorBucket, BucketCount>>;

export interface Problem {
  key: string;
  title: string;
  detail: string;
  section: DashboardSection;
}

export interface Container {
  service: string;
  state: string;
  health: string | null;
  restartCount: number | null;
  startedAt: string;
  oomKilled: boolean;
  exitCode: number | null;
}

export interface Disk {
  path: string;
  mount: string;
  totalBytes: number | null;
  usedBytes: number | null;
  availableBytes: number | null;
  usedPercent: number | null;
}

export interface HealthSummary {
  generatedAt: string;
  server: {
    startedAt: string;
    uptimeSeconds: number;
    version: { release: string | null; commit: string | null };
    rulesVersion: string;
    runtime: string;
    memory: {
      rssBytes: number;
      heapUsedBytes: number;
      containerUsedBytes: number | null;
      containerLimitBytes: number | null;
    };
  };
  host: null | {
    generatedAt: string;
    stale: boolean;
    hostname: string;
    uptimeSeconds: number | null;
    load: (number | null)[];
    memory: {
      totalBytes: number | null;
      availableBytes: number | null;
      swapTotalBytes: number | null;
      swapFreeBytes: number | null;
    };
    containers: Container[] | null;
  };
  disks: Disk[];
  disksFrom: "host" | "container" | null;
  database: { ok: boolean; pingMs: number | null; sizeBytes: number | null; error?: string };
  redis: {
    ok: boolean;
    pingMs: number | null;
    usedMemoryBytes: number | null;
    peakMemoryBytes: number | null;
    maxMemoryBytes: number | null;
    error?: string;
  };
  backups: null | {
    count: number;
    totalBytes: number;
    partialCount: number | null;
    newest: null | {
      name: string;
      at: string | null;
      sizeBytes: number | null;
      ageHours: number | null;
    };
  };
  responseTimes: {
    requests: number;
    p50Ms: number | null;
    p95Ms: number | null;
    maxMs: number | null;
    serverErrors: number;
    windowMinutes: number;
  };
}

export interface AdminHealthReport {
  health: HealthSummary;
  problems: Problem[];
  unchecked: string[];
  openAlerts: Record<
    string,
    { title: string; section: string; since: number; lastSentAt: number }
  >;
  telegram: boolean;
}

export type Envelope<T> = ApiEnvelope & T;

/** Whether a failed request was the owner-only check saying no (or no such route). */
export const isNotFound = (err: unknown): boolean =>
  err instanceof ApiError && (err.status === 404 || err.status === 401 || err.status === 403);

/**
 * What a failed dashboard request means for the owner. The owner-only check
 * answers a sign-in it no longer accepts with the same 404 as anyone else, so
 * a refusal from a server that answered is "signedOut", never "the server is
 * down"; only no answer at all, or a 5xx (the server or the proxy in front of
 * it failing), is "unreachable".
 */
export type Failure = "signedOut" | "unreachable" | "other";

export const failureKind = (err: unknown): Failure => {
  if (isNotFound(err)) return "signedOut";
  if (err instanceof NetworkError || (err instanceof ApiError && err.status >= 500)) {
    return "unreachable";
  }
  return "other";
};

/**
 * Takes up a newer game sign-in saved in this browser. The dashboard has no
 * sign-in of its own: it sends the game's token, and the server keeps only
 * the newest one per account, so the game opening (which signs in again, here
 * or on another device) ends the token the dashboard started with. True when
 * the saved token is not the one in use, so a refused request is worth one
 * more try with it.
 */
export const adoptNewerSignIn = (): boolean => {
  const before = getAuthToken();
  const session = restoreStoredSession();
  return session !== null && session.token !== before;
};

/** Sends a request, and once more if it was refused and a newer sign-in was found. */
const signedIn = async <T>(request: () => Promise<T>): Promise<T> => {
  try {
    return await request();
  } catch (err) {
    if (isNotFound(err) && adoptNewerSignIn()) return request();
    throw err;
  }
};

export const adminGet = <T extends ApiEnvelope>(path: string, query?: FormBody): Promise<T> =>
  signedIn(() => get<T>(path, query));

export const adminPost = <T extends ApiEnvelope>(path: string, body: JsonBody): Promise<T> =>
  signedIn(() => postJson<T>(path, body));

export const fetchMe = (): Promise<Envelope<AdminMe>> => adminGet(`${ADMIN}/me`);

export const fetchOverview = (days: number): Promise<Envelope<StatsOverview>> =>
  adminGet(`${ADMIN}/stats/overview`, { days });

/** The Monsters tab's period (`server/src/services/stats/monsterUsageStats.ts`). */
export type MonsterPeriod = "7" | "30" | "all";

export interface MonsterLevelCount {
  level: number;
  flung: number;
  attacks: number;
  players: number;
}

export interface MonsterCount {
  id: string;
  name: string;
  kind: "normal" | "inferno";
  maxLevel: number;
  flung: number;
  /** Attacks it was flung in. */
  attacks: number;
  players: number;
  levels: MonsterLevelCount[];
  /** Flung each day, one per entry of `days`. */
  daily: number[];
}

export interface MonsterSide {
  attacks: number;
  players: number;
  flung: number;
  daily: number[];
  monsters: MonsterCount[];
}

export interface TribeCount {
  key: string;
  name: string;
  where: "Map Room 1" | "Map Room 2" | "Inferno" | "Descent" | "Event" | "Dominion";
  attacks: number;
  players: number;
  /** The levels its camps can really have, or null (the practice camp). */
  range: [number, number] | null;
  /** Map Room 2: the only levels its camps have. */
  only?: number[];
  levels: { level: number; attacks: number; players: number }[];
}

export interface MonsterStats {
  generatedAt: string;
  period: MonsterPeriod;
  since: string | null;
  daysCounted: number;
  days: string[];
  players: MonsterSide;
  camps: MonsterSide & { tribes: TribeCount[] };
  /** Inferno attacks landed as their whole army: left out of the counts. */
  assumed: number;
  /** Attacks landed with no battle: counted from their fling log. */
  unreplayed: number;
}

export interface ChampionScope {
  players: number;
  none: number;
  owned: { id: string; count: number }[];
  /** Players owning exactly 1, 2, 3... */
  byCount: number[];
}

export interface ChampionOwnership {
  generatedAt: string;
  active: ChampionScope;
  every: ChampionScope;
}

export const fetchMonsterStats = (
  period: MonsterPeriod,
): Promise<Envelope<{ stats: MonsterStats; champions: ChampionOwnership }>> =>
  adminGet(`${ADMIN}/stats/monsters`, { period });

export const fetchHealth = (): Promise<Envelope<AdminHealthReport>> => adminGet(`${ADMIN}/health`);

export const fetchBugReports = (
  filter: BugFilter | TicketStatus,
  before?: number,
  limit = 30,
): Promise<Envelope<{ reports: BugReportSummary[]; nextBefore: number | null }>> =>
  adminGet(`${ADMIN}/bugreports`, { filter, before, limit });

export const fetchBugReport = (id: number): Promise<Envelope<{ report: BugReportDetail }>> =>
  adminGet(`${ADMIN}/bugreports/${id}`);

export const updateTicket = (
  id: number,
  update: { status?: TicketStatus; notes?: string },
): Promise<Envelope<{ report: BugReportDetail }>> =>
  adminPost(`${ADMIN}/bugreports/${id}/ticket`, update);

/** Writes to the report's player in the game's mail, as "The game team". */
export const replyToReport = (
  id: number,
  message: string,
): Promise<Envelope<{ report: BugReportDetail }>> =>
  adminPost(`${ADMIN}/bugreports/${id}/reply`, { message });

export const searchPlayers = (q: string): Promise<Envelope<{ players: PlayerMatch[] }>> =>
  adminGet(`${ADMIN}/players`, { q });

// ---- Attack log (server: services/admin/attackLogAdmin.ts) ----

/** "made": attacks by the player; "received": attacks on them. */
export type AttackSide = "made" | "received" | "both";
export type AttackRange = "24h" | "7d" | "30d" | "all";

export interface AttackPlayer {
  userid: number;
  /** Their name now; the name in the log when the account is gone. */
  username: string;
  /** A computer-run Map Room neighbour. */
  bot: boolean;
  /** The account no longer exists. */
  gone: boolean;
}

export interface AttackRow {
  id: number;
  time: string;
  direction: "made" | "received";
  other: AttackPlayer;
  /** The other player's name in the log, when they have since changed it. */
  otherLoggedName: string | null;
  /** The yard attacked, as stored: `main`, `outpost`, `inferno`... */
  type: string;
  x: number | null;
  y: number | null;
  loot: unknown;
  report: unknown;
}

export interface TopPlayer extends AttackPlayer {
  count: number;
}

export interface AttackLogView {
  player: AttackPlayer;
  side: AttackSide;
  range: AttackRange;
  since: string;
  /** How long attack logs are kept. */
  retentionDays: number;
  summary: {
    made: number;
    received: number;
    targets: number;
    attackers: number;
    topTargets: TopPlayer[];
    topAttackers: TopPlayer[];
  };
  attacks: AttackRow[];
  next: { time: string; id: number } | null;
}

export interface AttackLogQuery {
  side: AttackSide;
  range: AttackRange;
  /** The previous page's `next`. */
  before?: { time: string; id: number } | null;
}

export const fetchAttackLog = (userid: number, query: AttackLogQuery): Promise<Envelope<{ log: AttackLogView }>> =>
  adminGet(`${ADMIN}/players/${userid}/attacks`, {
    side: query.side,
    range: query.range,
    beforeTime: query.before?.time,
    beforeId: query.before?.id,
  });

// ---- Flagged players (server: services/admin/flaggedPlayers.ts) ----

/**
 * fight: the attack save disagreed with the server's replay; economy: a yard
 * save broke a rule; attack: a tampered attack load; yardSave: a hand-made
 * yard save, refused; loot: an attack save claimed more loot than allowed.
 */
export type CheatKind = "fight" | "economy" | "attack" | "yardSave" | "loot" | "other";
/**
 * Why an entry is tucked away: only the siege differs, a known game bug since
 * fixed caused it, or it came within 3 h after an update.
 */
export type CheatQuiet = "siege" | "bug" | "update";
/** A known game bug, since fixed, that made the checks flag honest players (server `knownFlagBugs.ts`). */
export interface CheatBug {
  id: string;
  /** "Descent loot": shown as "Known bug: Descent loot, fixed in 9". */
  label: string;
  /** The release that fixed it ("11.9"). */
  fixedIn: string;
  /** What went wrong, one sentence. */
  why: string;
}
/** refused: the server did not take the save; flagged: taken and only recorded. */
export type CheatOutcome = "refused" | "flagged";

/**
 * What a yard is: one with a save row ("yard"), one with none (an Inferno
 * Descent yard, a Moloch tribe, a Map Room 1 tribe), or "unknown" for an old
 * fight entry that did not say.
 */
export type CheatYardKind = "yard" | "descent" | "inferno-tribe" | "mr1-tribe" | "event-yard" | "wasteland" | "unknown";

export interface CheatYard {
  /** Tells yards apart: "save:1200", "descent:201", "base:201"... */
  key: string;
  kind: CheatYardKind;
  /** The base id; "" for a save no row has any more. */
  baseid: string;
  /** The yard's owner now; null when no yard has that base id any more. */
  owner: { userid: number; username: string; bot: boolean } | null;
  type: string | null;
}

export interface CheatEntry {
  time: string;
  kind: CheatKind;
  outcome: CheatOutcome | null;
  /** The fight's fields or the economy's rules that did not match. */
  fields: string[];
  baseid: string | null;
  message: string;
  yard: CheatYard | null;
  /** Came within 3 h after the server started (an update or restart). */
  afterUpdate: boolean;
  /** The known bug, since fixed, that caused it; null for none. */
  bug: CheatBug | null;
  /** Why this entry alone is tucked away; null for a real one. */
  quiet: CheatQuiet | null;
  /** Its try, newest 0: entries with the same number are one try (retries folded in). */
  try: number;
}

/** Counts per check: fight and economy split by outcome. */
export interface CheatCounts {
  fight: Record<CheatOutcome, number>;
  economy: Record<CheatOutcome, number>;
  attack: number;
  yardSave: number;
  loot: number;
  other: number;
}

export interface CheatPlayer {
  userid: number;
  username: string;
  banned: boolean;
  gone: boolean;
  violations: number;
  attackViolations: number;
  /** Every entry, as stored. */
  counts: CheatCounts;
  fields: { name: string; count: number }[];
  yards: (CheatYard & { count: number })[];
  first: string | null;
  last: string | null;
  entries: number;
  banReason: { message: string; time: string | null } | null;
  /** The entries tidied (owner, 17 Dec 2026): real tries, tucked-away tries, retries folded. */
  tidy: {
    /** Real tries, a retry minutes apart counted once. */
    real: number;
    realCounts: CheatCounts;
    realFields: { name: string; count: number }[];
    lastReal: string | null;
    /** Tries tucked away for coming within 3 h after an update. */
    afterUpdate: number;
    /** Tries tucked away for differing only on the siege. */
    siegeOnly: number;
    /** Tries tucked away as a known bug's (since fixed), by bug; only bugs with a try. */
    knownBugs: (CheatBug & { count: number })[];
    /** Entries folded into another as retries. */
    folded: number;
  };
}

export const fetchCheatPlayers = (): Promise<Envelope<{ players: CheatPlayer[] }>> => adminGet(`${ADMIN}/flagged`);

export const fetchCheatPlayer = (
  userid: number,
): Promise<Envelope<{ player: CheatPlayer; history: CheatEntry[] }>> => adminGet(`${ADMIN}/flagged/${userid}`);

// ---- Suspicious play (server: services/suspicious/scan.ts) ----

export interface SuspiciousPlayer {
  userid: number;
  username: string;
  banned: boolean;
  level: number | null;
  /** When their main yard was made, ISO. */
  madeAt: string | null;
}

/** One account a check flagged, and why in words with the numbers. */
export interface SuspiciousFlag {
  userid: number;
  check: string;
  why: string;
  /** The heaviest list: past the line, not only listed. */
  flagged?: boolean;
}

/** Accounts on one device or network, or a help-feeding group. Labels only, never addresses. */
export interface SuspiciousGroup {
  label: string;
  kind: "device" | "network" | "help";
  device: string | null;
  userids: number[];
  /** Accounts in the group when the server kept only the first 50 in `userids`. */
  size?: number;
  why: string;
}

export interface SuspiciousPair {
  a: number;
  b: number;
  label: string;
  why: string;
}

export interface SuspiciousLoop {
  label: string;
  device: string;
  kind: "loop" | "storm";
  why: string;
  signedInAs: number[];
}

export interface SuspiciousResult {
  version: 1;
  day: string;
  partial: boolean;
  coveredHours: number;
  totals: { accounts: number; requests: number; actions: number; signedOutRequests: number; signedOutUnauth: number };
  players: Record<string, SuspiciousPlayer>;
  scripts: { even: SuspiciousFlag[]; noHousekeeping: SuspiciousFlag[]; agents: SuspiciousFlag[]; botChecks: SuspiciousFlag[] };
  hours: { long: SuspiciousFlag[]; tabOpen: SuspiciousFlag[] };
  shared: { groups: SuspiciousGroup[]; lockstep: SuspiciousPair[]; help: SuspiciousGroup[] };
  empire: {
    dayBase: string | null;
    weekBase: string | null;
    now: "snapshot" | "live";
    dayGains: SuspiciousFlag[];
    weekGains: SuspiciousFlag[];
    climbs: SuspiciousFlag[];
    newInTop: SuspiciousFlag[];
  };
  load: { loops: SuspiciousLoop[]; heaviest: SuspiciousFlag[] };
  /** PC clicks with no mouse movement first (record-only, player watch 12 Dec 2026); absent in older scans. */
  mouse?: SuspiciousFlag[];
  /** Drops on buildings the server refused (patch 11.4); absent in older scans. */
  drops?: SuspiciousFlag[];
  /** 20+ real actions that reached the server without the game's note (patch 11.7, the ban wave); absent before. */
  noNote?: SuspiciousFlag[];
  /** For a list the server cut to its first 100 rows, how many it had ("hours.tabOpen": 2345). */
  listTotals?: Record<string, number>;
  notes: string[];
}

export interface SuspiciousScanRow {
  id: number;
  day: string;
  partial: boolean;
  kind: "daily" | "manual";
  ranAt: string;
  byUser: number | null;
  tookMs: number;
}

export interface SuspiciousAnswer {
  scan: (SuspiciousScanRow & { result: SuspiciousResult }) | null;
  scans: SuspiciousScanRow[];
  /** Players in the scan with a bot check waiting now. */
  pending: number[];
  running: boolean;
  nextDailyAt: string;
}

export const fetchSuspicious = (scan?: number): Promise<Envelope<SuspiciousAnswer>> =>
  adminGet(`${ADMIN}/suspicious`, scan ? { scan } : undefined);

export const scanSuspiciousNow = (): Promise<Envelope<SuspiciousAnswer>> => adminPost(`${ADMIN}/suspicious/scan`, {});

export const sendBotCheck = (userid: number, why: string): Promise<Envelope<{ sent: true; username: string }>> =>
  adminPost(`${ADMIN}/suspicious/botcheck/${userid}`, { why });

export const fetchShinyAwards = (
  before?: number,
): Promise<
  Envelope<{
    awards: ShinyAwardView[];
    nextBefore: number | null;
    total: { awards: number; shiny: number };
  }>
> => adminGet(`${ADMIN}/shiny`, { before, limit: 30 });

export const giveShiny = (
  award: ShinyAwardRequest,
): Promise<Envelope<{ award: ShinyAwardView; already: boolean; report?: BugReportDetail }>> =>
  adminPost(`${ADMIN}/shiny`, award);

/** A list's groups and reports for the source shown (both sources added for "All"), or null from an older server. */
export const bucketCount = (
  buckets: BucketTotals | null,
  source: ErrorSource | "all",
  bucket: ErrorBucket,
): BucketCount | null => {
  if (!buckets) return null;
  const sources: ErrorSource[] = source === "all" ? ["browser", "server"] : [source];
  return sources.reduce<BucketCount>(
    (sum, s) => ({ groups: sum.groups + buckets[s][bucket].groups, reports: sum.reports + buckets[s][bucket].reports }),
    { groups: 0, reports: 0 },
  );
};

export const fetchErrors = (
  source: ErrorSource | "all",
  sort: "last" | "count",
  bucket: ErrorBucket = "action",
): Promise<Envelope<{ groups: ErrorGroup[]; totals: ErrorTotals; buckets?: BucketTotals }>> =>
  adminGet(`${ADMIN}/errors`, { source: source === "all" ? undefined : source, sort, bucket, limit: 100 });

/**
 * A bug report's screenshot or added picture, as a blob URL: an `<img src>`
 * cannot send the sign-in header. The caller revokes it when done.
 */
export const fetchReportImage = async (
  id: number,
  which: "screenshot" | "picture",
): Promise<string> => {
  const load = (): Promise<Response> => {
    const token = getAuthToken();
    return fetch(apiUrl(`${ADMIN}/bugreports/${id}/${which}`), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  };
  let response = await load();
  if (response.status === 404 && adoptNewerSignIn()) response = await load();
  if (!response.ok) throw new Error(`The ${which} could not be loaded (${response.status}).`);
  return URL.createObjectURL(await response.blob());
};

/** The owner's in-game announcements (server `controllers/announcements/routes.ts`). */
export type AnnouncementStatus = "draft" | "published";

export interface AdminAnnouncement {
  id: number;
  title: string;
  body: string;
  status: AnnouncementStatus;
  startsAt: string | null;
  endsAt: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  imageIds: number[];
  /** Whether players see it now. */
  live: boolean;
  /** How many players pressed "Got it". */
  dismissals: number;
  /** The Shiny each player may claim, 0 for none. */
  shiny: number;
  /** The Glimmers each player may claim with it, 0 for none. */
  glimmers: number;
  /** How many players claimed the gift. */
  claims: number;
}

export interface AnnouncementLimits {
  titleMax: number;
  bodyMax: number;
  images: number;
  imageBytesMax: number;
  shinyMax: number;
  glimmersMax: number;
}

/** What Save sends: a picture already saved by id, or a new one as a data URL. */
export interface AnnouncementForm {
  title: string;
  body: string;
  status: AnnouncementStatus;
  startsAt: string | null;
  endsAt: string | null;
  images: ({ keep: number } | { data: string })[];
  shiny: number;
  glimmers: number;
}

export const fetchAnnouncements = (): Promise<
  Envelope<{ announcements: AdminAnnouncement[]; limits: AnnouncementLimits }>
> => adminGet(`${ADMIN}/announcements`);

export const saveAnnouncement = (
  id: number | null,
  form: AnnouncementForm,
): Promise<Envelope<{ announcement: AdminAnnouncement }>> =>
  id === null
    ? adminPost(`${ADMIN}/announcements`, { ...form })
    : signedIn(() => send("PUT", `${ADMIN}/announcements/${id}`, { json: { ...form } }));

export const deleteAnnouncement = (id: number): Promise<Envelope<{ id: number }>> =>
  signedIn(() => send("DELETE", `${ADMIN}/announcements/${id}`));

/** A saved picture (drafts' too), as a blob URL; the caller revokes it. */
export const fetchAnnouncementImage = async (id: number): Promise<string> => {
  const load = (): Promise<Response> => {
    const token = getAuthToken();
    return fetch(apiUrl(`${ADMIN}/announcements/images/${id}`), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  };
  let response = await load();
  if (response.status === 404 && adoptNewerSignIn()) response = await load();
  if (!response.ok) throw new Error(`The picture could not be loaded (${response.status}).`);
  return URL.createObjectURL(await response.blob());
};

/**
 * Moderation (server `services/admin/moderation.ts`): warn, pause chat
 * (mute), ban, and lifting a ban or pause; a player's log; chat reports.
 */
export type ModerationKind = "warn" | "mute" | "unmute" | "ban" | "unban";

/** The longest reason the server keeps (`MAX_MODERATION_REASON`). */
export const MAX_MODERATION_REASON = 300;

/** One step in a player's moderation log. */
export interface ModerationEntry {
  id: number;
  action: ModerationKind;
  reason: string;
  /** A ban's or mute's end; null for good (a ban) or no end (the rest). */
  until: string | null;
  by: number;
  byName: string | null;
  chatReportId: number | null;
  /** When the player closed the pop-up (warnings and mutes). */
  seenAt: string | null;
  at: string;
}

/** A player as the moderation view shows them. */
export interface PlayerModeration {
  userid: number;
  username: string;
  lastSeenAt: string | null;
  /** The Style the player's game last sent (`modern`/`classic`); null before beta 6 or on other clients. */
  look?: string | null;
  banned: boolean;
  /** Null while `banned`: for good. */
  banUntil: string | null;
  banReason: string | null;
  /** Only while the pause lasts. */
  muteUntil: string | null;
  /** A game team account: cannot be warned, paused or banned. */
  gameTeam: boolean;
  reportsAgainst: number;
  /** Their weekly quests' pace: Fighting and Resources multipliers (1 = normal); null before they had one. */
  questPace?: { fighting: number; resources: number } | null;
  /** Map Room 1 pairs split for good by the newcomer split (beta 12), newest first. Older servers send none. */
  splits?: PlayerSplit[];
  log: ModerationEntry[];
}

/** One Map Room 1 newcomer split, from the shown player's side. */
export interface PlayerSplit {
  /** The other player. */
  userid: number;
  username: string | null;
  /** "attacker": the shown player made the one-sided attacks; "newcomer": they took them. */
  side: "attacker" | "newcomer";
  attacks: number;
  attackerLevel: number;
  newcomerLevel: number;
  at: string;
}

/** One chat report, newest first in the list. */
export interface ChatReportView {
  id: number;
  reporter: { userid: number; username: string | null };
  reported: { userid: number; username: string | null; banned: boolean; muted: boolean };
  channel: string;
  message: string;
  /** When the line was said (ms). */
  messageTs: number;
  /** The words match the chat server's own copy of the line. */
  verified: boolean;
  reportsAgainst: number;
  /** The steps taken from this report, oldest first. */
  actions: ModerationKind[];
  at: string;
}

/** What a moderation step sends: a reason, and a ban's days (null for good) or a mute's hours. */
export interface ModerationBody {
  reason?: string;
  days?: number | null;
  hours?: number;
  chatReportId?: number;
}

/** The chat panel's sign-in: the chat server, the owner's chat token and the rooms to join. */
export interface AdminChatSession {
  server: string;
  userId: number;
  token: string;
  rooms: { channel: string; label: string }[];
}

export const fetchChatReports = (
  before?: number,
): Promise<Envelope<{ reports: ChatReportView[]; nextBefore: number | null }>> =>
  adminGet(`${ADMIN}/chatreports`, { before, limit: 30 });

export const fetchPlayerModeration = (
  id: number,
): Promise<Envelope<{ player: PlayerModeration }>> => adminGet(`${ADMIN}/players/${id}/moderation`);

export const moderatePlayer = (
  id: number,
  kind: ModerationKind,
  body: ModerationBody,
): Promise<Envelope<{ player: PlayerModeration }>> =>
  adminPost(`${ADMIN}/players/${id}/${kind}`, { ...body });

/**
 * Automatic chat flags and the chat log (server
 * `services/admin/chatWatchAdmin.ts`): lines the word filter caught, one row
 * per player, with the player's own words.
 */
/** `filter`: the chat filter alone flagged it (a link or a watched word); its `tags` say why. */
export type FlagSeverity = "slur" | "swear" | "filter";

/** One flagged line. */
/** How a flagged word was written: as listed, or disguised. */
export type FlagRule = "word" | "disguised";

export interface FlagLine {
  id: number;
  channel: string;
  /** The player's own words. */
  message: string;
  /** What other players saw. */
  shown: string;
  words: string[];
  severity: FlagSeverity;
  /** `word`: a listed word as typed; `disguised`: spelled to get past the filter ("fvck", "f u c k"). */
  rule: FlagRule;
  at: string;
  /** When it was said (ms), as chat stamped it: a report of the same line has the same stamp. */
  ts: number;
  /** The chat filter's reasons (`newLink`, `invite`, `watched`, `hidden`); empty or absent for a word-filter flag. */
  tags?: string[];
  /** Nobody but the player saw the line. */
  hidden?: boolean;
}

/** A flagged player: open flags counted, newest lines first. */
export interface FlaggedPlayer {
  userid: number;
  username: string | null;
  banned: boolean;
  muted: boolean;
  count: number;
  slurs: number;
  /** Dismissing up to this id leaves any flag that came in since. */
  lastId: number;
  latestAt: string;
  lines: FlagLine[];
}

export type FlagSort = "latest" | "serious";

export const fetchChatFlags = (
  options: {
    sort?: FlagSort;
    slursOnly?: boolean;
    userid?: number;
    offset?: number | undefined;
    /** Lines per player (default 3, at most 50): a player record asks for them all. */
    lines?: number;
  } = {},
): Promise<Envelope<{ players: FlaggedPlayer[]; nextOffset: number | null }>> =>
  adminGet(`${ADMIN}/chatflags`, {
    sort: options.sort,
    slurs: options.slursOnly ? "1" : undefined,
    userid: options.userid,
    offset: options.offset,
    limit: 30,
    lines: options.lines,
  });

export const dismissChatFlags = (userid: number, upTo: number): Promise<Envelope<{ dismissed: number }>> =>
  adminPost(`${ADMIN}/chatflags/${userid}/dismiss`, { upTo });

/** One line of the chat log. */
export interface ChatLogEntry {
  id: number;
  userid: number;
  username: string | null;
  channel: string;
  message: string;
  shown: string;
  flagged: FlagSeverity | null;
  at: string;
}

export interface ChatLogQuery {
  userid?: number;
  /** A player's whole name, any case. */
  player?: string;
  /** Words in the line. */
  q?: string;
  channel?: string;
  /** Lines said at or before this time (ms). */
  until?: number;
  flagged?: boolean;
  before?: number | undefined;
}

export const fetchChatLog = (
  query: ChatLogQuery,
): Promise<Envelope<{ lines: ChatLogEntry[]; nextBefore: number | null }>> =>
  adminGet(`${ADMIN}/chatlog`, {
    userid: query.userid,
    player: query.player,
    q: query.q,
    channel: query.channel,
    until: query.until,
    flagged: query.flagged ? "1" : undefined,
    before: query.before,
    limit: 30,
  });

export const fetchChatSession = (): Promise<Envelope<AdminChatSession>> =>
  adminPost(`${ADMIN}/chat/session`, {});

/**
 * Chat report cases (server `services/admin/chatCases.ts`): every report of
 * the same line, and every reported line of a player not yet acted on, as one
 * case, with a text copy of the room around each line.
 */
export type CaseStatus = "open" | "actioned" | "dismissed";
/** `ban`: closed by a ban from the inbox or the player panel. */
export type CaseOutcome = "warn" | "mute" | "ban" | "dismiss";

export interface SnapshotLine {
  userid: number;
  name: string | null;
  text: string;
  /** When it was said (ms). */
  at: number;
  reported?: true;
  flagged?: FlagSeverity;
}

/** `log`: the players' own words; `room`: as players saw them (starred out); `none`: no copy. */
export interface CaseSnapshot {
  source: "log" | "room" | "none";
  lines: SnapshotLine[];
}

export interface CaseMessage {
  id: number;
  channel: string;
  message: string;
  ts: number;
  verified: boolean;
  reporters: number[];
  snapshot: CaseSnapshot;
}

export interface CaseReporter {
  userid: number;
  username: string | null;
  at: string;
  first: boolean;
  late: boolean;
  award: { amount: number; at: string } | null;
}

export interface CaseHistory {
  cases: number;
  flags: number;
  warnings: number;
  mutes: number;
  bans: number;
}

export interface ChatCaseView {
  id: number;
  status: CaseStatus;
  reported: { userid: number; username: string | null; banned: boolean; muted: boolean; gameTeam: boolean };
  messages: CaseMessage[];
  reporters: CaseReporter[];
  reports: number;
  firstReportAt: string;
  lastReportAt: string;
  history: CaseHistory;
  suggest: { action: "warn" | "mute"; hours: number | null };
  closed: {
    outcome: CaseOutcome;
    hours: number | null;
    note: string | null;
    by: number;
    byName: string | null;
    at: string;
  } | null;
}

export interface CaseList {
  cases: ChatCaseView[];
  nextOffset: number | null;
  /** Open cases in all. */
  open: number;
  /** The Shiny offered each reporter, and the first one. */
  award: { each: number; first: number };
}

export type CaseActionBody =
  | { action: "warn"; reason: string }
  | { action: "mute"; reason: string; hours: number }
  | { action: "dismiss"; note?: string };

export const fetchChatCases = (status: "open" | "closed", offset?: number): Promise<Envelope<CaseList>> =>
  adminGet(`${ADMIN}/chatcases`, { status, offset, limit: 30 });

export const actOnCase = (id: number, body: CaseActionBody): Promise<Envelope<{ case: ChatCaseView }>> =>
  adminPost(`${ADMIN}/chatcases/${id}/act`, { ...body });

export const fetchChatCase = (id: number): Promise<Envelope<{ case: ChatCaseView; award: CaseList["award"] }>> =>
  adminGet(`${ADMIN}/chatcases/${id}`);

/**
 * The moderation inbox (server `services/admin/moderationInbox.ts`): one row
 * per player with open items from every source (their open chat case and
 * word-filter lines); one step closes them all.
 */
export type InboxSource = "all" | "reports" | "filter";

export interface InboxPlayer {
  userid: number;
  username: string | null;
  banned: boolean;
  muted: boolean;
  gameTeam: boolean;
  /** Their open chat case, or null. */
  caseId: number | null;
  /** Chat lines other players reported, in the open case. */
  reportedMessages: number;
  /** Reports of those lines (one per reporter per line). */
  reports: number;
  uniqueReporters: number;
  /** Open lines caught by the word filter (some may be reported lines too). */
  filterLines: number;
  /** Of those, lines players reported too: already one of `reportedMessages`, never counted twice. */
  alsoReported: number;
  /** Lines only the word filter caught. */
  filterOnlyLines: number;
  /** Different lines open against them, each counted once. */
  messages: number;
  slurs: number;
  /** The newest open word-filter line: acting closes up to it. */
  flagsUpTo: number | null;
  /** Earlier warnings, chat pauses and bans. */
  previousActions: number;
  lastAction: { action: ModerationKind; at: string } | null;
  oldestAt: string;
  latestAt: string;
  preview: { text: string; source: "report" | "filter" } | null;
  suggest: { action: "warn" | "mute"; hours: number | null };
}

export interface InboxList {
  players: InboxPlayer[];
  nextOffset: number | null;
  /** Players; each in one list (Player reports if anyone reported them, else Word filter): reports + filter = all. */
  counts: { all: number; reports: number; filter: number };
}

export const fetchInbox = (
  options: { source?: InboxSource; userid?: number; offset?: number | undefined } = {},
): Promise<Envelope<InboxList>> =>
  adminGet(`${ADMIN}/inbox`, { source: options.source, userid: options.userid, offset: options.offset, limit: 30 });

export type InboxActionBody =
  | { action: "warn"; reason: string }
  | { action: "mute"; reason: string; hours: number }
  | { action: "ban"; reason: string; days: number | null }
  | { action: "dismiss"; note?: string };

/** What closing a player's items did. */
export interface ClosedItems {
  caseId: number | null;
  reports: number;
  filterLines: number;
  /** Word-filter lines that were not reported lines (the rest were counted with the reports). */
  filterOnlyLines: number;
}

/** One decision in the Closed list (server `listClosed`). */
export interface ClosedDecision {
  userid: number;
  username: string | null;
  closedAt: string;
  closedBy: number | null;
  closedByName: string | null;
  caseId: number | null;
  outcome: CaseOutcome;
  hours: number | null;
  note: string | null;
  messages: number;
  reportedMessages: number;
  reports: number;
  uniqueReporters: number;
  alsoReported: number;
  filterOnlyLines: number;
  preview: { text: string; source: "report" | "filter" } | null;
  flagLines: FlagLine[];
}

export interface ClosedList {
  decisions: ClosedDecision[];
  nextOffset: number | null;
  /** Decisions in the last 30 days. */
  count: number;
}

export const fetchClosed = (options: { userid?: number; offset?: number | undefined } = {}): Promise<Envelope<ClosedList>> =>
  adminGet(`${ADMIN}/inbox/closed`, { userid: options.userid, offset: options.offset, limit: 30 });

export const actOnInboxPlayer = (
  userid: number,
  body: InboxActionBody,
  seen: { caseId: number | null; reports: number; flagsUpTo: number | null },
): Promise<Envelope<{ closed: ClosedItems; player: InboxPlayer | null }>> =>
  adminPost(`${ADMIN}/inbox/${userid}/act`, { ...body, ...seen });

export type AwardFailure = "notReporter" | "noPlayer" | "noMainYard";

export const awardCaseReporters = (
  id: number,
  awards: { userid: number; amount: number }[],
): Promise<
  Envelope<{
    case: ChatCaseView;
    given: { userid: number; amount: number }[];
    already: number[];
    failed: { userid: number; reason: AwardFailure }[];
  }>
> => adminPost(`${ADMIN}/chatcases/${id}/award`, { awards });

/** Profile photo reports (server `services/admin/photoReports.ts`): one case per player. */
export interface PhotoReporterView {
  userid: number;
  username: string | null;
  at: string;
  /** Which upload they reported: older than the photo shown means it was replaced since. */
  version: number;
}

export type PhotoAction = "keep" | "remove" | "block" | "unblock";
export type PhotoOutcome = "kept" | "removed" | "blocked" | "replaced";

export interface PhotoCaseView {
  userid: number;
  username: string | null;
  banned: boolean;
  /** The photo now, as a data URL, hidden or not; null when there is none. */
  photo: string | null;
  photoVersion: number;
  hidden: boolean;
  blocked: boolean;
  /** The owner kept this upload before. */
  kept: boolean;
  reporters: PhotoReporterView[];
  firstReportAt: string | null;
  lastReportAt: string | null;
  closed: { outcome: PhotoOutcome; at: string; by: number | null; byName: string | null } | null;
}

export interface PhotoCaseList {
  cases: PhotoCaseView[];
  /** Players with open reports, in all. */
  open: number;
  nextOffset: number | null;
  /** Reports from this many players hide a photo. */
  hideAt: number;
}

export const fetchPhotoCases = (status: "open" | "closed", offset?: number): Promise<Envelope<PhotoCaseList>> =>
  adminGet(`${ADMIN}/photoreports`, { status, offset, limit: 30 });

export const actOnPhoto = (userid: number, action: PhotoAction): Promise<Envelope<{ case: PhotoCaseView }>> =>
  adminPost(`${ADMIN}/photoreports/${userid}/act`, { action });

/* ── Maintenance switch (`server/src/controllers/admin/maintenance.ts`) ── */

export interface MaintenancePanelView {
  /** Server clock (ms) when answered. */
  now: number;
  on: boolean;
  message: string;
  /** ms; null for none. */
  backAt: number | null;
  startedAt: number | null;
  cutoffAt: number | null;
  /** Until players are signed out; 0 once they are (or when off). */
  remainingMs: number;
  cutOff: boolean;
  updatedAt: string | null;
  updatedBy: number | null;
  limits: { minutes: number[]; defaultMinutes: number; defaultMessage: string; messageMax: number };
}

export type MaintenanceChange =
  | { action: "on"; message?: string; backAt?: string | null; minutes?: number }
  | { action: "off" };

export const fetchMaintenancePanel = (): Promise<Envelope<MaintenancePanelView>> => adminGet(`${ADMIN}/maintenance`);

export const changeMaintenance = (change: MaintenanceChange): Promise<Envelope<MaintenancePanelView>> =>
  adminPost(`${ADMIN}/maintenance`, change as unknown as JsonBody);

/**
 * Chat moderators (server `services/admin/chatModerators.ts`): players whose
 * chat lines show a blue [Mod] badge. Nothing more: no dashboard, no powers.
 */
export interface ModeratorView {
  userid: number;
  username: string;
  addedBy: number;
  addedByName: string | null;
  addedAt: string;
}

export const fetchModerators = (): Promise<Envelope<{ moderators: ModeratorView[] }>> =>
  adminGet(`${ADMIN}/moderators`);

/** Adds a player by name or account number (`2503` or `#2503`). */
export const addModerator = (player: string): Promise<Envelope<{ moderator: ModeratorView }>> =>
  adminPost(`${ADMIN}/moderators`, { player });

export const removeModerator = (userid: number): Promise<Envelope<{ removed: number }>> =>
  adminPost(`${ADMIN}/moderators/${userid}/remove`, {});

/**
 * The chat filter's watched words (owner, 24 Nov 2026; server
 * `services/chat/watchWords.ts`): `always` anywhere, `near` (FB, Facebook)
 * only next to a `context` word. `hits`: lines with the word in the last
 * `days` days (null for context words, which are never counted alone).
 */
export type WatchKind = "always" | "near" | "context";

export interface WatchWordView {
  id: number;
  word: string;
  kind: WatchKind;
  hits: number | null;
}

export const fetchWatchWords = (): Promise<Envelope<{ words: WatchWordView[]; days: number }>> => adminGet(`${ADMIN}/watchwords`);

export const addWatchWord = (word: string, kind: WatchKind): Promise<Envelope<{ word: WatchWordView }>> =>
  adminPost(`${ADMIN}/watchwords`, { word, kind });

export const removeWatchWord = (id: number): Promise<Envelope<{ removed: number }>> => adminPost(`${ADMIN}/watchwords/${id}/remove`, {});

/**
 * Moderators' bans and mutes (owner, 24 Nov 2026; server
 * `services/admin/modSteps.ts`), newest first, with what became of each.
 * Undo and Make permanent are the player steps (`moderatePlayer`).
 */
export type ModStepState = "on" | "ended" | "undone" | "permanent" | "replaced";

export interface ModStepView {
  id: number;
  userid: number;
  username: string | null;
  moderatorId: number;
  moderatorName: string | null;
  kind: "ban" | "mute";
  reason: string;
  /** A ban's days or a mute's hours. */
  length: number;
  until: string | null;
  at: string;
  state: ModStepState;
  laterByName: string | null;
  laterAt: string | null;
}

export const fetchModSteps = (
  offset = 0,
): Promise<Envelope<{ steps: ModStepView[]; nextOffset: number | null }>> =>
  adminGet(`${ADMIN}/modsteps`, { offset: offset || undefined });

/**
 * Moderator mail (owner, beta 7; server `services/mail/modMail.ts`): every
 * conversation a moderator is in, both sides, kept even when the players
 * delete the thread. Admin only; moderators never see it.
 */
export type ModMailSender = "moderator" | "player";

/** One conversation in the list. */
export interface ModConversationSummary {
  threadid: number;
  /** Named as in the newest message. */
  moderatorId: number;
  moderatorName: string;
  playerId: number;
  playerName: string;
  messages: number;
  fromModerator: number;
  startedAt: string;
  lastAt: string;
  /** The newest message, for the preview. */
  lastSender: ModMailSender;
  lastSubject: string;
  lastMessage: string;
  lastType: string;
  lastId: number;
}

/** One message of a conversation. */
export interface ModConversationMessage {
  id: number;
  sentAt: string;
  sender: ModMailSender;
  senderId: number;
  /** The name when it was sent. */
  senderName: string;
  newThread: boolean;
  messagetype: string;
  /** What the other side got (after the word filter). */
  subject: string;
  message: string;
  /** What the writer typed, when the word filter changed it. */
  written: string | null;
}

/** One conversation whole, oldest first. */
export interface ModConversation {
  threadid: number;
  moderatorId: number;
  moderatorName: string;
  playerId: number;
  playerName: string;
  messages: ModConversationMessage[];
  /** Too long for one answer: the newest messages are left out. */
  cut: boolean;
}

export interface ModMailSearch {
  /** A name (part of one) or account number. */
  moderator?: string | undefined;
  /** The player side. */
  recipient?: string | undefined;
  /** The previous page's `next`. */
  before?: number | undefined;
}

export const fetchModConversations = (
  search: ModMailSearch = {},
): Promise<Envelope<{ conversations: ModConversationSummary[]; next: number | null }>> =>
  adminGet(`${ADMIN}/modmail`, {
    moderator: search.moderator || undefined,
    recipient: search.recipient || undefined,
    before: search.before,
  });

export const fetchModConversation = (threadid: number): Promise<Envelope<{ conversation: ModConversation }>> =>
  adminGet(`${ADMIN}/modmail/${threadid}`);

/**
 * The server fund (server `controllers/serverFund/routes.ts`, owner 15 Dec
 * 2026): this month's donations and the monthly server cost; the game's
 * Notice Board shows them on its News tab. The owner types the cost, and the
 * donations too unless the server has the keys to read them from Patreon and
 * Stripe by itself (25 Dec 2026, `auto`).
 */
export interface ServerFundStored {
  goal: number;
  donated: number;
  /** "YYYY-MM" (Philippine time) the donations were typed for; null if never. */
  month: string | null;
  /** The owner's choice once there are keys; absent = automatic. */
  mode?: "auto" | "typed";
  /** Added by hand to the automatic donations of `extraMonth`. */
  extra?: number;
  extraMonth?: string;
}

/** Money the automatic total leaves out, for the owner to add by hand. */
export interface ServerFundSkipped {
  why: "currency" | "partRefund" | "refundPending" | "upgrade" | "noRate" | "noCents";
  currency: string;
  cents: number;
  count: number;
}

/** Payments in another currency that the total includes, and what they came to in US dollars. */
export interface ServerFundConverted {
  currency: string;
  cents: number;
  dollars: number;
  count: number;
}

/** One place donations are read from. Totals only: no donor details reach the dashboard. */
export interface ServerFundSource {
  id: "patreon" | "stripe";
  /** "off": no keys; "wrong": keys missing or not usable (`problem` says which setting). */
  state: "off" | "wrong" | "ready";
  /** This month's last good total, US dollars; null before the first. */
  total: { amount: number; gross: number; payments: number; skipped: ServerFundSkipped[]; converted?: ServerFundConverted[] } | null;
  readAt: string | null;
  problem: string | null;
  problemAt: string | null;
}

export interface ServerFundPanelView {
  stored: ServerFundStored;
  /** This month, "YYYY-MM", Philippine time. */
  month: string;
  /** What players see now; null while no monthly cost is set (no card). */
  fund: { goal: number; donated: number; month: string } | null;
  /** The automatic donations; null when the server has no keys for them (all typed by hand). */
  auto: { keepShare: number; sources: ServerFundSource[] } | null;
  updatedAt: string | null;
  updatedBy: number | null;
  max: number;
}

export const fetchServerFundPanel = (): Promise<Envelope<ServerFundPanelView>> => adminGet(`${ADMIN}/server-fund`);

export type ServerFundChange =
  | { goal: number; mode?: "typed"; donated: number }
  | { goal: number; mode: "auto"; extra: number };

export const changeServerFund = (change: ServerFundChange): Promise<Envelope<ServerFundPanelView>> =>
  adminPost(`${ADMIN}/server-fund`, change as unknown as JsonBody);
