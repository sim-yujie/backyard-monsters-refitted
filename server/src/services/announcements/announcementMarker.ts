import { createHash } from "node:crypto";
import type { EntityManager } from "@mikro-orm/postgresql";

/** Shared publication metadata: no player or announcement bodies kept here. */
interface Publication {
  id: number | string;
  updated_at: Date | string;
  shown_from: Date | string;
  starts_at: Date | string | null;
  ends_at: Date | string | null;
}

const REFRESH_MS = 15_000;
let revision = 0;
let cached: Publication[] | undefined;
let expires = 0;
let reading: Promise<Publication[] | undefined> | undefined;

/** Called after a dashboard write commits, so the next yard visit sees it. */
export const invalidateAnnouncementMarker = (): void => {
  revision += 1;
  cached = undefined;
  expires = 0;
  reading = undefined;
};

/**
 * The list has no level or age filter. Dates are checked on each load, even between
 * metadata reads, so a scheduled start or end changes the marker on that visit.
 * Failure leaves the field out: clients use the existing list route instead.
 */
export const announcementMarker = async (em: EntityManager, now: Date): Promise<string | undefined> => {
  const version = revision;
  if (now.getTime() >= expires) {
    reading ??= Promise.resolve().then(() => em.execute<Publication[]>(
      `SELECT id, updated_at, coalesce(starts_at, published_at, created_at) AS shown_from, starts_at, ends_at
         FROM bym.announcement WHERE status = 'published'`,
    )).catch(() => undefined);
    const pending = reading;
    const rows = await pending;
    if (version !== revision) return undefined;
    cached = rows;
    expires = now.getTime() + REFRESH_MS;
    if (reading === pending) reading = undefined;
  }
  if (!cached) return undefined;
  const current = cached.filter((row) =>
    (row.starts_at === null || new Date(row.starts_at) <= now) &&
    (row.ends_at === null || new Date(row.ends_at) > now));
  // Include order and revisions, as well as membership: editing a gift or body refreshes it too.
  current.sort((a, b) => new Date(b.shown_from).getTime() - new Date(a.shown_from).getTime() || Number(b.id) - Number(a.id));
  const content = JSON.stringify(current.map((row) => [String(row.id), new Date(row.updated_at).toISOString()]));
  // Only row content determines the marker, with a fixed size across processes and restarts.
  return createHash("sha256").update(content).digest("hex");
};
