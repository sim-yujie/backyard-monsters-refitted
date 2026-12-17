/**
 * `HOLDERS_SQL` (`services/base/autoAttack/repeatMoves.ts`) as Postgres
 * answers it, over in-memory save rows, for the Repeat tests' stand-in
 * entity managers: the rows among the asked base ids whose `monsters` blob,
 * as JSON text, holds one of the quoted names. `saveuserid` is matched only
 * on rows that carry one.
 */
type Row = Record<string, unknown>;

export const isHoldersQuery = (sql: string): boolean => sql.includes("strpos(s.monsters::text");

export const repeatHoldersLike = (rows: readonly Row[], [ids, saveuserid, names]: readonly unknown[]): Row[] => {
  const asked = JSON.parse(String(ids)) as string[];
  const quoted = JSON.parse(String(names)) as string[];
  return rows
    .filter(
      (row) =>
        asked.includes(String(row.baseid)) &&
        (row.saveuserid === undefined || row.saveuserid === saveuserid) &&
        row.monsters != null &&
        quoted.some((name) => JSON.stringify(row.monsters).includes(name)),
    )
    .map(({ baseid, type, worldid }) => ({ baseid, type, worldid }));
};
