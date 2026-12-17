import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getJsonLinesFormatter, type LogLevel, type LogRecord } from "@logtape/logtape";

import { retentionConfig } from "../config/RetentionConfig.js";
import {
  dayFileName,
  getDailyRotatingFileSink,
  levelSink,
  logFileSets,
  pruneLogFiles,
  pruneLogFileSets,
  scrubbedLine,
  utcDay,
} from "./logFiles.js";

/**
 * The server's log files keep no line older than the retention limit (the
 * Privacy Policy keeps logs with IP addresses for 30 days), and together stay
 * under a size cap.
 */

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-10-10T12:00:00Z");

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "bymr-logs-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Writes a file of `size` bytes, last modified at `mtime`. */
const file = (name: string, size = 10, mtime = NOW) => {
  writeFileSync(join(dir, name), "x".repeat(size));
  utimesSync(join(dir, name), new Date(mtime), new Date(mtime));
};

const names = () => readdirSync(dir).sort();

const prune = (maxAgeDays = 30, maxTotalBytes = 1_000_000) =>
  pruneLogFiles(dir, { base: "bymr", maxAgeDays, maxTotalBytes, now: NOW });

describe("pruneLogFiles", () => {
  test("a day file goes once its day began more than the limit ago", () => {
    file("bymr-2026-09-09.jsonl");
    file("bymr-2026-09-09.jsonl.1");
    file("bymr-2026-09-10.jsonl"); // began 30.5 days ago
    file("bymr-2026-09-11.jsonl"); // began 29.5 days ago: its lines are all younger than 30 days
    file("bymr-2026-10-10.jsonl");

    const { deleted, failed } = prune();

    expect(deleted.sort()).toEqual(["bymr-2026-09-09.jsonl", "bymr-2026-09-09.jsonl.1", "bymr-2026-09-10.jsonl"]);
    expect(failed).toEqual([]);
    expect(names()).toEqual(["bymr-2026-09-11.jsonl", "bymr-2026-10-10.jsonl"]);
  });

  test("files from before day files go by when they were last written", () => {
    file("bymr.jsonl", 10, NOW - 31 * DAY);
    file("bymr.jsonl.1", 10, NOW - 40 * DAY);
    file("bymr.jsonl.2", 10, NOW - 2 * DAY);

    prune();

    expect(names()).toEqual(["bymr.jsonl.2"]);
  });

  test("other files in the folder are left alone", () => {
    file("notes.txt", 10, NOW - 400 * DAY);
    file("other-2026-01-01.jsonl", 10, NOW - 400 * DAY);

    expect(prune().deleted).toEqual([]);
    expect(names()).toEqual(["notes.txt", "other-2026-01-01.jsonl"]);
  });

  test("over the size cap, the oldest go first, highest copy first, but never today's live file", () => {
    file("bymr.jsonl", 100);
    file("bymr-2026-10-08.jsonl", 100);
    file("bymr-2026-10-08.jsonl.1", 100);
    file("bymr-2026-10-09.jsonl", 100);
    file("bymr-2026-10-10.jsonl.1", 100);
    file("bymr-2026-10-10.jsonl", 500);

    const { deleted } = prune(30, 700);

    expect(deleted).toEqual(["bymr.jsonl", "bymr-2026-10-08.jsonl.1", "bymr-2026-10-08.jsonl"]);
    expect(names()).toEqual(["bymr-2026-10-09.jsonl", "bymr-2026-10-10.jsonl", "bymr-2026-10-10.jsonl.1"]);
  });

  test("today's live file stays even when it alone is over the cap", () => {
    file("bymr-2026-10-10.jsonl", 5000);
    expect(prune(30, 100).deleted).toEqual([]);
  });
});

describe("getDailyRotatingFileSink", () => {
  const record = (timestamp: number, text: string): LogRecord => ({
    category: ["bymr"],
    level: "info",
    message: [text],
    rawMessage: text,
    properties: {},
    timestamp,
  });

  test("each UTC day's lines go to that day's file, and a new day calls onNewDay", async () => {
    const days: string[] = [];
    const sink = getDailyRotatingFileSink(
      dir,
      "bymr",
      { formatter: (r) => `${r.rawMessage}\n`, maxSize: 1024 * 1024, maxFiles: 2, nonBlocking: true },
      (day) => days.push(day)
    );

    const midnight = Date.parse("2026-10-11T00:00:00Z");
    sink(record(midnight - 2000, "late"));
    sink(record(midnight - 1000, "later"));
    sink(record(midnight + 1000, "next day"));
    // Stamped before midnight but arriving after: stays in the new day's file.
    sink(record(midnight - 500, "straggler"));
    await sink[Symbol.asyncDispose]();

    expect(days).toEqual(["2026-10-10", "2026-10-11"]);
    expect(names()).toEqual(["bymr-2026-10-10.jsonl", "bymr-2026-10-11.jsonl"]);
    expect(readFileSync(join(dir, "bymr-2026-10-10.jsonl"), "utf8")).toBe("late\nlater\n");
    expect(readFileSync(join(dir, "bymr-2026-10-11.jsonl"), "utf8")).toBe("next day\nstraggler\n");
  });

  test("names", () => {
    expect(utcDay(NOW)).toBe("2026-10-10");
    expect(dayFileName("bymr", "2026-10-10")).toBe("bymr-2026-10-10.jsonl");
  });
});

/**
 * The log files by level (owner, 17 Dec 2026, desk card server-tidy1): every
 * line 7 days, warnings 30 days, errors 90 days. Errors outlive the Privacy
 * Policy's 30 days for IP addresses, so their lines carry none.
 */
describe("log files by level", () => {
  const SETS = logFileSets("bymr", retentionConfig({}));
  const set = (id: string) => SETS.find((s) => s.id === id)!;

  const LEVELS: LogLevel[] = ["trace", "debug", "info", "warning", "error", "fatal"];
  const levelsIn = (id: string) => LEVELS.filter((level) => set(id).accepts(level));

  const record = (level: LogLevel, properties: Record<string, unknown> = {}, timestamp = NOW): LogRecord => ({
    category: ["bymr", "http"],
    level,
    message: [`a ${level}`],
    rawMessage: `a ${level}`,
    properties,
    timestamp,
  });

  test("every line 7 days, warnings 30 days, errors and fatal errors 90 days", () => {
    expect(SETS.map(({ id, base, keepDays }) => ({ id, base, keepDays }))).toEqual([
      { id: "file", base: "bymr", keepDays: 7 },
      { id: "fileWarnings", base: "warnings", keepDays: 30 },
      { id: "fileErrors", base: "errors", keepDays: 90 },
    ]);
    expect(levelsIn("file")).toEqual(LEVELS);
    expect(levelsIn("fileWarnings")).toEqual(["warning"]);
    expect(levelsIn("fileErrors")).toEqual(["error", "fatal"]);
    // Only the 90-day errors are scrubbed; the 30-day files may keep IP addresses.
    expect(SETS.filter((s) => s.scrubbed).map((s) => s.id)).toEqual(["fileErrors"]);
    expect(SETS.every((s) => s.scrubbed || s.keepDays <= 30)).toBe(true);
  });

  test("each set is pruned with its own age limit, and never touches another set's files", () => {
    for (const base of ["bymr", "warnings", "errors"]) {
      for (const daysAgo of [0, 6, 8, 29, 31, 89, 91]) {
        file(dayFileName(base, utcDay(NOW - daysAgo * DAY)));
      }
    }
    const { deleted, failed } = pruneLogFileSets(dir, SETS, NOW);
    expect(failed).toEqual([]);
    expect(names()).toEqual(
      [
        "bymr-2026-10-10.jsonl",
        "bymr-2026-10-04.jsonl",
        "warnings-2026-10-10.jsonl",
        "warnings-2026-10-04.jsonl",
        "warnings-2026-10-02.jsonl",
        "warnings-2026-09-11.jsonl",
        "errors-2026-10-10.jsonl",
        "errors-2026-10-04.jsonl",
        "errors-2026-10-02.jsonl",
        "errors-2026-09-11.jsonl",
        "errors-2026-09-09.jsonl",
        "errors-2026-07-13.jsonl",
      ].sort()
    );
    expect(deleted).toHaveLength(21 - 12);
  });

  test("the every-line set's size cap does not count the other sets' files", () => {
    file(dayFileName("errors", "2026-10-09"), 5000);
    file(dayFileName("bymr", "2026-10-09"), 10);
    const sets = SETS.map((s) => ({ ...s, maxTotalBytes: 100 }));
    expect(pruneLogFileSets(dir, sets, NOW).deleted).toEqual(["errors-2026-10-09.jsonl"]);
    expect(names()).toEqual(["bymr-2026-10-09.jsonl"]);
  });

  test("error lines keep the error but no IP address, browser details or email address", () => {
    const line = scrubbedLine(getJsonLinesFormatter({ message: "template" }))(
      record("error", {
        requestId: "473c3bdc-353d-49f8-91d1-d710f21838c8",
        remoteAddr: "110.93.91.104",
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
        userid: 522,
        error: "connect ECONNREFUSED 10.0.0.7:5432 for someone@example.com from 2001:db8:0:0:0:0:0:1",
      })
    );
    expect(line.endsWith("\n")).toBe(true);
    const parsed = JSON.parse(line);
    expect(parsed.level).toBe("ERROR");
    expect(parsed.properties).toEqual({
      requestId: "473c3bdc-353d-49f8-91d1-d710f21838c8",
      userid: 522,
      error: "connect ECONNREFUSED [ip]:5432 for [email] from [ip]",
    });
    expect(line).not.toContain("110.93.91.104");
    expect(line).not.toContain("Mozilla");
  });

  test("the level sinks write each level to its own day file", async () => {
    const jsonLines = getJsonLinesFormatter({ message: "template" });
    const sinks = SETS.map((s) =>
      levelSink(
        getDailyRotatingFileSink(
          dir,
          s.base,
          { formatter: s.scrubbed ? scrubbedLine(jsonLines) : jsonLines, maxSize: 1024 * 1024, maxFiles: 2, nonBlocking: true },
          () => {}
        ),
        s.accepts
      )
    );
    for (const level of ["info", "warning", "error", "fatal"] as const) {
      for (const sink of sinks) sink(record(level, { remoteAddr: "110.93.91.104" }));
    }
    await Promise.all(sinks.map((sink) => sink[Symbol.asyncDispose]()));

    const lines = (name: string) =>
      readFileSync(join(dir, name), "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as { level: string; properties: Record<string, unknown> });
    expect(names()).toEqual(["bymr-2026-10-10.jsonl", "errors-2026-10-10.jsonl", "warnings-2026-10-10.jsonl"]);
    expect(lines("bymr-2026-10-10.jsonl").map((l) => l.level)).toEqual(["INFO", "WARN", "ERROR", "FATAL"]);
    expect(lines("warnings-2026-10-10.jsonl").map((l) => [l.level, l.properties.remoteAddr])).toEqual([
      ["WARN", "110.93.91.104"],
    ]);
    expect(lines("errors-2026-10-10.jsonl").map((l) => [l.level, l.properties.remoteAddr])).toEqual([
      ["ERROR", undefined],
      ["FATAL", undefined],
    ]);
  });
});
