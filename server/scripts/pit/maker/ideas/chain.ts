import { B, M, Q, S, opposite, swap, type Idea } from "../board.js";

export const chain: Idea = {
  name: "chain",
  says: "Forts joined at their corners, one after the other.",
  designs: [
    {
      name: "diamonds",
      idea: "Five forts linked corner to corner, the Under Hall in the middle one.",
      answer: "Guns sit in every corner between two forts. Take the guns on one side first, then break into the middle fort from there.",
      from: 16,
      draw: (p) => {
        const first = p.pick(true, false);
        p.ring(-5, -5, 5, 5);
        p.repeat(opposite, 2, (i) => {
          p.ring(5, 5, 15, 15);
          p.ring(15, 15, 25, 25);
          p.compound([10, 10]);
          p.post(1, first ? M : S, [18, 18], [22, 22]);
          p.post(3, B, [18, 22], [22, 18]);
          p.repeat(swap, 2, () => {
            p.post(0, S, [7.5, 2.5]);
            p.post(1, Q, [11.75, 2.5]);
            p.post(2, M, [7.5, -1.75]);
            p.post(2, S, [17.5, 12.5]);
            p.post(4, B, [21.75, 12.5]);
            p.post(5, M, [17.5, 8.25]);
            p.trap([12, 6], [16, -2], [21, 9], [27, 13], [27, 17], [27, 21], [14, 0], [10, -3]);
            // The town fills the two empty corners of the square; `opposite` would draw each twice.
            if (!i) p.town(0, [2, -14], [25, -14], [0, -1]);
          });
        });
      },
    },
  ],
};
