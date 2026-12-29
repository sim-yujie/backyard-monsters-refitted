import type { EntityManager } from "@mikro-orm/postgresql";

import { browserSummary } from "../admin/bugReportsAdmin.js";
import { keyOf, type CaseRef } from "./caseKey.js";

/** What a case is about, read once for its facts, its question to Claude and its repeats. */
export interface CaseSubject {
  readonly ref: CaseRef;
  readonly key: string;
  /** Null: sent signed out, or a ticket whose player is not known for certain. */
  readonly player: { readonly userid: number; readonly username: string; readonly bot: boolean } | null;
  /** The player's words; for a ticket the title and summary, which is all that is kept. */
  readonly words: string;
  /** Unix milliseconds: when the report was sent, or the ticket last had news. */
  readonly at: number;
  readonly open: boolean;
  /** "" when not known (a ticket). */
  readonly gameVersion: string;
  readonly screen: string;
  readonly device: string;
  readonly browser: string;
  readonly screenSize: string;
  /** What the player's game noted just before they sent the report. */
  readonly errors: readonly string[];
}

const list = (raw: unknown): string[] => {
  const value = typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
  return Array.isArray(value) ? value.filter((line): line is string => typeof line === "string") : [];
};

const PLAYER = `u.userid, u.username, EXISTS (SELECT 1 FROM bym.bot b WHERE b.userid = u.userid AND b.state <> 'seeded') AS bot`;
const playerOf = (row: Record<string, any>): CaseSubject["player"] =>
  row.userid === null ? null : { userid: Number(row.userid), username: row.username, bot: row.bot === true };

/** The dashboard opens a ticket that is a bug as its bug report; the case is the ticket's. */
export const caseOf = async (em: EntityManager, ref: CaseRef): Promise<CaseRef> => {
  if (ref.kind === "ticket") return ref;
  const [ticket] = await em.execute<{ channel_id: string }[]>(`SELECT channel_id FROM bym.discord_ticket WHERE bug_report_id = ?`, [ref.id]);
  return ticket ? { kind: "ticket", id: ticket.channel_id } : ref;
};

/** Where the dashboard shows a case: a ticket that is a bug has its bug report's page. */
export const pageOf = (key: string, bugReportId: string | number | null): string => (key.startsWith("ticket-") && bugReportId !== null ? `report-${bugReportId}` : key);

/** The case, or null when its report or ticket is gone. A Discord ticket's own bug report is not a case of its own. */
export const readSubject = async (em: EntityManager, ref: CaseRef): Promise<CaseSubject | null> => {
  if (ref.kind === "ticket") {
    const [row] = await em.execute<Record<string, any>[]>(
      `SELECT ${PLAYER}, t.title, t.summary, t.pictures, t.closed_at, coalesce(t.changed_at, t.opened_at) AS at
         FROM bym.discord_ticket t LEFT JOIN bym."user" u ON u.userid = t.player_userid WHERE t.channel_id = ?`,
      [ref.id]
    );
    if (!row) return null;
    return {
      ref,
      key: keyOf(ref),
      player: playerOf(row),
      words: [row.title, row.summary, row.pictures].filter(Boolean).join("\n"),
      at: new Date(row.at).getTime(),
      open: row.closed_at === null,
      gameVersion: "",
      screen: "",
      device: "",
      browser: "",
      screenSize: "",
      errors: [],
    };
  }
  const [row] = await em.execute<Record<string, any>[]>(
    `SELECT ${PLAYER}, r.message, r.created_at, r.status, r.game_version, r.screen, r.device, r.user_agent, r.screen_size, r.errors
       FROM bym.bug_report r LEFT JOIN bym."user" u ON u.userid = r.userid WHERE r.id = ? AND r.source = 'game'`,
    [ref.id]
  );
  if (!row) return null;
  return {
    ref,
    key: keyOf(ref),
    player: playerOf(row),
    words: row.message,
    at: new Date(row.created_at).getTime(),
    open: row.status === "new" || row.status === "working",
    gameVersion: row.game_version,
    screen: row.screen,
    device: row.device,
    browser: row.user_agent ? browserSummary(row.user_agent) : "",
    screenSize: row.screen_size,
    errors: list(row.errors),
  };
};
