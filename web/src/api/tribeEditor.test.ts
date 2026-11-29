import { afterEach, describe, expect, it, vi } from "vitest";
import { tribeEditorBuild, tribeEditorStatus } from "./tribeEditor";

/**
 * The tribe yard editor is a local tool: a production build (the live game)
 * never asks the server for its status, which there could only answer 404.
 */

describe("tribeEditorStatus", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("a production build never asks", async () => {
    vi.stubEnv("DEV", false);
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(tribeEditorBuild()).toBe(false);
    expect(await tribeEditorStatus()).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("a development build asks, and reads a 404 as off", async () => {
    vi.stubEnv("DEV", true);
    const fetch = vi.fn(async () => new Response(JSON.stringify({ error: "Not Found" }), { status: 404 }));
    vi.stubGlobal("fetch", fetch);
    expect(await tribeEditorStatus()).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toContain("/dev/tribe-editor/status");
  });
});
