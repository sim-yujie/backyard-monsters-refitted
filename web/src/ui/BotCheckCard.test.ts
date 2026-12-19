// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BotCheckChallenge, BotCheckTap } from "@/api/botCheck";
import { ApiError } from "@/api/http";
import { BOT_CHECK_TEXT, BotCheckCard, UNMARK_RADIUS_PX, botCheckWaitText, markedText } from "./BotCheckCard";

/** The in-game check's card (#273, part 2: tap every copy of the monster). */

const check = (id: string): BotCheckChallenge => ({
  id,
  prompt: "Tap every one of these in the picture, even if turned or walking, then press Done.",
  reference: `data:image/png;base64,${id}A`,
  picture: `data:image/png;base64,${id}B`,
  width: 480,
  height: 300,
});

/** The picture shown at 240 x 150 CSS px, at (100, 50) on the page: half size. */
const RECT = { left: 100, top: 50, width: 240, height: 150, right: 340, bottom: 200, x: 100, y: 50, toJSON: () => ({}) };

const stage = (host: HTMLElement): HTMLElement => {
  const el = host.querySelector<HTMLElement>(".presence-check__stage")!;
  el.getBoundingClientRect = () => RECT as DOMRect;
  return el;
};
/** A tap at CSS px (`x`, `y`) inside the shown picture. */
const tapAt = (host: HTMLElement, x: number, y: number): void => {
  stage(host).dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: RECT.left + x, clientY: RECT.top + y }));
};
const button = (host: HTMLElement, name: "undo" | "done"): HTMLButtonElement =>
  host.querySelector<HTMLButtonElement>(`.presence-check__${name}`)!;
const marks = (host: HTMLElement): HTMLElement[] => [...host.querySelectorAll<HTMLElement>(".presence-check__mark")];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("botCheckWaitText", () => {
  it("counts down to the next check", () => {
    expect(botCheckWaitText(83_000)).toBe(
      "Too many wrong answers. The next check comes in 1:23. Building, training, collecting and attacks wait until the check is solved.",
    );
    expect(botCheckWaitText(0)).toBe("The next check is coming. Building, training, collecting and attacks wait until the check is solved.");
  });
});

describe("BotCheckCard", () => {
  it("shows the portrait and asks to tap every one, with no monster name; says the yard can be attacked", () => {
    const host = document.createElement("div");
    const card = new BotCheckCard(host, async () => {});
    card.show({ kind: "challenge", challenge: check("k1"), retry: false });

    expect(host.querySelector(".presence-check__title")!.textContent).toBe("Quick check");
    expect(host.querySelector(".presence-check__prompt")!.textContent).toBe("Tap every one of these in the picture, even if turned or walking, then press Done.");
    expect(host.querySelector(".presence-check__name")).toBeNull();
    expect(host.querySelector<HTMLImageElement>(".presence-check__reference")!.src).toBe("data:image/png;base64,k1A");
    expect(host.querySelector<HTMLImageElement>(".presence-check__picture")!.src).toBe("data:image/png;base64,k1B");
    expect(host.textContent).toContain("other players can attack your yard");
    // An unsolved check pauses real actions (owner, 12 Dec 2026).
    expect(host.textContent).toContain("building, training, collecting and attacks wait");
    // The count buttons are gone; Undo and Done, both off until a tap.
    expect(host.querySelector(".presence-check__number")).toBeNull();
    expect(button(host, "undo").textContent).toBe("Undo");
    expect(button(host, "done").textContent).toBe("Done");
    expect(button(host, "undo").disabled).toBe(true);
    expect(button(host, "done").disabled).toBe(true);
    expect(host.querySelector(".presence-check")!.classList.contains("presence-check--wait")).toBe(false);
    expect(host.querySelector(".presence-check__line")!.textContent).toBe("");
  });

  it("a tap puts a numbered mark where it landed, kept in picture pixels (scaled from the shown size)", () => {
    const host = document.createElement("div");
    const card = new BotCheckCard(host, async () => {});
    card.show({ kind: "challenge", challenge: check("k1"), retry: false });
    tapAt(host, 60, 30);
    tapAt(host, 200, 120);
    expect(card.placed).toEqual([
      [120, 60],
      [400, 240],
    ]);
    expect(marks(host).map((m) => [m.style.left, m.style.top, m.textContent])).toEqual([
      ["25%", "20%", "1"],
      ["83.33333333333334%", "80%", "2"],
    ]);
    expect(host.querySelector(".presence-check__count")!.textContent).toBe(markedText(2));
    expect(button(host, "done").disabled).toBe(false);
    // Outside the picture: nothing.
    tapAt(host, 300, 10);
    expect(card.placed.length).toBe(2);
  });

  it(`a tap on a mark (within ${UNMARK_RADIUS_PX} px) takes it off; Undo takes off the last`, () => {
    const host = document.createElement("div");
    const card = new BotCheckCard(host, async () => {});
    card.show({ kind: "challenge", challenge: check("k1"), retry: false });
    tapAt(host, 50, 50);
    tapAt(host, 150, 50);
    tapAt(host, 100, 100);
    tapAt(host, 55, 58);
    expect(card.placed).toEqual([
      [300, 100],
      [200, 200],
    ]);
    button(host, "undo").click();
    expect(card.placed).toEqual([[300, 100]]);
    button(host, "undo").click();
    expect(card.placed).toEqual([]);
    expect(button(host, "undo").disabled).toBe(true);
  });

  it("Done sends the taps once and shows the next picture as a retry, with no marks", async () => {
    const host = document.createElement("div");
    const sent: (readonly BotCheckTap[])[] = [];
    const card: BotCheckCard = new BotCheckCard(host, async (taps) => {
      sent.push(taps);
      await Promise.resolve();
      card.show({ kind: "challenge", challenge: check("k2"), retry: true });
    });
    card.show({ kind: "challenge", challenge: check("k1"), retry: false });
    tapAt(host, 10, 20);
    button(host, "done").click();
    button(host, "done").click();
    // No taps while it is out.
    tapAt(host, 100, 100);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual([[[20, 40]]]);
    expect(host.querySelector<HTMLImageElement>(".presence-check__picture")!.src).toBe("data:image/png;base64,k2B");
    expect(host.textContent).toContain(BOT_CHECK_TEXT.retry);
    expect(marks(host)).toEqual([]);
    expect(button(host, "done").disabled).toBe(true);
  });

  it("says so when the server cannot be reached, keeps the marks, and lets the player send again", async () => {
    const host = document.createElement("div");
    let fail = true;
    const onAnswer = vi.fn(async () => {
      if (fail) throw new Error("offline");
    });
    const card = new BotCheckCard(host, onAnswer);
    card.show({ kind: "challenge", challenge: check("k1"), retry: false });
    tapAt(host, 10, 10);
    button(host, "done").click();
    await vi.advanceTimersByTimeAsync(0);
    expect(host.textContent).toContain(BOT_CHECK_TEXT.failed);
    expect(marks(host).length).toBe(1);
    expect(button(host, "done").disabled).toBe(false);
    fail = false;
    button(host, "done").click();
    await vi.advanceTimersByTimeAsync(0);
    expect(onAnswer).toHaveBeenCalledTimes(2);
  });

  it("asks the player to slow down when the server limits answers, and keeps the picture", async () => {
    const host = document.createElement("div");
    const onAnswer = vi.fn(async () => {
      throw new ApiError("Too many answers. Please wait a minute.", { status: 429 });
    });
    const card = new BotCheckCard(host, onAnswer);
    card.show({ kind: "challenge", challenge: check("k1"), retry: false });
    tapAt(host, 10, 10);
    button(host, "done").click();
    await vi.advanceTimersByTimeAsync(0);
    expect(host.querySelector(".presence-check__line")!.textContent).toBe(BOT_CHECK_TEXT.tooFast);
    expect(host.querySelector<HTMLImageElement>(".presence-check__picture")!.src).toBe("data:image/png;base64,k1B");
    expect(button(host, "done").disabled).toBe(false);
  });

  it("shows the wait with no picture, counting down, taps doing nothing, and goes when hidden", () => {
    const host = document.createElement("div");
    const onAnswer = vi.fn(async () => {});
    const card = new BotCheckCard(host, onAnswer);
    card.show({ kind: "challenge", challenge: check("k1"), retry: false });
    card.show({ kind: "wait", until: Date.now() + 600_000 });
    expect(host.querySelector(".presence-check")!.classList.contains("presence-check--wait")).toBe(true);
    expect(host.querySelector<HTMLImageElement>(".presence-check__picture")!.hasAttribute("src")).toBe(false);
    expect(host.querySelector<HTMLImageElement>(".presence-check__reference")!.hasAttribute("src")).toBe(false);
    expect(host.textContent).toContain("comes in 10:00");
    tapAt(host, 10, 10);
    button(host, "done").click();
    expect(card.placed).toEqual([]);
    expect(onAnswer).not.toHaveBeenCalled();
    vi.advanceTimersByTime(30_000);
    expect(host.textContent).toContain("comes in 9:30");
    card.hide();
    expect(card.shown).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("nudge: says why it is back, pulses once, and keeps the words for a check that comes a moment later", async () => {
    const host = document.createElement("div");
    const card = new BotCheckCard(host, async () => {});
    card.nudge("Solve the picture check first.");
    card.show({ kind: "challenge", challenge: check("k1"), retry: false });
    const line = () => host.querySelector(".presence-check__line")!.textContent;
    expect(line()).toBe("Solve the picture check first.");
    expect(host.querySelector(".presence-check")!.classList.contains("presence-check--nudge")).toBe(true);
    // An answer clears it; a wrong answer's retry words take its place.
    tapAt(host, 10, 10);
    button(host, "done").click();
    await vi.advanceTimersByTimeAsync(0);
    card.show({ kind: "challenge", challenge: check("k2"), retry: true });
    expect(line()).toBe(BOT_CHECK_TEXT.retry);
    card.hide();
    card.show({ kind: "challenge", challenge: check("k3"), retry: false });
    expect(line()).toBe("");
  });
});

describe("BotCheckCard's recording (beta 12)", () => {
  it("sends how the check was solved with the answer: the mouse path, the presses, the buttons' places", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const sent: unknown[] = [];
    const card = new BotCheckCard(host, async (_taps, replay) => void sent.push(replay));
    card.show({ kind: "challenge", challenge: check("r1"), retry: false });
    stage(host);
    const move = (x: number, y: number) =>
      window.dispatchEvent(Object.assign(new MouseEvent("pointermove", { clientX: RECT.left + x, clientY: RECT.top + y }), { pointerType: "mouse" }));
    move(10, 10);
    vi.advanceTimersByTime(50);
    move(20, 15);
    vi.advanceTimersByTime(50);
    tapAt(host, 20, 15);
    vi.advanceTimersByTime(500);
    button(host, "done").dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: RECT.left + 200, clientY: RECT.top + 170 }));
    await vi.runAllTimersAsync();
    expect(sent).toHaveLength(1);
    const replay = sent[0] as { v: number; m: number[]; e: number[]; ut: number; done?: number[] };
    expect(replay.v).toBe(1);
    // Half size on screen: picture pixels are twice the CSS ones.
    expect(replay.m.filter((_, i) => i % 3 !== 0)).toEqual([20, 20, 40, 30]);
    expect(replay.e.filter((_, i) => i % 4 !== 0)).toEqual([1, 40, 30, 4, 400, 340]);
    // A test's events are not a real mouse: counted as the page's own script.
    expect(replay.ut).toBe(2);
    expect(replay.done).toHaveLength(4);
    card.hide();
    host.remove();
  });

  it("stops listening once the card is down", () => {
    const host = document.createElement("div");
    const remove = vi.spyOn(window, "removeEventListener");
    const card = new BotCheckCard(host, async () => {});
    card.show({ kind: "challenge", challenge: check("r2"), retry: false });
    card.hide();
    expect(remove.mock.calls.map(([type]) => type)).toEqual(expect.arrayContaining(["pointermove", "pointerdown"]));
    remove.mockRestore();
  });
});
