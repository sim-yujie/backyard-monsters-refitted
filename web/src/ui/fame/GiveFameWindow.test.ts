// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FameGiven, FameReason } from "@/api/fame";
import { ApiError } from "@/api/http";
import { helpedNote } from "@/ui/wasteland/HelpedNote";
import { FAME_TEXT, giveFameButton, openGiveFame } from "./GiveFameWindow";

/** Giving fame: a reason, "are you sure", one request, and what a refusal leaves behind. */

const GIVEN: FameGiven = { fame: 8, giveFame: { can: false, reason: "recently", nextAt: 1_800_000_000 } };
const TO = { userid: 7, username: "TinkerTam" };

let host: HTMLElement;
const q = <T extends HTMLElement = HTMLElement>(selector: string): T | null => host.querySelector<T>(selector);
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const pick = (reason: FameReason) => q(`[data-reason="${reason}"]`)!.click();

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(() => document.body.replaceChildren());

describe("the Give fame window", () => {
  it("gives nothing until the second step, then once, and closes", async () => {
    let answer: (done: FameGiven) => void = () => undefined;
    const send = vi.fn(() => new Promise<FameGiven>((resolve) => (answer = resolve)));
    const onGiven = vi.fn();
    openGiveFame({ container: host, to: TO, send, onGiven });
    expect([...host.querySelectorAll(".fame-give__reason")].map((one) => one.textContent)).toEqual([
      "Helped me in battle",
      "Taught me something",
      "Good trade",
      "Great alliance mate",
    ]);
    pick("taught");
    expect(send).not.toHaveBeenCalled();
    expect(q(".fame-give__plate")!.textContent).toBe("TinkerTamTaught me something");
    const yes = q<HTMLButtonElement>(".fame-give__yes")!;
    yes.click();
    yes.click();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(7, "taught");
    answer(GIVEN);
    await flush();
    expect(onGiven).toHaveBeenCalledWith(GIVEN);
    expect(q(".fame-popup")).toBeNull();
  });

  it("goes back to the reasons", () => {
    openGiveFame({ container: host, to: TO, onGiven: vi.fn() });
    pick("trade");
    q(".fame-give__back")!.click();
    expect(q(".fame-give__yes")).toBeNull();
    expect(document.activeElement).toBe(q('[data-reason="trade"]'));
  });

  it("says why the server refused, tells its opener, and cannot be sent again", async () => {
    const give = { can: false, reason: "usedThisWeek", nextAt: 1_800_000_000 } as const;
    const refusal = new ApiError("You gave your fame this week", { status: 409, body: { giveFame: give } });
    const onRefused = vi.fn();
    openGiveFame({ container: host, to: TO, send: () => Promise.reject(refusal), onGiven: vi.fn(), onRefused });
    pick("mate");
    q(".fame-give__yes")!.click();
    await flush();
    expect(onRefused).toHaveBeenCalledWith(give);
    expect(q(".fame-give__note")!.textContent).toBe("You gave your fame this week");
    expect(q<HTMLButtonElement>(".fame-give__yes")!.disabled).toBe(true);
  });

  it("can be tried again when the connection failed", async () => {
    openGiveFame({ container: host, to: TO, send: () => Promise.reject(new Error("Request to x failed")), onGiven: vi.fn() });
    pick("mate");
    q(".fame-give__yes")!.click();
    await flush();
    expect(q(".fame-give__note")!.textContent).toBe(FAME_TEXT.failed);
    expect(q<HTMLButtonElement>(".fame-give__yes")!.disabled).toBe(false);
  });
});

describe("the Give fame button", () => {
  it("is greyed with why not on it", () => {
    host.append(giveFameButton({ container: host, to: TO, give: { can: false, reason: "lowLevel" }, onGiven: vi.fn() }));
    const button = q<HTMLButtonElement>(".fame-button")!;
    expect(button.disabled).toBe(true);
    expect(button.textContent).toBe("Level 20 to give fame");
  });
});

describe("Give fame in the who-helped note", () => {
  it("marks the friend it went to and takes the other buttons away", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ error: 0, ...GIVEN }), { status: 200, headers: { "content-type": "application/json" } }))));
    helpedNote(host, ["Shiro helped", "Mika helped"], undefined, "helped", [
      { name: "Shiro", detail: "Drift 3 · +34%", to: { userid: 1, username: "Shiro" } },
      { name: "Mika", detail: "Drift 1 · +25%", to: { userid: 2, username: "Mika" } },
    ]);
    const lines = () => [...host.querySelectorAll(".wl-helped-note__line")];
    lines()[1]!.querySelector<HTMLButtonElement>(".fame-button")!.click();
    pick("battle");
    q(".fame-give__yes")!.click();
    await vi.waitFor(() => expect(q(".wl-helped-note__given")).not.toBeNull());
    expect(lines()[1]!.textContent).toBe("MikaDrift 1 · +25%Given");
    expect(lines()[0]!.textContent).toBe("ShiroDrift 3 · +34%");
    expect(q(".wl-helped-note .fame-button")).toBeNull();
    vi.unstubAllGlobals();
  });
});
