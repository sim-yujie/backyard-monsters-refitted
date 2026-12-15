import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/api/http";
import { yardApi } from "@/api/yard";
import type { YardResponse } from "@/api/types";
import { mainYardRunner } from "./mainYardRunner";

/**
 * The Notice Board's routes from an outpost (owner, 15 Dec 2026): they go to
 * the main yard and the outpost's store never merges the main yard's answer;
 * a claim reads the outpost again, so its top bar shows the reward.
 */

const answer = { error: 0, buildingdata: { main: 1 }, report: { quests: "q" } } as unknown as YardResponse<{ quests: string }>;

const storeOf = (kind: "main" | "outpost") => ({
  kind,
  run: vi.fn(),
  refresh: vi.fn(async () => ({ ok: true as const, report: null, completed: [] })),
});

describe("mainYardRunner", () => {
  it("on the main yard: the store itself, whose queue merges each answer", () => {
    const store = storeOf("main");
    expect(mainYardRunner(store as never, { refreshAfter: true })).toBe(store);
  });

  it("on an outpost: sent with no yard (the main yard), its report handed back, the store not touched", async () => {
    const store = storeOf("outpost");
    const send = vi.fn(async (..._args: unknown[]) => answer);
    const result = await mainYardRunner(store as never, { refreshAfter: false }).run({ key: "noticeboard:state", send });
    expect(send).toHaveBeenCalledWith(yardApi);
    expect(send.mock.calls[0]).toHaveLength(1);
    expect(result).toEqual({ ok: true, report: { quests: "q" }, completed: [] });
    expect(store.run).not.toHaveBeenCalled();
    expect(store.refresh).not.toHaveBeenCalled();
  });

  it("a claim from an outpost reads the outpost again (its pool and Shiny are the main yard's)", async () => {
    const store = storeOf("outpost");
    await mainYardRunner(store as never, { refreshAfter: true }).run({ key: "quests:login", send: async () => answer });
    expect(store.refresh).toHaveBeenCalledTimes(1);
  });

  it("a refusal comes back as one, and nothing is read again", async () => {
    const store = storeOf("outpost");
    const result = await mainYardRunner(store as never, { refreshAfter: true }).run({
      key: "quests:login",
      send: async () => {
        throw new ApiError("Already claimed today.", { status: 409, body: { error: "Already claimed today.", reason: "claimed" } });
      },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.refusal).toMatchObject({ reason: "claimed", message: "Already claimed today." });
    expect(store.refresh).not.toHaveBeenCalled();
  });
});
