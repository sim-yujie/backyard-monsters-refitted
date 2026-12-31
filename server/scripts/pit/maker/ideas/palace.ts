import { B, M, Q, S, mirrorX, type Idea } from "../board.js";

export const palace: Idea = {
  name: "palace",
  says: "A walled palace, its guns in rows before the throne.",
  designs: [
    {
      name: "throne",
      idea: "A palace with three rows of guns between the front porch and the throne.",
      answer: "Nearly all the guns stand in front. Go round to the back gate, right behind the Under Hall.",
      from: 16,
      draw: (p) => {
        const porch = p.pick(7, 9);
        p.wall([-18, -11], [-18, 16], [-porch, 16], [-porch, 19], [porch, 19], [porch, 16], [18, 16], [18, -11], [-18, -11]);
        p.gate([-2, -11], [2, -11]);
        p.gate([-2, 19], [2, 19]);
        p.hall = [0, -2];
        p.prize([-2.25, 16.5], [2.25, 16.5]);
        p.repeat(mirrorX, 2, () => {
          p.compound([9.25, -2]);
          [2.25, 6.5, 10.75, 15].forEach((x, i) => {
            p.post(i % 3, [S, B, M, S][i]!, [x, 5.5]);
            p.post(1 + (i % 3), [M, S, Q, B][i]!, [x, 9.5]);
            if (i) p.post(3 + i, [S, Q, S, M][i]!, [x, 13.5]);
            if (i) p.post(2 + i, [S, S, B, M][i]!, [x, -8.5]);
          });
          p.post(3, Q, [15.75, -4.25]);
          p.post(4, S, [15.75, 0]);
          p.trap([2, 21], [6, 21], [10, 19], [14, 18], [18, 18], [4, 23], [12, 21], [20, 14], [20, 9], [20, 4], [1, 13], [3, -13], [1, -14]);
          p.town(1, [19.5, -11], [19.5, 12], [1, 0]);
          p.town(0, [5, -12.5], [18, -12.5], [0, -1]);
        });
      },
    },
  ],
};
