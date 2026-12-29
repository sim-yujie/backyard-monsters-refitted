import type { ApiEnvelope } from "@/api/types";
import type { WatchTicket } from "@/api/watchSocket";
import {
  adminGet,
  adminPost,
  type BugFilter,
  type BugReportDetail,
  type BugReportSummary,
  type Envelope,
  type PhotoCaseList,
  type ShinyAwardView,
  type TicketStatus,
} from "../admin/api";
import type { DiscordBotPanel, OtherTicket, TicketPage } from "../admin/discordBot";
import type { SuggestionStatus } from "../admin/discordWords";
import type { SuggestionFilter, SuggestionPage, SuggestionSort } from "../admin/suggestions";

/**
 * The new dashboard's own routes (server `controllers/admin/desk.ts`), and the
 * old ones asked in ways today's dashboard does not. Everything else it calls
 * is `admin/api.ts`.
 */

const ADMIN = "/api/:apiVersion/admin";

export interface KnownPlayer {
  userid: number;
  username: string;
}

export type CriticalReason = "lost_progress" | "cannot_play" | "cheat_bug" | "many_players";

export const REASON_WORDS: Readonly<Record<CriticalReason, string>> = {
  lost_progress: "lost progress or Shiny",
  cannot_play: "cannot sign in or play",
  cheat_bug: "a bug that can be used to cheat",
  many_players: "many players have the same problem",
};

export interface CriticalTicket {
  id: string;
  url: string;
  title: string;
  summary: string;
  openedAt: string | null;
  changedAt: string | null;
  gone: boolean;
  bugReportId: number | null;
  player: KnownPlayer | null;
  critical: { reason: CriticalReason | null } | null;
}

/** Whether a release may go (server `services/discordBot/critical.ts`). */
export interface ReleaseCheck {
  verdict: "clear" | "blocked" | "unknown";
  critical: CriticalTicket[];
  doubts: string[];
  unread: { id: string; url: string }[];
  changesAt: string | null;
}

export interface YardJob {
  type: number;
  level: number;
  kind: "build" | "upgrade" | "fortify";
  endsAt: string | null;
}

export interface PlayerPageView {
  userid: number;
  username: string;
  bot: boolean;
  gameTeam: boolean;
  joinedAt: string | null;
  lastSeenAt: string | null;
  look: string | null;
  country: string | null;
  alliance: string | null;
  discordTag: string | null;
  emailMasked: string;
  device: { device: string; browser: string; gameVersion: string; at: string } | null;
  visits: { day: string; played: boolean }[] | null;
  yard: {
    townHall: number;
    level: number;
    shiny: number;
    resources: { twigs: number; pebbles: number; putty: number; goo: number };
    buildings: number;
    damaged: number;
    jobs: YardJob[];
    savedAt: string | null;
    protectedUntil: string | null;
    mapRoom: number;
  } | null;
  errors: { message: string; place: string; lastSeen: string; gameVersion: string }[];
  shinyGiven: ShinyAwardView[];
}

export type ReportDetail = BugReportDetail & { discord?: (NonNullable<BugReportDetail["discord"]> & { player?: KnownPlayer | null; criticalId?: string | null; criticalReason?: CriticalReason | null }) | null };
export type Ticket = OtherTicket & { player?: KnownPlayer | null };

export const mintTicket = (): Promise<WatchTicket & ApiEnvelope> => adminPost(`${ADMIN}/live/ticket`, {});
export const fetchReleaseCheck = (): Promise<Envelope<{ check: ReleaseCheck }>> => adminGet(`${ADMIN}/release-check`);
export const fetchPlayerPage = (id: number): Promise<Envelope<{ player: PlayerPageView }>> => adminGet(`${ADMIN}/players/${id}/page`);
export const revealEmail = (id: number): Promise<Envelope<{ email: string }>> => adminPost(`${ADMIN}/players/${id}/email`, {});

export interface ReportQuery {
  filter: BugFilter | TicketStatus | "waiting";
  source?: "game" | "discord" | undefined;
  q?: string | undefined;
  userid?: number | undefined;
  before?: number | undefined;
}
export const fetchReports = (query: ReportQuery): Promise<Envelope<{ reports: BugReportSummary[]; nextBefore: number | null }>> =>
  adminGet(`${ADMIN}/bugreports`, { ...query, limit: 30 });

/** `peek`: reading again by itself; what the owner has not seen stays unread. */
export const fetchReport = (id: number, peek: boolean): Promise<Envelope<{ report: ReportDetail }>> =>
  adminGet(`${ADMIN}/bugreports/${id}`, peek ? { peek: 1 } : undefined);

export const fetchTickets = (query: {
  offset?: number | undefined;
  id?: string | undefined;
  state?: "open" | "closed" | undefined;
  q?: string | undefined;
  userid?: number | undefined;
}): Promise<Envelope<Omit<TicketPage, "tickets"> & { tickets: Ticket[] }>> => adminGet(`${ADMIN}/discordbot/tickets`, query);

export const fetchIdeas = (query: {
  filter: SuggestionFilter;
  sort: SuggestionSort;
  offset?: number | undefined;
  key?: string | undefined;
  q?: string | undefined;
}): Promise<Envelope<SuggestionPage>> => adminGet(`${ADMIN}/discordbot/suggestions`, query);
export const fetchBot = (): Promise<Envelope<{ bot: DiscordBotPanel }>> => adminGet(`${ADMIN}/discordbot`);
export const tagPost = (threadId: string, status: SuggestionStatus): Promise<ApiEnvelope> =>
  adminPost(`${ADMIN}/discordbot/suggestions/${threadId}/tag`, { status });
export const setApart = (threadId: string): Promise<ApiEnvelope> => adminPost(`${ADMIN}/discordbot/suggestions/${threadId}/apart`, {});

export const fetchPhotos = (query: { status: "open" | "closed"; offset?: number | undefined; userid?: number | undefined }): Promise<Envelope<PhotoCaseList>> =>
  adminGet(`${ADMIN}/photoreports`, { ...query, limit: query.userid ? 1 : 30 });

/* ── Repairs (server `controllers/admin/repairs.ts`) ────────────────── */

export type StuckFix = "restart" | "free" | "finish";
export interface StuckProblem {
  id: string;
  what: string;
  why: string;
  job: string | null;
  fixes: StuckFix[];
}
export interface YardLook {
  baseid: string | null;
  name: string;
  problems: StuckProblem[];
  jobs: { running: number; waiting: number; busy: number };
  workers: number;
}

export type ResourceKey = "r1" | "r2" | "r3" | "r4";
export type Repair =
  | { kind: "stuck"; baseid?: string; problem: string; fix: StuckFix }
  | ({ kind: "resources" } & Partial<Record<ResourceKey, number>>)
  | { kind: "monsters"; monsters: Record<string, number> }
  | { kind: "shiny"; amount: number }
  | { kind: "resetEmail" }
  | { kind: "changeEmail"; email: string }
  | { kind: "signOut" };

export interface RepairChange {
  label: string;
  before: string;
  after: string;
}
export interface RepairPreview {
  kind: Repair["kind"];
  title: string;
  yard: string | null;
  changes: RepairChange[];
  same: string;
  warnings: string[];
  message: string | null;
  seen: string;
}
export interface RepairRecord {
  id: number;
  userid: number;
  kind: Repair["kind"];
  yard: string | null;
  title: string;
  reason: string;
  message: string | null;
  changes: RepairChange[];
  bugReportId: number | null;
  ticketId: string | null;
  delivery: "waiting" | "sent" | "failed" | null;
  at: string;
}
interface Limit {
  once: number;
  day: number;
}
export interface RepairsView {
  yards: YardLook[];
  holds: {
    resources: { cap: number; held: Record<ResourceKey, number> };
    monsters: { id: string; name: string; housed: number; space: number }[];
    shiny: number;
  } | null;
  limits: { resource: Limit; shiny: Limit; monsterSpace: Limit };
  /** Given in the last 24 hours. */
  today: Record<ResourceKey | "space" | "shiny", number>;
  /** Whether account help is open for this player. */
  account: boolean;
  repairs: RepairRecord[];
}

export const fetchRepairs = (userid: number): Promise<Envelope<RepairsView>> => adminGet(`${ADMIN}/players/${userid}/repairs`);
export const previewRepair = (userid: number, repair: Repair): Promise<Envelope<{ preview: RepairPreview }>> => adminPost(`${ADMIN}/players/${userid}/repairs/preview`, { repair });
export const confirmRepair = (
  userid: number,
  body: { repair: Repair; seen: string; requestId: string; reason: string; message: string | null; reportId?: number; ticketId?: string; checked?: boolean },
): Promise<Envelope<{ repair: RepairRecord; already: boolean }>> => adminPost(`${ADMIN}/players/${userid}/repairs`, body);
export const fetchCaseRepairs = (query: { report: number } | { ticket: string }): Promise<Envelope<{ repairs: RepairRecord[] }>> => adminGet(`${ADMIN}/repairs`, query);

/* ── Cases that think along (server `controllers/admin/cases.ts`) ───── */

export interface ServerFact {
  id: string;
  label: string;
  value: string;
  source: string;
  at: string | null;
  /** An error as it was recorded, whole. */
  error?: { message: string; place: string; gameVersion: string; lastSeen: string | null };
}
export interface CaseSuggestion {
  state: "none" | "waiting" | "done" | "failed";
  /** Why there is no suggestion, in words. */
  why: string | null;
  askedAt: string | null;
  asksLeft: number;
  canAsk: boolean;
  /** `n`: the fact's number on the page; null when it is gone since. */
  cause: { text: string; sure: "likely" | "possible"; facts: { n: number | null; changed: boolean }[] } | null;
  check: string;
  repair: { kind: Repair["kind"]; baseid: string | null; problem: string | null; fix: StuckFix | null; words: string; why: string; state: "open" | "done" | "gone" } | null;
  /** `lock`: why it cannot go out unchanged. */
  draft: { text: string; english: string; language: string; lock: string | null } | null;
}
export interface GroupMember {
  key: string;
  page: string;
  userid: number | null;
  username: string | null;
  line: string;
  at: string;
  open: boolean;
  answered: boolean;
  by: "server" | "claude" | "owner";
  canWrite: boolean;
}
export type HandResult = "fix_ready" | "not_a_fault" | "need_info" | "other";
export interface CaseView {
  key: string;
  facts: ServerFact[];
  suggestion: CaseSuggestion;
  group: GroupMember[];
  players: number;
  many: boolean;
  maybe: { key: string; page: string; line: string }[];
  hand: { state: "with" | "back"; at: string; note: string; result: HandResult | null; words: string; backAt: string | null } | null;
  finding: string;
  critical: { state: "open" | "solved" | "not_critical"; reason: string | null; note: string } | null;
}
export interface CaseMark {
  key: string;
  hand: "with" | "back" | null;
  players: number;
  handed: { title: string; who: string | null; at: string } | null;
}
type CaseAnswer = Promise<Envelope<{ case: CaseView }>>;

export const fetchCase = (key: string): CaseAnswer => adminGet(`${ADMIN}/cases/${key}`);
export const fetchCaseMarks = (): Promise<Envelope<{ marks: CaseMark[] }>> => adminGet(`${ADMIN}/cases/marks`);
/** `what`: the press; each answers with the case as it is then. */
export const pressCase = (key: string, what: "ask" | "split" | "take-back" | "hand" | "join", body: { note?: string; other?: string } = {}): CaseAnswer => adminPost(`${ADMIN}/cases/${key}/${what}`, body);
export const replyToAll = (key: string, message: string, to: readonly number[]): Promise<Envelope<{ case: CaseView; sent: number[]; skipped: number[] }>> =>
  adminPost(`${ADMIN}/cases/${key}/reply-all`, { message, to });
export const setCritical = (key: string, state: "open" | "solved" | "not_critical", note: string, reason?: CriticalReason): Promise<ApiEnvelope> =>
  adminPost(`${ADMIN}/cases/${key}/critical`, { state, note, ...(reason ? { reason } : {}) });
