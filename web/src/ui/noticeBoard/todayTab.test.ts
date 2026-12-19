// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { setStarterChecklistFeed } from "@/game/noticeBoard/boardLinks";
import type { BoardContext } from "./contract";
import { starterLine, todayPosters } from "./todayTab";

/**
 * The starter checklist on Today (owner, 15 Dec 2026): "yard card only; the
 * board shows a small 'First steps 0/4' line that opens it". No poster, no reward.
 */

afterEach(() => setStarterChecklistFeed(null));

const steps = () => [
  { id: "townHall", done: true },
  { id: "hatchery", done: false },
  { id: "tribe", done: false },
  { id: "discord", done: false },
];

const context = (close = vi.fn()): BoardContext =>
  ({ view: null, quests: null, now: () => 1_765_800_000, close }) as unknown as BoardContext;

describe("the First steps line", () => {
  it("reads 'First steps 1/4' and shows no reward: no prize chip, no resource, no gift, no +amount", () => {
    setStarterChecklistFeed({ steps, open: () => undefined });
    const line = starterLine(context());
    expect(line).not.toBeNull();
    expect(line!.querySelector(".nb-steps__title")?.textContent).toBe("First steps");
    expect(line!.querySelector(".nb-steps__count")?.textContent).toBe("1/4");
    expect(line!.querySelector(".nb-res, .res-icon, .nb-reward, [class*='reward'], [class*='prize'], [class*='gift']")).toBeNull();
    const words = line!.textContent ?? "";
    expect(words).not.toMatch(/\+\s?\d/);
    expect(words).not.toMatch(/reward|shiny|prize/i);
  });

  it("closes the board and brings up the yard's card when tapped", () => {
    const open = vi.fn();
    const close = vi.fn();
    setStarterChecklistFeed({ steps, open });
    starterLine(context(close))!.click();
    expect(close).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("is no poster: the checklist shows only on the yard", () => {
    setStarterChecklistFeed({ steps, open: () => undefined });
    expect(todayPosters(context()).map((poster) => poster.id)).not.toContain("starter");
  });

  it("is gone once the yard shows no card (all done, past 10 days, or Bob's guide running)", () => {
    setStarterChecklistFeed({ steps: () => null, open: () => undefined });
    expect(starterLine(context())).toBeNull();
  });
});
