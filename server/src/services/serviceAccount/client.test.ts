import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runClient } from "./client.js";
import { hashKey } from "./serviceKey.js";

const dir = mkdtempSync(join(tmpdir(), "service-key-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const KEY = "not-a-real-key";

/** Runs a command against pretend answers, in order; time passes only by sleeping. */
const run = async (args: string[], answers: { status?: number; body: unknown }[] = [], env: Record<string, string> = {}) => {
  const lines: string[] = [];
  const sent: { url: string; method: string; body: unknown; headers: Record<string, string> }[] = [];
  let clock = 0;
  const code = await runClient(args, {
    env: { SERVICE_ACCOUNT_URL: "https://game.example/", SERVICE_ACCOUNT_KEY: KEY, ...env },
    fetch: async (url, init) => {
      sent.push({ url, method: init.method!, body: init.body ? JSON.parse(init.body as string) : null, headers: init.headers as Record<string, string> });
      const next = answers.shift();
      if (!next) throw new Error("no connection");
      return new Response(typeof next.body === "string" ? next.body : JSON.stringify(next.body), { status: next.status ?? 200 });
    },
    say: (line) => lines.push(line),
    sleep: async (ms) => {
      clock += ms;
    },
    now: () => clock,
  });
  return { code, lines, sent, clock, out: lines.join("\n") };
};

const panel = (extra: Record<string, unknown>) => ({ on: true, remainingMs: 600_000, cutOff: false, ...extra });

describe("the command-line client", () => {
  test("maintenance on: ten minutes, the message and the back-at time", async () => {
    const { code, sent } = await run(
      ["maintenance", "on", "--message", "New version", "--back-at", "2026-12-24T10:00:00Z"],
      [{ body: { summary: "On.", maintenance: panel({}) } }]
    );
    expect(code).toBe(0);
    expect(sent[0]).toMatchObject({
      url: "https://game.example/api/v1/service/maintenance",
      method: "POST",
      body: { action: "on", minutes: 10, message: "New version", backAt: "2026-12-24T10:00:00Z" },
      headers: { "x-service-key": KEY },
    });
  });

  test("--wait returns when players are out, and fails if maintenance was called off meanwhile", async () => {
    const on = { body: { summary: "On.", maintenance: panel({}) } };
    const out = await run(["maintenance", "on", "--wait"], [on, { body: { maintenance: panel({ remainingMs: 0, cutOff: true }) } }]);
    expect(out.code).toBe(0);
    expect(out.clock).toBeGreaterThanOrEqual(600_000);
    const cancelled = await run(["maintenance", "on", "--wait"], [{ ...on }, { body: { maintenance: { on: false } } }]);
    expect(cancelled.code).toBe(1);
  });

  test("off and status", async () => {
    expect((await run(["maintenance", "off"], [{ body: { summary: "Turned maintenance off." } }])).out).toBe("Turned maintenance off.");
    expect((await run(["maintenance", "status"], [{ body: { maintenance: { on: false } } }])).out).toBe("Maintenance is off.");
  });

  test("fixed: every report is tried, and one refusal makes the exit code 1", async () => {
    const { code, out, sent } = await run(
      ["fixed", "12", "13"],
      [{ status: 409, body: { error: "The owner has closed this report, so it stays." } }, { body: { summary: 'Set to "Fixed".' } }]
    );
    expect(code).toBe(1);
    expect(sent.map((one) => one.url.split("/service")[1])).toEqual(["/bugreports/12/fixed", "/bugreports/13/fixed"]);
    expect(out).toContain("Report 12: NOT done. The owner has closed");
    expect((await run(["fixed", "../state"])).code).toBe(2);
  });

  test("refusals and failures are said plainly, and never show the key", async () => {
    const all = [
      await run(["state"], [{ status: 404, body: "Not Found" }]),
      await run(["state"], [{ status: 502, body: "bad gateway" }]),
      await run(["state"]),
      await run(["nonsense"]),
      await run(["maintenance", "on", "--key", KEY]),
      await run(["state"], [], { SERVICE_ACCOUNT_URL: "http://game.example" }),
    ];
    expect(all.map((one) => one.code)).toEqual([1, 1, 1, 2, 2, 1]);
    for (const one of all) expect(one.out).not.toContain(KEY);
    expect(all[5]!.sent).toEqual([]);
  });

  test("new-key saves a private file once and prints only the hash; the file then works", async () => {
    const file = join(dir, "key");
    const made = await run(["new-key", file]);
    const key = readFileSync(file, "utf8").trim();
    expect(made.code).toBe(0);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(made.out).toContain(`SERVICE_ACCOUNT_KEY_SHA256=${hashKey(key).toString("hex")}`);
    expect(made.out).not.toContain(key);
    expect((await run(["new-key", file])).code).toBe(1);

    const used = await run(["maintenance", "status"], [{ body: { maintenance: { on: false } } }], { SERVICE_ACCOUNT_KEY_FILE: file });
    expect(used.sent[0]!.headers["x-service-key"]).toBe(key);
    chmodSync(file, 0o644);
    expect((await run(["maintenance", "status"], [], { SERVICE_ACCOUNT_KEY_FILE: file })).out).toContain("chmod 600");
  });
});
