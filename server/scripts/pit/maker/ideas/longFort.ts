import { B, M, Q, S, mirrorX, mirrorY, type Idea } from "../board.js";

export const longFort: Idea = {
  name: "long-fort",
  says: "One long, narrow fort, cut into rooms.",
  designs: [
    {
      name: "wagons",
      idea: "A long fort like a row of wagons, the Under Hall in the middle one.",
      answer: "Leave the gun wagons at both ends alone. Hit the long side in the middle, where the wall is all that stands between you and the Under Hall.",
      from: 16,
      draw: (p) => {
        const step = p.pick(0, 3);
        p.ring(-32, -6, 32, 6);
        p.compound([-13, 0]);
        p.compound([13, 0]);
        p.repeat(mirrorX, 2, () => {
          p.wall([7, -6], [7, 6]);
          p.wall([19, -6], [19, 6]);
          [21.5, 25.5, 29.5].forEach((x, i) => {
            p.post(i % 2, i % 2 ? M : S, [x, 0]);
            p.post(2 + i, i % 2 ? S : B, [x, 3.75], [x, -3.75]);
          });
          p.repeat(mirrorY, 2, (k) => {
            if (step) p.wall([19, 6], [19, 6 + step]);
            p.post(1, k ? Q : M, [2.25, 8.75]);
            p.post(3, k ? B : Q, [11, 8.75]);
            p.post(5, S, [15.25, 8.75]);
            p.trap([7, 9], [6, 11], [22, 8], [25, 9], [28, 8], [31, 9], [34, 3]);
            p.town(0, [-1, 12], [30, 12], [0, 1]);
          });
        });
      },
    },
  ],
};
