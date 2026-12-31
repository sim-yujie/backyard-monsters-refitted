import { B, M, Q, S, mirrorX, type Idea } from "../board.js";

export const terraces: Idea = {
  name: "terraces",
  says: "Wall behind wall on three sides, with guns on the step between them.",
  designs: [
    {
      name: "steps",
      idea: "Two walls, one behind the other, and the step between them is packed with guns.",
      answer: "The step is the strongest place in the yard. The back has no wall at all: go round.",
      from: 16,
      draw: (p) => {
        const back = p.pick(-12, -14);
        p.hall = [0, -5];
        p.compound([-9.25, -5]);
        p.compound([9.25, -5]);
        [[14, 0], [23, 9]].forEach(([w, h]) => p.wall([-w!, back], [-w!, h!], [w!, h!], [w!, back]));
        p.repeat(mirrorX, 2, () => {
          [2.25, 6.5, 10.75, 15, 20.5].forEach((x, i) => {
            p.post(i, [S, M, B, S, Q][i]!, [x, 2.5]);
            p.post(1 + i, [B, S, Q, M, S][i]!, [x, 6.75]);
          });
          p.post(2, M, [16.5, -1.75]);
          p.post(3, B, [20.5, -1.75]);
          p.post(4, S, [16.5, -6]);
          p.post(5, Q, [20.5, -6]);
          p.post(6, B, [16.5, -10.25]);
          p.post(6, M, [20.5, -10.25]);
          p.trap([2, 11], [6, 12], [10, 11], [14, 12], [18, 11], [22, 12], [25, 7], [26, 3], [25, -1], [26, -5], [3, 14], [9, 14], [15, 14]);
        });
        p.town(0, [-23, back - 1.5], [23, back - 1.5], [0, -1]);
      },
    },
  ],
};
