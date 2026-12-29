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

export type ReportDetail = BugReportDetail & { discord?: (NonNullable<BugReportDetail["discord"]> & { player?: KnownPlayer | null }) | null };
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
