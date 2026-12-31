import { B, M, Q, S, mirrorX, mirrorY, turn, type Idea } from "../board.js";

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
    {
      name: "henge",
      idea: "Eight pens of guns, corner to corner, make a ring round the Under Hall.",
      answer: "Each pen is closed towards you and open towards the Under Hall. Walk in through one of the four openings and take the pens from inside.",
      from: 16,
      draw: (p) => {
        const far = 17;
        const kinds = p.pick([S, M, B, Q], [M, S, Q, B]);
        p.compound([-9, 0]);
        p.compound([9, 0]);
        const pen = (x: number, y: number) => {
          p.ring(x - 4, y - 4, x + 4, y + 4);
          p.post(0, kinds[0]!, [x - 1.75, y - 1.75]);
          p.post(1, kinds[2]!, [x + 1.75, y + 1.75]);
          p.post(2, kinds[1]!, [x + 1.75, y - 1.75]);
          p.post(3, kinds[3]!, [x - 1.75, y + 1.75]);
        };
        p.repeat(mirrorX, 2, () => p.repeat(mirrorY, 2, () => {
          pen(9, far);
          pen(far, 9);
          // Open on the inside only.
          p.gate([7, far - 4], [11, far - 4]);
          p.gate([far - 4, 7], [far - 4, 11]);
          p.trap([15, 15], [18, 15], [15, 18], [2, far + 5], [far + 5, 2], [20, 17], [17, 20]);
        }));
        p.repeat(mirrorY, 2, () => {
          p.town(0, [-12, 5.5], [12, 5.5], [0, 1]);
          p.town(2, [-13, far + 6], [13, far + 6], [0, 1]);
        });
        p.repeat(turn, 4, () => p.town(1, [-4, far - 4], [4, far - 4], [0, 1]));
      },
    },
  ],
};
