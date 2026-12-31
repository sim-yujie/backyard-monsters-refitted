import { B, M, Q, S, mirrorX, type Idea } from "../board.js";

export const wedge: Idea = {
  name: "wedge",
  says: "Two walls meet in a point that faces you.",
  designs: [
    {
      name: "arrow",
      idea: "A great arrowhead of double walls, packed with guns.",
      answer: "The point is the strongest place. Swing round to the open back, behind the Under Hall.",
      from: 16,
      draw: (p) => {
        const tip = p.pick(true, false);
        p.hall = [0, 4.25];
        p.repeat(mirrorX, 2, () => {
          p.wall([0, 22], [4, 22], [4, 18], [8, 18], [8, 14], [12, 14], [12, 10], [16, 10], [16, 6], [20, 6], [20, 2], [24, 2], [24, -2], [28, -2], [28, -8], [20, -8]);
          p.wall([0, 13], [4, 13], [4, 9], [8, 9], [8, 5], [12, 5], [12, 1], [16, 1], [16, -3], [20, -3], [20, -8]);
          if (tip) p.wall([0, 23], [4, 23], [4, 22]);
          for (let k = 0; k < 6; k++) {
            p.post(k % 3, k % 2 ? M : S, [1.75 + 4 * k, 19.5 - 4 * k]);
            p.post(3 + (k % 3), k % 2 ? B : Q, [(k ? 2.25 : 1.75) + 4 * k, 15.25 - 4 * k]);
            p.trap([7 + 4 * k, 21 - 4 * k], [9 + 4 * k, 22 - 4 * k]);
          }
          p.compound([8.25, -3.75]);
          p.post(2, S, [2.25, -2.75]);
          p.post(6, M, [2.25, -7]);
          p.trap([2, 25], [5, 25]);
        });
        p.town(0, [-26, -9.75], [26, -9.75], [0, -1]);
      },
    },
  ],
};
