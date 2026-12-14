// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { RookiePassStatus } from "@/api/events";
import { paintPassTimeline } from "./passTimeline";
import { ROOKIE_CLAIM_KEY, rookieEndsText, rookieNextText, rookiePassCard, tickRookieCard } from "./rookiePassCard";

const DAY = 86_400;
/** 2030-01-01T00:00:00Z. */
const MIDNIGHT = Date.UTC(2030, 0, 1) / 1000;

const status = (over: Partial<RookiePassStatus> = {}): RookiePassStatus => ({
  startsAt: MIDNIGHT,
  endsAt: MIDNIGHT + 10 * DAY,
  daysLeft: 10,
  days: 10,
  sets: 7,
  ready: true,
  left: 7,
  claimedToday: false,
  nextDayAt: MIDNIGHT + DAY,
  claims: [],
  ...over,
});

const card = (over: Partial<RookiePassStatus> = {}, now = MIDNIGHT + 3_600, onClaim = vi.fn()) =>
  rookiePassCard(status(over), now, { claiming: false, refusal: null, onClaim });

describe("the Rookie Pass card", () => {
  it("is titled Rookie Pass and says the days left", () => {
    const element = card();
    expect(element.querySelector(".events-card__title")?.textContent).toBe("Rookie Pass");
    expect(element.querySelector(".events-welcome__days-text")?.textContent).toBe("10 days left");
  });

  it("draws the 10-day track with today lit", () => {
    const element = card({}, MIDNIGHT + 2 * DAY + 5);
    const marks = element.querySelectorAll("[data-day]");
    expect(marks).toHaveLength(10);
    expect(element.querySelector("[aria-current='date']")?.getAttribute("data-day")).toBe("3");
    expect(element.querySelectorAll(".events-welcome__mark--gone")).toHaveLength(2);
  });

  it("stamps a stopwatch over each day a coupon was claimed", () => {
    const element = card({ claims: [MIDNIGHT + 60, MIDNIGHT + DAY + 60], left: 5 }, MIDNIGHT + 2 * DAY + 5);
    const stamped = [...element.querySelectorAll("[data-used-reward='coupon']")].map(
      (image) => image.closest<HTMLElement>("[data-day]")?.dataset["day"],
    );
    expect(stamped).toEqual(["1", "2"]);
    expect(element.querySelector(".events-welcome__left")?.textContent).toBe("5/7 left");
  });

  it("offers Claim while ready, and says how long today's stays open (day 1 may be short)", () => {
    const onClaim = vi.fn();
    const element = card({}, MIDNIGHT + DAY - 600, onClaim);
    const button = element.querySelector<HTMLButtonElement>(`button[data-claim="${ROOKIE_CLAIM_KEY}"]`);
    expect(button).not.toBeNull();
    button!.click();
    expect(onClaim).toHaveBeenCalledOnce();
    expect(element.querySelector("[data-rookie-ends]")?.textContent).toBe(rookieEndsText(MIDNIGHT + DAY, MIDNIGHT + DAY - 600));
  });

  it("has no Claim once today's is claimed, and counts down to the next", () => {
    const element = card({ ready: false, claimedToday: true, left: 6, claims: [MIDNIGHT + 60] });
    expect(element.querySelector("button[data-claim]")).toBeNull();
    const next = element.querySelector<HTMLElement>("[data-rookie-next]");
    expect(next?.textContent).toBe(rookieNextText(MIDNIGHT + DAY, MIDNIGHT + 3_600));
    tickRookieCard(element, MIDNIGHT + DAY - 60);
    expect(next?.textContent).toBe(rookieNextText(MIDNIGHT + DAY, MIDNIGHT + DAY - 60));
  });

  it("disables Claim while one is on its way and shows a refusal", () => {
    const element = rookiePassCard(status(), MIDNIGHT, { claiming: true, refusal: "Come back tomorrow!", onClaim: vi.fn() });
    expect(element.querySelector<HTMLButtonElement>("button[data-claim]")?.disabled).toBe(true);
    expect(element.querySelector("[role='alert']")?.textContent).toBe("Come back tomorrow!");
  });

  it("the ? opens a short note", () => {
    const element = card();
    const help = element.querySelector<HTMLButtonElement>(".events-welcome__help-button")!;
    const note = element.querySelector<HTMLElement>(".events-welcome__help")!;
    expect(note.hidden).toBe(true);
    help.click();
    expect(note.hidden).toBe(false);
    expect(help.getAttribute("aria-expanded")).toBe("true");
  });

  it("the page's tick moves today on at the reset", () => {
    const element = card({}, MIDNIGHT + 100);
    const track = element.querySelector<HTMLElement>("[data-welcome-start]")!;
    paintPassTimeline(track, MIDNIGHT + DAY);
    expect(track.querySelector("[aria-current='date']")?.getAttribute("data-day")).toBe("2");
    expect(track.getAttribute("aria-label")).toBe("Day 2 of 10");
  });
});
