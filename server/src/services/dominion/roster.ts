import type { EntityManager } from "@mikro-orm/postgresql";

import { isSwitchOn } from "../../config/envValues.js";
import { announceStart } from "./alerts.js";
import { drawWorlds } from "./draw.js";
import { dominionEndsAt, dominionPhase, type DominionPhase } from "./rules.js";
import { localServer, registrationOpen, type RegistrationMode } from "./season.js";
export { dominionStart } from "./season.js";

export interface DominionView extends DominionPhase {
  startsAt: number;
  endsAt: number;
  registered: boolean;
  /** Before the start: whether new players may still register. */
  registrationOpen: boolean;
  practice?: boolean;
  unplayed?: boolean;
  world: number | null;
  players: { alias: string; you: boolean; username?: string }[];
}

/** Private practice against bots, with its time controls, is for local test servers only. */
export function dominionPracticeBots(env: Record<string, string | undefined> = process.env): boolean {
  return localServer(env) && isSwitchOn(env.DOMINION_PRACTICE_BOTS);
}

const emptyView = (startsAt: number, phase: DominionPhase, registered: boolean, open = false): DominionView => ({
  startsAt, endsAt: dominionEndsAt(startsAt), ...phase, registered, registrationOpen: open, world: null, players: [],
  ...(dominionPracticeBots() && { practice: true }),
});

/** Register only the authenticated account. A stale tab cannot enrol it in a different season. */
export async function registerDominion(
  em: EntityManager, userid: number, startsAt: number | null, requestedStart: number, now: number,
  registration: RegistrationMode = "auto",
  /** Checks the season again inside the transaction, against a date change from the dashboard. */
  confirm: (tx: EntityManager) => Promise<boolean> = async () => true,
): Promise<DominionView | null> {
  if (startsAt === null || startsAt !== requestedStart || !registrationOpen({ startsAt, registration }, now)) return null;
  const phase: DominionPhase = { phase: "registration", nextAt: startsAt };
  return em.transactional(async (tx) => {
    if (!(await confirm(tx))) return null;
    await tx.execute("INSERT INTO bym.dominion_season (starts_at) VALUES (?) ON CONFLICT DO NOTHING", [startsAt]);
    // Hold a shared lock until registration commits. The draw must see this entry or close registration first.
    const [season] = await tx.execute<{ drawn: boolean }[]>(
      "SELECT drawn FROM bym.dominion_season WHERE starts_at = ? FOR SHARE", [startsAt]
    );
    if (!season || season.drawn) return null;
    await tx.execute("INSERT INTO bym.dominion_entry (starts_at, userid) VALUES (?, ?) ON CONFLICT DO NOTHING", [startsAt, userid]);
    return emptyView(startsAt, phase, true, true);
  });
}

// Merge overlapping verified identities and confirmed moderation groups, including
// A linked to B manually and B linked to C by their verified Discord account.
// The draw only receives a season-local component number, never the identifiers.
export function linkedEntrants(rows: { entryId: number; groupKey: string | null; verifiedId: string | null }[]) {
  const parents = new Map<string, string>();
  const root = (key: string) => {
    let cursor = key;
    while (parents.has(cursor)) cursor = parents.get(cursor)!;
    if (key !== cursor) parents.set(key, cursor);
    return cursor;
  };
  const keys = rows.map(({ groupKey, verifiedId }) => {
    const a = groupKey ? "group:" + groupKey : null;
    const b = verifiedId ? "verified:" + verifiedId : null;
    if (a && b && root(a) !== root(b)) parents.set(root(a), root(b));
    return a ?? b;
  });
  const groups = new Map<string, number>();
  return rows.map(({ entryId }, i) => {
    const key = keys[i];
    if (!key) return { entryId, groupKey: null };
    const id = root(key);
    if (!groups.has(id)) groups.set(id, groups.size);
    return { entryId, groupKey: String(groups.get(id)) };
  });
}

/** The first player opening the event draws the entire season once, even across multiple server processes. */
export async function ensureDraw(em: EntityManager, startsAt: number): Promise<void> {
  const drawn = await em.transactional(async (tx) => {
    const claimed = await tx.execute(
      "UPDATE bym.dominion_season SET drawn = true WHERE starts_at = ? AND NOT drawn RETURNING starts_at", [startsAt]
    );
    if (!claimed.length) return false;
    // group_key is private, season-specific and set only for confirmed links. A network match alone is inconclusive.
    const entrants = await tx.execute<{ entryId: number; groupKey: string | null; verifiedId: string | null }[]>(`
      SELECT e.entry_id AS "entryId", e.group_key AS "groupKey",
        CASE WHEN u.discord_verified THEN NULLIF(TRIM(u.discord_id), '') END AS "verifiedId"
      FROM bym.dominion_entry e
      JOIN bym."user" u ON u.userid = e.userid
      WHERE e.starts_at = ? AND NOT u.banned
    `, [startsAt]);
    // Bots fill every empty seat, so each world starts with 16 rivals.
    const seats = drawWorlds(linkedEntrants(entrants), true);
    await tx.execute(`
      UPDATE bym.dominion_entry e SET world = s.world, alias = s.alias
      FROM jsonb_to_recordset(?::jsonb) AS s("entryId" integer, world integer, alias text)
      WHERE e.starts_at = ? AND e.entry_id = s."entryId"
    `, [JSON.stringify(seats), startsAt]);
    const bots = seats.filter(({ entryId }) => entryId === null);
    if (bots.length > 0) {
      await tx.execute(`
        INSERT INTO bym.dominion_entry (starts_at, world, alias)
        SELECT ?, s.world, s.alias FROM jsonb_to_recordset(?::jsonb) AS s(world integer, alias text)
      `, [startsAt, JSON.stringify(bots)]);
    }
    return true;
  });
  if (drawn) await announceStart(em, startsAt);
}

/**
 * No user-supplied lookup by world, alias or player. During play even the SQL projection
 * excludes names. Never spread a user, MR2 cell or database row into this response.
 */
export async function dominionView(
  em: EntityManager, userid: number, startsAt: number | null, now: number,
  registration: RegistrationMode = "auto",
): Promise<DominionView | null> {
  if (startsAt === null) return null;
  const open = registrationOpen({ startsAt, registration }, now);
  const scheduled = dominionPhase(startsAt, now);
  // Registration opened or closed by hand can move ahead of the usual seven days.
  const phase = scheduled ?? (now < startsAt && registration !== "auto" ? { phase: "registration" as const, nextAt: startsAt } : null);
  if (!phase) return null;
  const [entry] = await em.execute<{ world: number | null }[]>(
    "SELECT world FROM bym.dominion_entry WHERE starts_at = ? AND userid = ?", [startsAt, userid]
  );
  if (phase.phase === "registration") {
    return entry || open || scheduled ? emptyView(startsAt, phase, !!entry, open) : null;
  }
  // The season is closed to new players. They still see it running, with no world or roster.
  if (!entry) return phase.phase !== "results" || dominionPracticeBots() ? emptyView(startsAt, phase, false) : null;
  const reveal = phase.phase === "results";
  // Never retroactively publish the names of people whose world never ran.
  if (entry.world === null && !reveal) await ensureDraw(em, startsAt);
  const unplayed = reveal && entry.world !== null &&
    !await (await import("./shared.js")).finalizeForReveal(em, startsAt, entry.world, now);
  const rows = await em.execute<{ world: number; alias: string; you: boolean; username?: string }[]>(`
    SELECT e.world, e.alias, e.entry_id = me.entry_id AS you
      ${reveal ? ", CASE WHEN e.userid IS NULL THEN 'Bot' ELSE u.username END AS username" : ""}
    FROM bym.dominion_entry me
    JOIN bym.dominion_entry e ON e.starts_at = me.starts_at AND e.world = me.world
    LEFT JOIN bym."user" u ON u.userid = e.userid
    WHERE me.starts_at = ? AND me.userid = ? AND (e.userid IS NULL OR NOT u.banned)
    ORDER BY e.alias
  `, [startsAt, userid]);
  if (!rows.some((row) => row.you)) return null;
  return {
    ...emptyView(startsAt, phase, true),
    world: rows[0]!.world,
    ...(unplayed && { unplayed: true }),
    players: rows.map(({ alias, you, username }) => reveal ? { alias, you, username } : { alias, you }),
  };
}
