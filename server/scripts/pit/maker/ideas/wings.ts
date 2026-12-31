import { B, M, Q, S, mirrorX, mirrorY, type Idea } from "../board.js";

export const wings: Idea = {
  name: "wings",
  says: "Two great wings of guns, the Under Hall between them.",
  designs: [
    {
      name: "butterfly",
      idea: "Two wings full of guns spread out from the Under Hall.",
      answer: "The wings are strong at the sides and thin in the middle. Come from the front or the back, past a single Compound.",
      from: 16,
      draw: (p) => {
        const notch = p.pick(true, false);
        p.ring(-5, -5, 5, 5);
        p.repeat(mirrorY, 2, () => {
          p.compound([0, 10]);
          p.repeat(mirrorX, 2, () => {
            p.wall([5, 5], [10, 5], [10, 10], [15, 10], [15, 15], [26, 15], [26, 4]);
            if (notch) p.wall([26, 4], [22, 4], [22, 0]);
            else p.wall([26, 4], [26, 0]);
            p.post(0, S, [7.75, 2.25], [17.5, 10.75]);
            p.post(1, B, [12.25, 2.25]);
            p.post(2, M, [12.25, 6.75], [23.75, 11]);
            p.post(3, Q, [17.5, 6.5]);
            p.post(4, S, [17.5, 2.25]);
            p.post(5, B, [23.75, 6.75]);
            p.trap([6, 8], [7, 12], [12, 13], [8, 7], [28, 6], [28, 10], [28, 2], [13, 16]);
          });
          p.town(0, [-13, 16.5], [13, 16.5], [0, 1]);
        });
      },
    },
  ],
};
