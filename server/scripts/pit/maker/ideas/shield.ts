import { B, M, Q, S, mirrorX, mirrorY, swap, type Idea, type Point } from "../board.js";

export const shield: Idea = {
  name: "shield",
  says: "One great wall across the front, everything behind it.",
  designs: [
    {
      name: "great-wall",
      idea: "A great wall, and everything behind it.",
      answer: "The wall and its guns face one way. Go round and come in from the back, where no wall stands.",
      draw: (p) => {
        const t = p.size;
        const w = 17 + 2 * Math.min(t, 4);
        const thick = t >= 2 ? 3 : 2;
        const teeth = p.pick(true, false);
        const back = t >= 2 ? -10 : -5;
        // Two Compounds: one on each side of the Under Hall.
        const two = p.guards > 1 && t >= 3;
        const x = two ? 15 : 11;
        const next = two ? 3.5 : 4.25;
        p.hall = two ? [0, -13.5] : [-4.75, -13.5];
        p.compound([two ? 9.25 : 4.75, -13.5]);
        if (two) p.compound([-9.25, -13.5]);
        for (let k = 0; k < thick; k++) p.wall([-w, k], [w, k]);
        p.repeat(mirrorX, 2, () => {
          p.wall([w, 0], [w, back]);
          if (t >= 2) p.wall([w, back], [w - 2, back]);
          if (teeth) for (let x = t % 2 ? 4 : 5; x + 3 <= w; x += 8) p.wall([x, thick], [x, thick + 2], [x + 3, thick + 2], [x + 3, thick]);
          for (let x = 2.25, k = 0; x + 2.25 < w; x += 4.25, k++) {
            p.post(k % 2, k % 2 ? Q : B, [x, -2.75]);
            if (t || k < 2) p.post(3 + (k % 2), k % 2 ? M : S, [x, -7]);
          }
          p.post(2, S, [x, -11.5]);
          p.post(5, M, [x, -15.75]);
          if (t >= 2) p.post(6, B, [x + next, -11.5], [x + next, -15.75]);
          p.trap([w + 2, 2], [w + 2, -1], [w + 3, -4], [w + 4, 0], [w + 2, -7], [w + 4, -8]);
          p.trap([2, thick + 1], [w - 1, thick + 4], [12, thick + 4], [8, thick + 4]);
        });
        p.town(0, [-w, -18.75], [w, -18.75], [0, -1]);
      },
    },
    {
      name: "crescent",
      idea: "A stepped crescent of wall shelters a quiet harbour.",
      answer: "Swing round either tip of the crescent and raid the harbour from behind.",
      draw: (p) => {
        const t = p.size;
        const long = [6, 10, 14, 14, 18][t]!;
        const curl = p.pick(4, 8);
        const path: Point[] = [[-long, 18], [4, 18], [4, 14], [10, 14], [10, 10]];
        p.hall = [0.5, 0.5];
        p.compound([-8, -8]);
        if (t >= 3) p.compound([-17, -17]);
        p.repeat(swap, 2, () => {
          p.wall(...path);
          p.wall([-long, 18], [-long, 18 - curl]);
          if (t >= 2) p.wall([-long, 17], [3, 17], [3, 13], [9, 13], [9, 9]);
          for (let x = 0.5, k = 0; x > -long + 2.7; x -= 4.25, k++) {
            p.post(1 + k, k % 2 ? Q : B, [x - 0.5, 14.5]);
            p.post(2 + k, k % 2 ? M : S, [x - 0.5, 10]);
          }
          p.post(0, S, [6, 10.5]);
          p.prize([-6.25, 3]);
          if (t) p.store([-10.75, 3]);
          p.trap([7, 17], [9, 16], [13, 13], [1, 20], [-3, 20], [12, 15]);
          if (t >= 2) p.trap([5, 20], [-7, 20], [-11, 20], [7, 19]);
          p.town(0, [-13.5, -13], [-13.5, 5], [-1, 0]);
        });
      },
    },
    {
      name: "two-faces",
      idea: "A thick wall in front, another behind, and nothing on the sides.",
      answer: "Front and back are the same: thick wall, close guns. Come in from one of the open sides, through the town.",
      from: 16,
      draw: (p) => {
        const hook = p.pick(6, 8);
        p.compound([-9.25, 0]);
        p.compound([9.25, 0]);
        p.repeat(mirrorY, 2, (k) => {
          p.wall([-22, 14], [22, 14]);
          p.wall([-22, 15], [22, 15]);
          p.repeat(mirrorX, 2, () => {
            p.wall([22, 14], [22, hook]);
            [2.25, 6.5, 10.75, 15, 19.25].forEach((x, i) => {
              p.post(i % 3, [S, B, M, Q, S][(i + k) % 5]!, [x, 11.25]);
              if (i < 3) p.post(3 + i, [M, S, B][(i + k) % 3]!, [x, 7]);
            });
            p.trap([2, 17], [6, 18], [10, 17], [14, 18], [18, 17], [22, 18], [24, 12]);
          });
        });
        p.repeat(mirrorX, 2, () => {
          p.prize([16, -2.25], [16, 2.25]);
          p.store([20, -2.25], [20, 2.25]);
          p.town(0, [23.5, -13], [23.5, 13], [1, 0]);
        });
      },
    },
  ],
};
