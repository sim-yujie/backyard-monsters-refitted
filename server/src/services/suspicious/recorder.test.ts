import { describe, expect, test } from "bun:test";

import { hourBit } from "./detectors.js";
import { ALL_CLIENTS, PlayHasher, PlayRecorder, SIGNED_OUT_FLOOR, type FlushBatch, type RequestNote } from "./recorder.js";

const T0 = Date.UTC(2026, 11, 1, 0, 0, 0);
const HOUR = 3_600_000;
const PC = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Mobile Safari";

const req = (over: Partial<RequestNote>): RequestNote => ({
  userid: 1,
  ip: "203.0.113.5",
  ua: PC,
  path: "/api/v1.0.0/bm/yard/state",
  status: 200,
  ms: 12,
  atMs: T0,
  ...over,
});

describe("the Suspicious play recorder", () => {
  test("sums a signed-in account's requests, kinds, server time and hours", () => {
    const rec = new PlayRecorder("secret");
    rec.request(req({ atMs: T0 + 1 * HOUR }));
    rec.request(req({ atMs: T0 + 1 * HOUR + 5, path: "/api/v1.0.0/player/mailstatus" }));
    rec.request(req({ atMs: T0 + 5 * HOUR, ua: "node", path: "/api/v1.0.0/worldmapv2/getarea", ms: 40 }));
    const [row] = rec.take().accounts;
    expect(row).toMatchObject({ day: "2026-12-01", userid: 1, requests: 3, work: 1, housekeeping: 1, scripted: 1, busyMs: 64 });
    expect(row!.reqHours).toBe(hourBit(1) | hourBit(5));
    expect(rec.take().accounts).toHaveLength(0);
  });

  test("real actions mark their hours and an even run of 21 actions is kept as the day's longest", () => {
    const rec = new PlayRecorder("secret");
    for (let i = 0; i <= 25; i++) rec.action(7, "POST /api/:apiVersion/bm/yard/bank", T0 + 11 * HOUR + i * 10_000);
    const [row] = rec.take().accounts;
    expect(row!.actions).toBe(26);
    expect(row!.actHours).toBe(hourBit(11));
    expect(row!.evenRuns).toBe(1);
    expect(row!.evenBest?.gaps).toBe(25);
    expect(row!.evenBest?.meanMs).toBe(10_000);
  });

  test("a day change splits an account into two day rows", () => {
    const rec = new PlayRecorder("secret");
    rec.request(req({ atMs: T0 - 1 }));
    rec.request(req({ atMs: T0 }));
    expect(rec.take().accounts.map((a) => a.day).sort()).toEqual(["2026-11-30", "2026-12-01"]);
  });

  test("sign-ins: one row per account, network and device, with the seconds into the day and never the address", () => {
    const rec = new PlayRecorder("secret");
    rec.login(1, "203.0.113.5", PC, T0 + 3_600_000);
    rec.login(1, "203.0.113.5", PC, T0 + 3_600_000 + 4_000);
    rec.login(2, "203.0.113.5", PC, T0 + 3_600_000 + 5);
    rec.login(2, "203.0.113.5", PHONE, T0 + 7_200_000);
    const links = rec.take().links;
    expect(links).toHaveLength(3);
    const one = links.find((l) => l.userid === 1)!;
    expect(one.loginSecs).toEqual([3_600, 3_604]);
    expect(one.logins).toBe(2);
    const two = links.filter((l) => l.userid === 2);
    expect(two.map((l) => l.device).sort()).toEqual(["pc", "phone"]);
    // Same network for all; account 2's PC is account 1's device.
    expect(new Set(links.map((l) => l.net)).size).toBe(1);
    expect(two.find((l) => l.device === "pc")!.dev).toBe(one.dev);
    expect(JSON.stringify(links)).not.toContain("203.0.113");
    expect(JSON.stringify(links)).not.toContain("Windows");
  });

  test("a looping signed-out tab is written once past the floor, in deltas; a normal visitor only in the totals", () => {
    const rec = new PlayRecorder("secret");
    const loop = (count: number, from: number) => {
      for (let i = 0; i < count; i++) {
        rec.request(req({ userid: null, status: 401, path: "/api/v1.0.0/bm/yard/quests/state", atMs: from + i * 500 }));
      }
    };
    loop(SIGNED_OUT_FLOOR - 1, T0);
    rec.request(req({ userid: null, ip: "198.51.100.7", ua: PHONE, status: 200, path: "/api/v1.0.0/player/login", atMs: T0 }));
    let batch: FlushBatch = rec.take();
    expect(batch.signedOut.map((c) => c.client)).toEqual([ALL_CLIENTS]);
    expect(batch.signedOut[0]).toMatchObject({ requests: SIGNED_OUT_FLOOR, unauth: SIGNED_OUT_FLOOR - 1 });

    loop(10, T0 + HOUR);
    batch = rec.take();
    const tab = batch.signedOut.find((c) => c.client !== ALL_CLIENTS)!;
    expect(tab).toMatchObject({ requests: SIGNED_OUT_FLOOR + 9, unauth: SIGNED_OUT_FLOOR + 9, device: "pc", topPath: "/bm/yard/quests/state" });
    expect(tab.hours).toBe(hourBit(0) | hourBit(1));
    expect(tab.peakHour).toBe(SIGNED_OUT_FLOOR - 1);

    loop(3, T0 + 2 * HOUR);
    batch = rec.take();
    expect(batch.signedOut.find((c) => c.client !== ALL_CLIENTS)).toMatchObject({ requests: 3, unauth: 3 });
  });

  test("the day before's unwritten signed-out counts survive the day change until the next flush", () => {
    const rec = new PlayRecorder("secret");
    for (let i = 0; i < SIGNED_OUT_FLOOR; i++) rec.request(req({ userid: null, status: 401, atMs: T0 - 600_000 + i }));
    rec.request(req({ userid: null, status: 401, atMs: T0 + 10 }));
    const days = rec.take().signedOut.map((c) => `${c.day} ${c.client === ALL_CLIENTS ? "all" : "tab"} ${c.requests}`);
    expect(days.sort()).toEqual([`2026-11-30 all ${SIGNED_OUT_FLOOR}`, `2026-11-30 tab ${SIGNED_OUT_FLOOR}`, "2026-12-01 all 1"]);
  });

  test("hashes are stable within a day and change with the day and the secret", () => {
    const a = new PlayHasher("one");
    const b = new PlayHasher("two");
    expect(a.hash("2026-12-01", "n", "203.0.113.5")).toBe(a.hash("2026-12-01", "n", "203.0.113.5"));
    expect(a.hash("2026-12-01", "n", "203.0.113.5")).not.toBe(a.hash("2026-12-02", "n", "203.0.113.5"));
    expect(a.hash("2026-12-01", "n", "203.0.113.5")).not.toBe(b.hash("2026-12-01", "n", "203.0.113.5"));
    expect(a.hash("2026-12-01", "n", "203.0.113.5")).toMatch(/^[0-9a-f]{12}$/);
  });
});
