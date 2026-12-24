// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import type { RaidResult } from "@/api/raid";

/** A page reloaded during a trap's closing scene still gets its letter, once. */

const result = (id: string, tribe: string) => ({ id, tribe, defended: true }) as unknown as RaidResult;
/** The session module as a freshly loaded page has it. */
const freshPage = async () => {
  vi.resetModules();
  return import("./raidSession");
};

beforeEach(() => sessionStorage.clear());

it("a reload before the yard took the result: the new page has it, once", async () => {
  (await freshPage()).setRaidResult(result("r1", "gift"));
  const page = await freshPage();
  page.adoptKeptTrapResult({ lastraid: "r1" });
  expect(page.consumeRaidResult()?.id).toBe("r1");
  const again = await freshPage();
  again.adoptKeptTrapResult({ lastraid: "r1" });
  expect(again.consumeRaidResult()).toBeNull();
});

it("another raid landed since, or another player's yard: dropped", async () => {
  (await freshPage()).setRaidResult(result("r1", "wild"));
  const page = await freshPage();
  page.adoptKeptTrapResult({ lastraid: "r2" });
  expect(page.consumeRaidResult()).toBeNull();
  expect(sessionStorage.length).toBe(0);
});

it("only the traps' results are kept, and a broken entry is no error", async () => {
  (await freshPage()).setRaidResult(result("r1", "Kozu"));
  expect(sessionStorage.length).toBe(0);
  sessionStorage.setItem("bymr.trapResult", "{");
  const page = await freshPage();
  page.adoptKeptTrapResult({ lastraid: "r1" });
  expect(page.consumeRaidResult()).toBeNull();
});
