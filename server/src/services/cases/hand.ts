import type { EntityManager } from "@mikro-orm/postgresql";

import { MAX_HAND_NOTE } from "../../config/CaseConfig.js";
import { setFinding } from "../discordBot/critical.js";
import { cleaner } from "../discordBot/words.js";
import { keyOf, type CaseRef } from "./caseKey.js";
import type { CaseView } from "./view.js";
import { ensureCase } from "./repeats.js";
import { json, type HandResult } from "./store.js";

/**
 * "Hand to Claude": the owner gives a case to the lead for a code fix
 * (docs/design/new-dashboard.md "Hand to Claude"). The pack is the case's
 * facts as they are at that moment, without names, and goes with the case;
 * the lead reads it with the limited key (`controllers/service/cases.ts`).
 */

export interface HandPack {
  /** The player's words, cleaned; for a ticket its title and summary. */
  readonly words: string;
  readonly facts: readonly { readonly label: string; readonly value: string; readonly source: string; readonly at: string | null }[];
  readonly cause: { readonly text: string; readonly sure: string; readonly facts: readonly number[] } | null;
  readonly check: string;
  /** What Claude suggested and what was done, in words. */
  readonly repairs: readonly string[];
  /** The other cases about the same fault. */
  readonly alike: readonly string[];
  readonly players: number;
}

export const packOf = (view: CaseView, words: string, names: readonly string[]): HandPack => {
  const clean = cleaner(names);
  const suggestion = view.suggestion;
  return {
    words: clean(words).slice(0, 4000),
    facts: view.facts.map((fact) => ({ label: fact.label, value: view.plain.get(fact.id) ?? "", source: fact.source, at: fact.at })),
    cause: suggestion.cause && { text: suggestion.cause.text, sure: suggestion.cause.sure, facts: suggestion.cause.facts.flatMap(({ n }) => (n === null ? [] : [n])) },
    check: suggestion.check,
    repairs: suggestion.repair ? [`Suggested: ${suggestion.repair.plain} (${{ open: "not done", done: "done", gone: "does not apply any more" }[suggestion.repair.state]})`] : [],
    alike: view.group.map((member) => member.key),
    players: view.players,
  };
};

export type HandRefusal = "notFound" | "already" | "notHanded";

/** The owner's press. A new report counts as being worked on from here. */
export const handCase = (em: EntityManager, ref: CaseRef, note: string, pack: HandPack, by: number, now: number, setWorking: (tx: EntityManager, id: number, by: number) => Promise<unknown>): Promise<HandRefusal | null> =>
  em.transactional(async (tx) => {
    if (!(await ensureCase(tx, ref))) return "notFound";
    const rows = await tx.execute<unknown[]>(
      `UPDATE bym.desk_case SET hand_state = 'with', handed_at = ?, hand_note = ?, hand_facts = ?::jsonb, hand_result = '', hand_words = '', back_at = NULL
        WHERE case_key = ? AND hand_state IS DISTINCT FROM 'with' RETURNING case_key`,
      [new Date(now), note.slice(0, MAX_HAND_NOTE), JSON.stringify(pack), keyOf(ref)]
    );
    if (rows.length === 0) return "already";
    if (ref.kind === "report") await setWorking(tx, ref.id, by);
    return null;
  });

/** The owner takes it back, or puts away what came back: the pack is not kept. */
export const takeBack = async (em: EntityManager, ref: CaseRef): Promise<HandRefusal | null> => {
  const rows = await em.execute<unknown[]>(
    `UPDATE bym.desk_case SET hand_state = NULL, handed_at = NULL, hand_note = '', hand_facts = NULL, hand_result = '', hand_words = '', back_at = NULL
      WHERE case_key = ? AND hand_state IS NOT NULL RETURNING case_key`,
    [keyOf(ref)]
  );
  return rows.length ? null : "notHanded";
};

/* ── The lead's side ────────────────────────────────────────────────── */

export interface HandedCase {
  readonly key: string;
  readonly handedAt: string;
  readonly note: string;
  readonly pack: HandPack;
  readonly finding: string;
  readonly status: string;
}

const COLUMNS = `c.case_key, c.handed_at, c.hand_note, c.hand_facts, coalesce(nullif(c.finding, ''), t.finding, '') AS finding,
  coalesce(r.status, CASE WHEN t.closed_at IS NULL THEN 'open' ELSE 'closed' END) AS status`;
const FROM = `bym.desk_case c LEFT JOIN bym.bug_report r ON r.id = c.bug_report_id LEFT JOIN bym.discord_ticket t ON t.channel_id = c.ticket_id`;
const EMPTY: HandPack = { words: "", facts: [], cause: null, check: "", repairs: [], alike: [], players: 1 };

const handedOf = (row: Record<string, any>): HandedCase => ({
  key: row.case_key,
  handedAt: new Date(row.handed_at).toISOString(),
  note: row.hand_note,
  pack: json<HandPack>(row.hand_facts) ?? EMPTY,
  finding: row.finding,
  status: row.status,
});

/** Every case with the lead, longest waiting first. */
export const handedCases = async (em: EntityManager): Promise<HandedCase[]> =>
  (await em.execute<Record<string, any>[]>(`SELECT ${COLUMNS} FROM ${FROM} WHERE c.hand_state = 'with' ORDER BY c.handed_at LIMIT 100`)).map(handedOf);

/** One of them; only a case the owner handed over can be read. */
export const handedCase = async (em: EntityManager, ref: CaseRef): Promise<HandedCase | null> => {
  const [row] = await em.execute<Record<string, any>[]>(`SELECT ${COLUMNS} FROM ${FROM} WHERE c.case_key = ? AND c.hand_state = 'with'`, [keyOf(ref)]);
  return row ? handedOf(row) : null;
};

export const giveBackCase = async (tx: EntityManager, ref: CaseRef, result: HandResult, words: string, now: number): Promise<HandRefusal | null> => {
  const rows = await tx.execute<unknown[]>(
    `UPDATE bym.desk_case SET hand_state = 'back', hand_result = ?, hand_words = ?, back_at = ? WHERE case_key = ? AND hand_state = 'with' RETURNING case_key`,
    [result, words, new Date(now), keyOf(ref)]
  );
  return rows.length ? null : "notHanded";
};

/** The lead's facts and proposed fix on a report or a ticket; empty takes them off. */
export const putFinding = async (tx: EntityManager, ref: CaseRef, finding: string, now: number): Promise<"notFound" | null> => {
  if (ref.kind === "ticket") return (await setFinding(tx, ref.id, finding, now)) === null ? null : "notFound";
  if (!(await ensureCase(tx, ref))) return "notFound";
  await tx.execute(`UPDATE bym.desk_case SET finding = ?, finding_at = ? WHERE case_key = ?`, [finding, finding ? new Date(now) : null, keyOf(ref)]);
  return null;
};

