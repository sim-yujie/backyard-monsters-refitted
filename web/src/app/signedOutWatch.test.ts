import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, get, isSignedOutRefusal, onRefusal, post, resetSignedOut, setAuthToken, signedOutToken } from "@/api/http";
import { watchSignedOut } from "./signedOutWatch";

/**
 * A sign-in lost while playing (beta 10, server fix 1): the first refusal
 * that says so takes the player to the sign-in screen once, and every request
 * still carrying the old token is answered in the browser, so a tab left open
 * stops asking the server.
 */

const signedOutBody = (reason: string | null = "signedOut", message = "Could not authenticate") =>
  JSON.stringify({ error: message, errorDetails: { status: 401, message, data: reason ? { reason } : {} } });

let sent: string[] = [];
let answer: () => Response;

beforeEach(() => {
  sent = [];
  answer = () => new Response(signedOutBody(), { status: 401, headers: { "Content-Type": "application/json" } });
  vi.stubGlobal("fetch", (url: string) => {
    sent.push(new URL(url, "http://x").pathname);
    return Promise.resolve(answer());
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  setAuthToken(null);
  resetSignedOut();
});

const refusal = (status: number, data: unknown, message = "Could not authenticate") =>
  new ApiError(message, { status, details: { status, data } });

describe("isSignedOutRefusal", () => {
  it("is the server's lost session, and only that", () => {
    expect(isSignedOutRefusal(refusal(401, { reason: "signedOut" }))).toBe(true);
    // A server from before beta 10: no reason, its words.
    expect(isSignedOutRefusal(refusal(401, {}, "Could not authenticate with user token"))).toBe(true);
    // The Discord checks' 401s, a game refusal's 403, maintenance.
    expect(isSignedOutRefusal(refusal(401, {}, "Your discord account must be at least 1 week old"))).toBe(false);
    expect(isSignedOutRefusal(refusal(403, { reason: "signedOut" }))).toBe(false);
    expect(isSignedOutRefusal(refusal(403, { reason: "maintenance" }, "Maintenance: back soon"))).toBe(false);
    expect(isSignedOutRefusal(new Error("Could not authenticate"))).toBe(false);
  });
});

describe("the signed-out guard in send", () => {
  it("after the server says the session is gone, the old token never goes out again", async () => {
    setAuthToken("old");
    await expect(get("/api/:apiVersion/bm/events")).rejects.toBeInstanceOf(ApiError);
    expect(signedOutToken()).toBe("old");
    expect(sent).toHaveLength(1);

    for (let i = 0; i < 50; i++) {
      await expect(post("/api/:apiVersion/bm/yard/quests/state", {})).rejects.toMatchObject({ serverStatus: 401 });
    }
    expect(sent).toHaveLength(1);
  });

  it("a background tab's timers, with the token already put aside, ask each route once until the next sign-in", async () => {
    // Signed out (pauseSession: no token), but the yard's screen change waits for the tab to be shown.
    for (let i = 0; i < 50; i++) {
      await expect(post("/api/:apiVersion/bm/yard/quests/state", {})).rejects.toMatchObject({ serverStatus: 401 });
      await expect(get("/api/:apiVersion/bm/events")).rejects.toMatchObject({ serverStatus: 401 });
    }
    expect(sent).toHaveLength(2);

    // A route the server answers without a sign-in (maintenance) is never held.
    answer = () => new Response(JSON.stringify({ error: 0, on: false }), { status: 200 });
    await get("/api/:apiVersion/maintenance");
    await get("/api/:apiVersion/maintenance");
    expect(sent).toHaveLength(4);

    // A new sign-in: every route goes out again.
    setAuthToken("new");
    await get("/api/:apiVersion/bm/events");
    expect(sent).toHaveLength(5);
  });

  it("the sign-in itself still goes out, and a new token goes out as usual", async () => {
    setAuthToken("old");
    await expect(get("/api/:apiVersion/mod/status")).rejects.toBeInstanceOf(ApiError);
    answer = () => new Response(JSON.stringify({ error: 0, token: "new" }), { status: 200 });
    await post("/api/:apiVersion/player/getinfo", { email: "a@b.com", password: "pw" });
    expect(sent.at(-1)).toContain("/player/getinfo");
    setAuthToken("new");
    await get("/api/:apiVersion/bm/events");
    expect(sent).toHaveLength(3);
  });

  it("a Discord 401 or a wrong reset token does not count as signed out", async () => {
    setAuthToken("tok");
    answer = () =>
      new Response(signedOutBody(null, "Your discord account must be at least 1 week old"), { status: 401 });
    await expect(post("/worldmapv2/autoattack", {})).rejects.toBeInstanceOf(ApiError);
    answer = () => new Response(signedOutBody(null), { status: 401 });
    await expect(post("/api/:apiVersion/player/reset-password", {})).rejects.toBeInstanceOf(ApiError);
    expect(signedOutToken()).toBeNull();
  });
});

describe("watchSignedOut", () => {
  it("signs out once for the session in use, not for an older token's late answer", async () => {
    const signOut = vi.fn(() => setAuthToken(null));
    const stop = watchSignedOut({ onRefusal, currentToken: () => tokenNow, lostToken: signedOutToken, signOut });
    let tokenNow: string | null = "old";
    setAuthToken("old");
    await expect(get("/api/:apiVersion/bm/friends")).rejects.toBeInstanceOf(ApiError);
    await expect(get("/api/:apiVersion/bm/friends")).rejects.toBeInstanceOf(ApiError);
    expect(signOut).toHaveBeenCalledTimes(1);

    // Signed in again on a new token; a late 401 for the old one changes nothing.
    tokenNow = "new";
    setAuthToken("new");
    answer = () => new Response(JSON.stringify({ error: 0 }), { status: 200 });
    await get("/api/:apiVersion/bm/friends");
    expect(signOut).toHaveBeenCalledTimes(1);
    stop();
  });

  it("ignores every other refusal", async () => {
    const signOut = vi.fn();
    const stop = watchSignedOut({ onRefusal, currentToken: () => "tok", lostToken: signedOutToken, signOut });
    setAuthToken("tok");
    answer = () =>
      new Response(JSON.stringify({ error: "Not allowed", errorDetails: { status: 403, data: { reason: "notOwner" } } }), {
        status: 403,
      });
    await expect(post("/api/:apiVersion/bm/yard/build", {})).rejects.toBeInstanceOf(ApiError);
    expect(signOut).not.toHaveBeenCalled();
    stop();
  });
});
