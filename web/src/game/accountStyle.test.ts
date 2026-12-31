// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { login } from "@/api/auth";
import { currentLook, reportLook, resetLookReport } from "@/app/lookReport";
import { adoptAccountStyle, noteStylePicked, noteStyleSent, styleUnsent } from "./accountStyle";
import { classicLook, saveClassicLook, savedClassicLook, setClassicLook } from "./classicLook";

/** The Style follows the account (report 141, 29 Dec 2026). */

beforeEach(() => {
  localStorage.clear();
  setClassicLook(false);
  resetLookReport();
});
afterEach(() => vi.unstubAllGlobals());

const pick = (classic: boolean, account = 7): void => {
  saveClassicLook(classic);
  noteStylePicked(account);
};

describe("adoptAccountStyle", () => {
  it("brings Classic back after the browser lost its site data", () => {
    adoptAccountStyle(7, "classic");
    expect([savedClassicLook(), classicLook(), styleUnsent(7)]).toEqual([true, true, false]);
  });

  it("follows a change made on another device, both ways", () => {
    adoptAccountStyle(7, "classic");
    adoptAccountStyle(7, "modern");
    expect([savedClassicLook(), classicLook()]).toEqual([false, false]);
  });

  it("keeps a pick the server never got, and leaves it to be sent", () => {
    pick(true);
    adoptAccountStyle(7, "modern");
    expect([savedClassicLook(), styleUnsent(7)]).toEqual([true, true]);
  });

  it("gives another account in this browser its own style", () => {
    pick(true, 7);
    adoptAccountStyle(8, "modern");
    expect(savedClassicLook()).toBe(false);
  });

  it("keeps Classic picked here before styles were on accounts, and sends it", () => {
    saveClassicLook(true);
    adoptAccountStyle(7, "modern");
    expect([savedClassicLook(), styleUnsent(7)]).toEqual([true, true]);
  });

  it("sends this browser's style for an account that has none", () => {
    adoptAccountStyle(7, null);
    expect([savedClassicLook(), styleUnsent(7)]).toEqual([false, true]);
  });

  it("changes nothing with a server that does not say", () => {
    saveClassicLook(true);
    adoptAccountStyle(7, undefined);
    expect([savedClassicLook(), styleUnsent(7)]).toEqual([true, false]);
  });

  it("is taken from the sign-in answer", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(new Response(JSON.stringify({ error: 0, userId: 7, token: "t", mapversion: 2, lookStyle: "classic" }), { status: 200, headers: { "Content-Type": "application/json" } })),
    );
    await login("a@b.c", "pw");
    expect(classicLook()).toBe(true);
  });
});

describe("sending it", () => {
  it("goes with the report only while the server does not have it", async () => {
    expect(currentLook(7).style).toBeUndefined();
    pick(true);
    const send = vi.fn().mockResolvedValue({});
    reportLook(send, currentLook(7), 7);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ style: "classic" }));
    await vi.waitFor(() => expect(styleUnsent(7)).toBe(false));
    expect(currentLook(7).style).toBeUndefined();
  });

  it("stays to be sent after a failure, or when a newer pick was made meanwhile", async () => {
    pick(true);
    reportLook(vi.fn().mockRejectedValue(new Error("offline")), currentLook(7), 7);
    await Promise.resolve();
    expect(styleUnsent(7)).toBe(true);
    noteStyleSent(7, "modern");
    expect(styleUnsent(7)).toBe(true);
  });
});
