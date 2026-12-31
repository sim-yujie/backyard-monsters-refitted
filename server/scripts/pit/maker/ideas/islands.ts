import { B, M, Q, S, mirrorX, type Idea } from "../board.js";

export const islands: Idea = {
  name: "islands",
  says: "Small forts that stand apart, with streets between them.",
  designs: [
    {
      name: "blocks",
      idea: "Six small forts with mined streets between them.",
      answer: "The three forts in front hold the guns, closed towards you. All six are open at the back: come in from behind.",
      from: 16,
      draw: (p) => {
        const wide = p.pick(15, 16);
        p.hall = [0, -8];
        p.ring(-5, -13, 5, -3);
        p.gate([-2, -13], [2, -13]);
        p.ring(-5, 3, 5, 13);
        p.gate([-2, 3], [2, 3]);
        p.post(0, S, [-2, 6], [2, 10]);
        p.post(1, M, [2, 6], [-2, 10]);
        p.repeat(mirrorX, 2, () => {
          p.compound([wide, -8]);
          p.ring(wide - 5, -13, wide + 5, -3);
          p.gate([wide - 2, -13], [wide + 2, -13]);
          p.ring(wide - 5, 3, wide + 5, 13);
          p.gate([wide - 2, 3], [wide + 2, 3]);
          p.post(0, M, [wide - 2, 6], [wide + 2, 10]);
          p.post(1, Q, [wide + 2, 6], [wide - 2, 10]);
          p.post(2, S, [wide + 8, -2.25]);
          p.post(3, B, [wide + 8, 2.25]);
          p.post(4, S, [wide + 8, -6.5]);
          p.post(5, Q, [wide + 8, 6.5]);
          p.post(3, B, [2.25, 16]);
          p.post(4, S, [wide - 2.25, 16]);
          p.post(6, M, [wide + 2.25, 16]);
          p.trap([7, 0], [3, 0], [11, 0], [wide, 0], [7, 6], [7, 11], [7, 15], [8, -6], [7, -11], [wide + 4, 0]);
          p.town(1, [wide + 11, -13], [wide + 11, 13], [1, 0]);
        });
        p.trap([0, 0]);
        p.town(0, [-wide - 5, -14.5], [wide + 5, -14.5], [0, -1]);
      },
    },
  ],
};
