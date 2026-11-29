import { beforeEach, expect, mock, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/postgresql";
import { announcementMarker, invalidateAnnouncementMarker } from "./announcementMarker.js";
import { createAnnouncement, updateAnnouncement, deleteAnnouncement, type AnnouncementInput } from "./announcements.js";

const start = new Date("2026-11-29T00:00:00Z");
const publication = (id = 1) => ({ id, updated_at: start, shown_from: start, starts_at: null as Date | null, ends_at: null as Date | null });
let rows: ReturnType<typeof publication>[];
let reads: number;
const execute = mock(async (sql: string) => {
  if (sql.includes("AS shown_from")) { reads++; return rows.map((row) => ({ ...row })); }
  if (sql.includes("SELECT a.shiny")) return [{ shiny: 0, glimmers: 0, claimed: false }];
  if (sql.includes("INSERT INTO bym.announcement ")) { rows.push(publication(2)); return [{ id: 2 }]; }
  if (sql.includes("UPDATE bym.announcement\n")) { rows[0]!.updated_at = new Date(start.getTime() + 1); return [{ id: 1 }]; }
  if (sql.includes("DELETE FROM bym.announcement WHERE")) { rows = []; return [{ id: 1 }]; }
  return [];
});
const em = { execute, transactional: async (run: (tx: unknown) => Promise<unknown>) => run(em) } as unknown as EntityManager;
const input: AnnouncementInput = { title: "News", body: "Hello", status: "published", startsAt: null, endsAt: null, images: [], shiny: 0, glimmers: 0 };
beforeEach(() => { invalidateAnnouncementMarker(); rows = [publication()]; reads = 0; });

test("shares one metadata read across simultaneous loads and reuses it for 15 seconds", async () => {
  const markers = await Promise.all(Array.from({ length: 100 }, () => announcementMarker(em, start)));
  expect(new Set(markers).size).toBe(1);
  expect(reads).toBe(1);
  expect(await announcementMarker(em, new Date(start.getTime() + 14_999))).toBe(markers[0]);
  expect(reads).toBe(1);
  await announcementMarker(em, new Date(start.getTime() + 15_000));
  expect(reads).toBe(2);
});

test("the same list has the same marker after invalidations and independent metadata reads", async () => {
  rows.push(publication(2));
  const before = await announcementMarker(em, start);
  invalidateAnnouncementMarker();
  invalidateAnnouncementMarker();
  rows.reverse();
  const independent = { execute: async () => rows.map((row) => ({
    ...row, id: String(row.id), updated_at: row.updated_at.toISOString(), shown_from: row.shown_from.toISOString(),
  })) } as unknown as EntityManager;
  expect(await announcementMarker(independent, start)).toBe(before);
  expect(reads).toBe(1);
});

test("the marker is a fixed-length hex digest for empty, small and large lists", async () => {
  for (const count of [0, 1, 1000]) {
    rows = Array.from({ length: count }, (_, index) => publication(index + 1));
    invalidateAnnouncementMarker();
    expect(await announcementMarker(em, start)).toMatch(/^[0-9a-f]{64}$/);
  }
});

test("scheduled starts and ends change the marker without a database read", async () => {
  rows[0]!.starts_at = new Date(start.getTime() + 1000);
  rows[0]!.ends_at = new Date(start.getTime() + 2000);
  const before = await announcementMarker(em, start);
  const active = await announcementMarker(em, new Date(start.getTime() + 1000));
  const ended = await announcementMarker(em, new Date(start.getTime() + 2000));
  expect(active).not.toBe(before);
  expect(ended).not.toBe(active);
  expect(ended).toBe(before);
  expect(reads).toBe(1);
});

test("publishing, editing and deleting invalidate after the dashboard write commits", async () => {
  const before = await announcementMarker(em, start);
  expect(await createAnnouncement(em, input, 1, start)).toBe(2);
  const published = await announcementMarker(em, start);
  expect(published).not.toBe(before);
  expect(await updateAnnouncement(em, 1, input, 1, start)).toBe("saved");
  const edited = await announcementMarker(em, start);
  expect(edited).not.toBe(published);
  expect(await deleteAnnouncement(em, 1)).toBe(true);
  expect(await announcementMarker(em, start)).not.toBe(edited);
  expect(reads).toBe(4);
});

test("a failed metadata read omits the field and shares a short retry delay", async () => {
  const broken = { execute: mock(async () => { throw new Error("offline"); }) } as unknown as EntityManager;
  expect(await announcementMarker(broken, start)).toBeUndefined();
  expect(await announcementMarker(broken, start)).toBeUndefined();
  expect(broken.execute).toHaveBeenCalledTimes(1);
});

test("an older metadata read cannot overwrite a publication committed while it waited", async () => {
  let release: (rows: ReturnType<typeof publication>[]) => void = () => {};
  const slow = { execute: () => new Promise((resolve) => { release = resolve; }) } as unknown as EntityManager;
  const old = announcementMarker(slow, start);
  await Promise.resolve();
  invalidateAnnouncementMarker();
  rows = [publication(2)];
  const latest = await announcementMarker(em, start);
  release([publication(1)]);
  expect(await old).toBeUndefined();
  expect(await announcementMarker(em, start)).toBe(latest);
});
