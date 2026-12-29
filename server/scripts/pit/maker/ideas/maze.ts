import { B, M, Q, S, mirrorX, type Idea, type Board } from "../board.js";

/** Square walls one inside the other. `gateSide` says on which side ring `i` opens, and at which x. */
const rings = (p: Board, count: number, gates: readonly (readonly [front: 1 | -1, at: number])[]) => {
  for (let i = 0; i < count; i++) {
    const h = 5 + 7 * i;
    p.ring(-h, -h, h, h);
    const [front, at] = gates[i]!;
    p.gate([at - 1, front * h], [at + 2, front * h]);
    p.trap([at - 1, front * h], [at + 1, front * h]);
  }
  p.repeat(mirrorX, 2, (k) => {
    for (const y of [-8.5, -4.25, 0, 4.25, 8.5]) p.post(Math.abs(y) === 8.5 ? 0 : 2, Math.abs(y) === 8.5 ? S : y ? (k ? B : M) : Q, [8.5, y]);
    if (count === 3) {
      for (const [n, y] of [-15.5, -11, -6.5, -2.25, 2.25, 6.5, 11, 15.5].entries()) p.post(3 + (n % 3), n % 3 === 0 ? B : n % 3 === 1 ? S : Q, [15.5, y]);
      p.trap([13, 9], [18, 4], [13, -4], [18, -9], [13, 0]);
      p.post(6, M, [11, -15.5], [6.5, -15.5]);
      p.prize([2.25, -15.5]);
    }
    p.post(3, k ? M : B, [4.25, -8.5]);
    p.trap([2, -8], [2, 8]);
  });
  const r = 5 + 7 * (count - 1);
  p.town(0, [-r, -r - 1.5], [r, -r - 1.5], [0, -1]);
  p.repeat(mirrorX, 2, () => p.town(1, [r + 1.5, -r], [r + 1.5, r], [1, 0]));
  return r;
};

export const maze: Idea = {
  name: "maze",
  says: "Walls inside walls, one gate in each.",
  designs: [
    {
      name: "lanes",
      idea: "A maze of lanes round the Under Hall.",
      answer: "Walking in means walking every lane under fire. Break straight through the walls, dig under them or fly over.",
      from: 3,
      draw: (p) => {
        const count = p.size >= 2 ? 3 : 2;
        // A cross wall beside each gate, so the only way runs all the way round.
        const r = rings(p, count, [[1, 2], [1, -3], [1, 2]]);
        for (let i = 1; i < count; i++) p.wall([0, 6 + 7 * (i - 1)], [0, 4 + 7 * i]);
        if (count === 3) p.post(7, Q, [-6.5, 15.5], [-11, 15.5], [11, 15.5]);
        p.compound([-6, r + 5.5]);
        p.post(1, S, [6, r + 3.25]);
        p.post(4, B, [10.25, r + 3.25]);
        p.trap([2, r + 3], [3, r + 5], [0, r + 4]);
      },
    },
    {
      name: "turnabout",
      idea: "Every gate is on the far side of the last one.",
      answer: "Each wall sends you half way round the yard. Break straight through on one side, dig or fly.",
      from: 3,
      draw: (p) => {
        const count = p.size >= 2 ? 3 : 2;
        const r = rings(p, count, count === 3 ? [[1, -1], [-1, -1], [1, -1]] : [[-1, -1], [1, -1]]);
        if (count === 3) p.repeat(mirrorX, 2, () => p.post(7, Q, [6.5, 15.5], [11, 15.5]));
        p.compound([-8, r + 5.5]);
        if (p.size >= 3) p.compound([8, r + 5.5]);
        else p.post(1, S, [6, r + 3.25], [10.25, r + 3.25]);
        p.trap([0, r + 3], [2, r + 5], [-2, r + 5], [0, r + 7]);
      },
    },
  ],
};
