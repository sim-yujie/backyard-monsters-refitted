import { describe, expect, test } from "bun:test";

import { normaliseJsonBody } from "../../middleware/jsonBody.js";
import type { EntityManager } from "@mikro-orm/postgresql";

import { BOT_CHECK_LOG_MAX, type BotCheckLogRow } from "../user/botCheckLog.js";
import { BAN_WAVE, evidenceFor, parseWave, type BanWaveDeps, type EvidenceRow } from "./banWave.js";

/** The Ban wave request: the ticked players and how many the confirm step showed (patch 11.7). */
describe("reading a ban wave", () => {
  test("takes the ticked players as an array, or as the JSON text a JSON body's array arrives as", () => {
    expect(parseWave({ userids: [7, 9], count: 2 })).toEqual({ ok: true, userids: [7, 9] });
    expect(parseWave({ userids: "[7,9]", count: 2 })).toEqual({ ok: true, userids: [7, 9] });
    expect(parseWave({ userids: [7, 7, 9], count: 2 })).toEqual({ ok: true, userids: [7, 9] });
    // Exactly what the dashboard's JSON body becomes at the server's edge.
    expect(parseWave(normaliseJsonBody({ userids: [7, 9], count: 2 }))).toEqual({ ok: true, userids: [7, 9] });
  });

  test("refuses an empty wave, junk, a count other than the confirm step's, and too many", () => {
    expect(parseWave({ userids: [], count: 0 }).ok).toBe(false);
    expect(parseWave({}).ok).toBe(false);
    expect(parseWave(null).ok).toBe(false);
    expect(parseWave({ userids: "not json", count: 1 }).ok).toBe(false);
    expect(parseWave({ userids: [7, "x"], count: 2 }).ok).toBe(false);
    expect(parseWave({ userids: [7, -1], count: 2 }).ok).toBe(false);
    expect(parseWave({ userids: [7, 9], count: 3 })).toEqual({ ok: false, message: "The wave changed since you confirmed it. Look again." });
    const many = Array.from({ length: BAN_WAVE.maxPerWave + 1 }, (_, i) => i + 1);
    expect(parseWave({ userids: many, count: many.length }).ok).toBe(false);
  });
});

/**
 * Patch 11.8 (bot report review): a data source that could not be read reads
 * "unavailable" in the evidence, never the same as a clean result, and the
 * bot-check log's row cap shows the span it covers.
 */
describe("evidence when a data source is missing", () => {
  const DAY = "2031-06-10";
  const MIDNIGHT = Date.parse(`${DAY}T00:00:00Z`) / 1000;
  const NOW = (MIDNIGHT + 12 * 3600) * 1000;
  const USER = 7;
  const em = {
    async execute(sql: string) {
      if (sql.includes('bym."user"')) return [{ userid: USER, username: "fixture", level: 1, createtime: 0 }];
      if (sql.includes("bym.play_mouse")) return [];
      if (sql.includes("bym.play_day")) return [{ day: DAY, userid: USER, requests: 12, act_hours: 0b111, even_runs: 0, scripted: 0 }];
      throw new Error(`unexpected query: ${sql}`);
    },
  } as unknown as EntityManager;
  const fail = async (): Promise<never> => {
    throw new Error("simulated read failure");
  };
  const signals = async (deps: BanWaveDeps): Promise<Record<string, EvidenceRow>> => {
    const [candidate] = await evidenceFor(em, deps, [{ userid: USER, days: 3, actions: 60 }], NOW);
    return Object.fromEntries(candidate!.signals.map((s) => [s.signal, s]));
  };

  test("a clean read has no unavailable note", async () => {
    const read = await signals({ botLog: async () => [], turnstile: async () => new Map([[USER, 1]]) });
    expect(read.noTurnstile!.summary).toBe("Every day with 2+ hours of play sent Cloudflare checks.");
    expect(read.pictureChecks!.summary).toBe("No picture check in the days kept.");
    for (const row of Object.values(read)) expect(row.unavailable).toBeUndefined();
  });

  test("a Turnstile read failure reads unavailable, not a clean day, and marks nothing hot", async () => {
    const { noTurnstile } = await signals({ botLog: async () => [], turnstile: fail });
    expect(noTurnstile!.summary).toBe("Unavailable: the Turnstile results could not be read.");
    expect(noTurnstile!.unavailable).toContain("could not be read for 1 day");
    expect(noTurnstile!.days).toEqual([{ day: DAY, value: "3 h play, unavailable", hot: false }]);
  });

  test("a bot-check log read failure reads unavailable, not an empty log", async () => {
    const got = await signals({ botLog: fail, turnstile: async () => new Map([[USER, 1]]) });
    expect(got.pictureChecks!.summary).toBe("Unavailable: the picture-check log could not be read.");
    for (const key of ["pictureChecks", "robotBrowser", "evenTiming"]) expect(got[key]!.unavailable).toContain("could not be read");
    expect(got.pictureChecks!.days.some((d) => d.hot)).toBe(false);
  });

  test("a full log that starts inside the window shows the span it covers", async () => {
    const start = MIDNIGHT - 2 * 86_400;
    const full: BotCheckLogRow[] = Array.from({ length: BOT_CHECK_LOG_MAX }, (_, i) => ({
      at: MIDNIGHT - i * 10,
      userid: 999,
      event: "wrong" as const,
      detail: "",
    }));
    full[full.length - 1] = { ...full[full.length - 1]!, at: start };
    const { pictureChecks } = await signals({ botLog: async () => full, turnstile: async () => new Map([[USER, 1]]) });
    expect(pictureChecks!.summary).toBe("No picture check since 2031-06-08.");
    expect(pictureChecks!.unavailable).toContain("covers 2031-06-08 on");
  });
});
