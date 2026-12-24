// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { BrukwarBoard, BrukwarBoardRow } from "@/api/brukwarBoard";
import { brukwarBoardContent, EMPTY, madeOf, NO_RUN } from "./BrukwarBoardDialog";
import { busyBrukwarBoard } from "./brukwarBoardPreview";
import { scoreLine } from "./yardEventUi";

const row = (rank: number, score: number, waves: number, yards: number): BrukwarBoardRow => ({
  rank, userId: 100 + rank, name: `p${rank}`, pic: null, photo: null, score, waves, yards,
});
const board = (top: BrukwarBoardRow[], you: BrukwarBoardRow | null, total = top.length): BrukwarBoard => ({
  runId: "brukwar-1", top, you, total, endsAt: 0, live: true,
});

describe("Brukkarg War's leaderboard (beta 12)", () => {
  it("ranks by points with the waves and yards they are made of under each name", () => {
    const body = brukwarBoardContent(board([row(1, 5_025, 25, 5), row(2, 2_013, 13, 2)], null));
    const rows = [...body.querySelectorAll(".leaderboard__row")];
    expect(rows.map((one) => one.querySelector(".leaderboard__points-value")?.textContent)).toEqual(["5,025", "2,013"]);
    expect(rows[1]!.querySelector(".brukwar-board__made")?.getAttribute("aria-label")).toBe("13 waves won, 2 yards wrecked");
    expect(rows[1]!.querySelector(".brukwar-board__made")?.textContent).toBe("13 waves · 2 yards");
    expect(rows[0]!.classList.contains("leaderboard__row--medal-1")).toBe(true);
    expect(body.querySelector(".brukwar-board__top")?.textContent).toBe("2 players");
    expect(body.textContent).toContain("Wave won: 1 pt");
    expect(body.textContent).toContain("Yard wrecked: 1,000 pts");
  });

  it("lights the player's row in the list, or shows it under the top 100 as You: #N", () => {
    const inTop = brukwarBoardContent(board([row(1, 30, 25, 0), row(2, 9, 9, 0)], row(2, 9, 9, 0)));
    expect(inTop.querySelector(".leaderboard__row--you")?.textContent).toContain("p2");
    expect(inTop.querySelector(".leaderboard__you")).toBeNull();
    const busy = brukwarBoardContent(busyBrukwarBoard());
    expect(busy.querySelectorAll(".leaderboard__list:not(.leaderboard__list--you) .leaderboard__row")).toHaveLength(100);
    expect(busy.querySelector(".leaderboard__you-label")?.textContent).toBe("You: #142 of 318");
    expect(busy.querySelector(".brukwar-board__top")?.textContent).toBe("Top 100 of 318 players");
  });

  it("says so with no scores yet, or no run", () => {
    expect(brukwarBoardContent(board([], null)).textContent).toContain(EMPTY);
    expect(brukwarBoardContent(null).textContent).toContain(NO_RUN);
  });

  it("words what a score is made of", () => {
    expect(madeOf({ waves: 1, yards: 1 })).toBe("1 wave won, 1 yard wrecked");
  });
});

describe("the score strip on the Brukkarg War card", () => {
  it("shows the points out of 5,025 and opens the board from Ranks", () => {
    let opened = 0;
    const line = scoreLine(3_018, () => (opened += 1));
    expect(line.querySelector(".yard-score__value")?.textContent).toBe("3,018");
    expect(line.querySelector(".yard-score__max")?.textContent).toBe("/ 5,025");
    // The bonus yards' points join the top only once one is wrecked: 5 of 5 is a full score.
    expect(scoreLine(5_025).querySelector(".yard-score__max")?.textContent).toBe("/ 5,025");
    expect(scoreLine(6_025).querySelector(".yard-score__max")?.textContent).toBe("/ 8,025");
    line.querySelector<HTMLButtonElement>(".yard-score__board")!.click();
    expect(opened).toBe(1);
    expect(scoreLine(0).querySelector(".yard-score__board")).toBeNull();
  });
});
