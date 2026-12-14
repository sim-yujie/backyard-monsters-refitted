// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { setStarterChecklistFeed } from "@/game/noticeBoard/boardLinks";
import type { BoardContext } from "./contract";
import { posterCard } from "./poster";
import { starterPoster } from "./todayTab";

/** The starter checklist's poster on Today (owner, 14 Dec 2026): the four steps and NO reward. */

afterEach(() => setStarterChecklistFeed(null));

describe("the starter checklist poster", () => {
  it("shows the steps and no reward: no prize chip, no resource, no gift, no +amount", () => {
    setStarterChecklistFeed({
      steps: () => [
        { id: "townHall", done: true },
        { id: "hatchery", done: false },
        { id: "tribe", done: false },
        { id: "discord", done: false },
      ],
      discord: () => undefined,
    });
    const spec = starterPoster();
    expect(spec).not.toBeNull();
    const card = posterCard(spec!, {} as BoardContext, 0, true);
    expect(card.querySelectorAll(".checklist__step")).toHaveLength(4);
    expect(card.querySelector(".nb-res, .res-icon, .nb-reward, [class*='reward'], [class*='prize'], [class*='gift']")).toBeNull();
    const words = card.textContent ?? "";
    expect(words).not.toMatch(/\+\s?\d/);
    expect(words).not.toMatch(/reward|shiny|prize/i);
  });

  it("is gone once the server sends no list (all done, or past 10 days)", () => {
    setStarterChecklistFeed({ steps: () => null, discord: () => undefined });
    expect(starterPoster()).toBeNull();
  });
});
