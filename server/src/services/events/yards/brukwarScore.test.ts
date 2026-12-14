import { describe, expect, test } from "bun:test";

import { brukwarScore, rankBoard } from "./brukwarScore.js";

describe("Brukkarg War score (Flash: 1 a wave, 1,000 a yard)", () => {
  test("waves and yards add up, 5,025 at most", () => {
    expect(brukwarScore(0, 0, 25)).toBe(0);
    expect(brukwarScore(7, 1, 25)).toBe(1_007);
    expect(brukwarScore(25, 5, 25)).toBe(5_025);
  });

  test("waves past the event's own count do not score", () => {
    expect(brukwarScore(40, 5, 25)).toBe(5_025);
  });

  test("the board ranks by score, then who got there first; nobody at 0", () => {
    const rows = [
      { userid: 1, username: "a", pic_square: null, waves: 10, yards: 2, at: 500 },
      { userid: 2, username: "b", pic_square: "/p.webp", waves: 10, yards: 2, at: 400 },
      { userid: 3, username: "c", pic_square: null, waves: 25, yards: 5, at: 900 },
      { userid: 4, username: "d", pic_square: null, waves: 0, yards: 0, at: 100 },
      { userid: 5, username: "e", pic_square: null, waves: "3", yards: "0", at: null },
    ];
    const board = rankBoard(rows, 25);
    expect(board.map((row) => [row.rank, row.userId, row.score])).toEqual([
      [1, 3, 5_025],
      [2, 2, 2_010],
      [3, 1, 2_010],
      [4, 5, 3],
    ]);
    expect(board[1]).toMatchObject({ name: "b", pic: "/p.webp", waves: 10, yards: 2 });
  });
});
