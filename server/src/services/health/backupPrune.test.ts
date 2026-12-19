import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The backup keep rule in deploy/backup.sh (owner, 17 Dec 2026, desk card
 * server-tidy1): every backup for 3 days, the last of each day for 7 days,
 * the last of each Monday-to-Sunday week for the 8 weeks before the newest
 * backup's, never the newest.
 * Runs the real script with --prune-only on folders of empty, fake-dated
 * backup files; no database is needed.
 */

const SCRIPT = fileURLToPath(new URL("../../../deploy/backup.sh", import.meta.url));

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const folder = (names: string[]): string => {
  const dir = mkdtempSync(join(tmpdir(), "bymr-backups-"));
  dirs.push(dir);
  for (const name of names) writeFileSync(join(dir, name), "");
  return dir;
};

const prune = (dir: string, args: string[] = [], env: Record<string, string> = {}) => {
  const run = Bun.spawnSync(["bash", SCRIPT, "--prune-only", ...args], {
    env: { ...process.env, BACKUP_DIR: dir, ...env },
  });
  return { code: run.exitCode, out: run.stdout.toString(), err: run.stderr.toString() };
};

const left = (dir: string) => readdirSync(dir).sort();

/** `bym-YYYYMMDD-HHMMSS.dump` for a UTC day (`2026-12-17`) and time (`030000`). */
const dump = (day: string, time = "030000") => `bym-${day.replaceAll("-", "")}-${time}.dump`;

/** The UTC days from `first` to `last`, both included. */
const daysBetween = (first: string, last: string): string[] => {
  const out: string[] = [];
  for (let t = Date.parse(`${first}T00:00:00Z`); t <= Date.parse(`${last}T00:00:00Z`); t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
};

describe("backup keep rule (deploy/backup.sh)", () => {
  test("nightly for 7 days, Sunday's for 8 weeks, every backup for 3 days", () => {
    // A nightly backup every day for 12 weeks up to Thursday 17 Dec 2026, and
    // two pre-release backups: one 2 days back (kept) and one 5 days back (not
    // its day's last, so it goes).
    const nightly = daysBetween("2026-09-24", "2026-12-17").map((day) => dump(day));
    const dir = folder([...nightly, dump("2026-12-15", "072027"), dump("2026-12-12", "011500")]);

    const result = prune(dir);
    expect(result.code).toBe(0);

    expect(left(dir)).toEqual(
      [
        // The last of each of the 8 weeks before this one (Sundays).
        dump("2026-10-25"),
        dump("2026-11-01"),
        dump("2026-11-08"),
        dump("2026-11-15"),
        dump("2026-11-22"),
        dump("2026-11-29"),
        dump("2026-12-06"),
        dump("2026-12-13"),
        // The last of each of the last 7 days (11 to 17 Dec)...
        dump("2026-12-11"),
        dump("2026-12-12"),
        dump("2026-12-14"),
        // ...and on the last 3 days everything, the pre-release backup too.
        dump("2026-12-15"),
        dump("2026-12-15", "072027"),
        dump("2026-12-16"),
        dump("2026-12-17"),
      ].sort()
    );
    expect(result.out).toContain("deleted bym-20261212-011500.dump");
    expect(result.out).toContain("deleted bym-20261018-030000.dump");
    expect(result.out).toMatch(/backups: 72 deleted, 15 kept/);
  });

  test("a day's last backup stands for the day, whichever kind it is", () => {
    // 10 Dec had a nightly and a later pre-release backup: after 3 days only the later one stays.
    const dir = folder([dump("2026-12-10"), dump("2026-12-10", "094602"), dump("2026-12-14")]);
    prune(dir);
    expect(left(dir)).toEqual([dump("2026-12-10", "094602"), dump("2026-12-14")]);
  });

  test("ages count from the newest backup, so nothing more goes once backups stop", () => {
    // The last backup was made in January; the rule still keeps that week's worth.
    const dir = folder(daysBetween("2026-01-01", "2026-01-20").map((day) => dump(day)));
    prune(dir);
    const kept = left(dir);
    expect(kept).toContain(dump("2026-01-20"));
    expect(kept).toContain(dump("2026-01-14"));
    expect(kept).not.toContain(dump("2026-01-13"));
    // A second run with no new backup deletes nothing more.
    const again = prune(dir);
    expect(left(dir)).toEqual(kept);
    expect(again.out).toMatch(/backups: 0 deleted/);
  });

  test("the newest backup always stays, however old", () => {
    const dir = folder([dump("2025-01-05")]);
    prune(dir, [], { KEEP_ALL_DAYS: "1", KEEP_DAILY_DAYS: "1", KEEP_WEEKLY_WEEKS: "1" });
    expect(left(dir)).toEqual([dump("2025-01-05")]);
  });

  test("--dry-run only prints what would go", () => {
    const names = [dump("2026-10-01", "120000"), dump("2026-10-01"), dump("2026-12-17")];
    const dir = folder(names);
    const result = prune(dir, ["--dry-run"]);
    expect(result.code).toBe(0);
    expect(left(dir)).toEqual(names.sort());
    expect(result.out).toContain("would delete bym-20261001-030000.dump");
    expect(result.out).toContain("would delete bym-20261001-120000.dump");
    expect(result.out).toMatch(/backups: 2 would go, 1 kept/);
  });

  test("other files stay; a .partial goes only once it is a day old", () => {
    const dir = folder([
      dump("2026-10-01"),
      dump("2026-12-17"),
      "redis-final.rdb",
      "bym-old-copy.dump",
      `${dump("2026-12-15")}.partial`,
      `${dump("2026-12-17", "100000")}.partial`,
    ]);
    const twoDaysAgo = (Date.now() - 2 * 86_400_000) / 1000;
    utimesSync(join(dir, `${dump("2026-12-15")}.partial`), twoDaysAgo, twoDaysAgo);

    prune(dir);
    expect(left(dir)).toEqual(
      ["bym-old-copy.dump", `${dump("2026-12-17", "100000")}.partial`, dump("2026-12-17"), "redis-final.rdb"].sort()
    );
  });

  test("an empty folder and bad settings", () => {
    expect(prune(folder([])).code).toBe(0);
    const dir = folder([dump("2026-12-17")]);
    expect(prune(dir, [], { KEEP_DAILY_DAYS: "0" }).code).toBe(2);
    expect(prune(dir, [], { KEEP_WEEKLY_WEEKS: "eight" }).code).toBe(2);
    const dry = Bun.spawnSync(["bash", SCRIPT, "--dry-run"], { env: { ...process.env, BACKUP_DIR: dir } });
    expect(dry.exitCode).toBe(2);
    expect(left(dir)).toEqual([dump("2026-12-17")]);
  });

  test("the backup service passes the keep settings to the script", () => {
    const compose = readFileSync(new URL("../../../docker-compose.prod.yml", import.meta.url), "utf8");
    const start = compose.indexOf("\n  backup:");
    const backup = compose.slice(start);
    expect(backup).toContain("KEEP_ALL_DAYS: ${BACKUP_KEEP_ALL_DAYS:-3}");
    expect(backup).toContain("KEEP_DAILY_DAYS: ${BACKUP_KEEP_DAILY_DAYS:-7}");
    expect(backup).toContain("KEEP_WEEKLY_WEEKS: ${BACKUP_KEEP_WEEKLY_WEEKS:-8}");
    expect(backup).not.toContain("KEEP_DAYS:");
  });
});
