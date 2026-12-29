import type { EntityManager } from "@mikro-orm/postgresql";

import { DESK_NOTICE } from "../cases/notice.js";

/**
 * The service account's own row (`bym.service_account`) and its log.
 *
 * **The switch.** `off` blocks the questions about bug reports and the limited
 * key, `suggest` lets Claude suggest and the key read, `on` lets the key write
 * too. Claude never acts by itself, whatever the switch says. Everything the account
 * does reads the switch inside its own transaction and holds it
 * ({@link holdMode}) until it is done, so once the owner's change is saved
 * nothing more can happen under the old setting.
 */

export const MODES = ["off", "suggest", "on"] as const;
export type Mode = (typeof MODES)[number];

export const isMode = (value: unknown): value is Mode => typeof value === "string" && (MODES as readonly string[]).includes(value);

/**
 * Who the service account is in the ticket history (`bug_report_change.changed_by`)
 * and the maintenance setting: like `SUPPORT_SENDER` (-1) not a player, and
 * distinct from the owner. Players still see "The game team".
 */
export const SERVICE_ACCOUNT_ID = -2;

export interface AccountRow {
  readonly mode: Mode;
  readonly modeChangedAt: string | null;
  readonly firstOnAt: string | null;
  readonly lastRunAt: string | null;
  readonly lastRunResult: string;
  readonly keyLastUsedAt: string | null;
  readonly maintenanceStartedAt: number | null;
}

interface RawRow {
  mode: string;
  mode_changed_at: Date | string | null;
  first_on_at: Date | string | null;
  last_run_at: Date | string | null;
  last_run_result: string;
  key_last_used_at: Date | string | null;
  maintenance_started_at: string | number | null;
}

const iso = (raw: Date | string | null): string | null => (raw === null ? null : new Date(raw).toISOString());

const OFF: AccountRow = {
  mode: "off",
  modeChangedAt: null,
  firstOnAt: null,
  lastRunAt: null,
  lastRunResult: "",
  keyLastUsedAt: null,
  maintenanceStartedAt: null,
};

/** The row; `lock` holds it until the transaction ends (`SHARE`: the switch cannot move, `UPDATE`: nobody else either). A missing row reads as off. */
export const readAccount = async (em: EntityManager, lock: "" | "SHARE" | "UPDATE" = ""): Promise<AccountRow> => {
  const [row] = await em.execute<RawRow[]>(
    `SELECT mode, mode_changed_at, first_on_at, last_run_at, last_run_result, key_last_used_at, maintenance_started_at
       FROM bym.service_account ${lock ? `FOR ${lock}` : ""}`
  );
  if (!row || !isMode(row.mode)) return OFF;
  return {
    mode: row.mode,
    modeChangedAt: iso(row.mode_changed_at),
    firstOnAt: iso(row.first_on_at),
    lastRunAt: iso(row.last_run_at),
    lastRunResult: row.last_run_result,
    keyLastUsedAt: iso(row.key_last_used_at),
    maintenanceStartedAt: row.maintenance_started_at === null ? null : Number(row.maintenance_started_at),
  };
};

/** The switch, held as it is until the transaction ends. */
export const holdMode = async (tx: EntityManager): Promise<Mode> => (await readAccount(tx, "SHARE")).mode;

/** `check`: Claude's suggestion for a report (`cases/asker.ts`); `key`: a command sent with the limited key; `owner`: the dashboard. */
export type Actor = "check" | "key" | "owner";

/** Adds a line to the dashboard's log. `summary` is plain words and never quotes a player. */
export const logAction = async (
  em: EntityManager,
  entry: { actor: Actor; action: string; reportId?: number | null; summary: string; now: number }
): Promise<void> => {
  await em.execute(
    `INSERT INTO bym.service_account_log (at, actor, action, bug_report_id, summary) VALUES (?, ?, ?, ?, ?)`,
    [new Date(entry.now), entry.actor, entry.action, entry.reportId ?? null, entry.summary]
  );
};

const MODE_WORDS: Readonly<Record<Mode, string>> = {
  off: "You switched the service account off.",
  suggest: "You switched the service account to suggest only.",
  on: "You switched the service account on.",
};

/** The owner's press on the dashboard. The first switch away from off fixes which reports are new enough. */
export const setMode = (em: EntityManager, mode: Mode, now: number): Promise<void> =>
  em.transactional(async (tx) => {
    const current = await readAccount(tx, "UPDATE");
    if (current.mode === mode) return;
    await tx.execute(
      `INSERT INTO bym.service_account (id, mode, mode_changed_at, first_on_at) VALUES (true, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET mode = EXCLUDED.mode, mode_changed_at = EXCLUDED.mode_changed_at,
         first_on_at = COALESCE(service_account.first_on_at, EXCLUDED.first_on_at)`,
      [mode, new Date(now), mode === "off" ? null : new Date(now)]
    );
    await logAction(tx, { actor: "owner", action: "mode", summary: MODE_WORDS[mode], now });
    // Wakes the case helper on every server, and the open dashboards.
    await tx.execute(DESK_NOTICE, ["reports"]);
  });

export const touchKey = async (em: EntityManager, now: number): Promise<void> => {
  await em.execute(`UPDATE bym.service_account SET key_last_used_at = ?`, [new Date(now)]);
};
