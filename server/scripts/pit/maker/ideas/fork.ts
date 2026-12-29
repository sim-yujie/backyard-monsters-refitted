import { B, M, Q, S, mirrorX, type Idea } from "../board.js";

export const fork: Idea = {
  name: "fork",
  says: "Three prongs of wall, the long one in the middle.",
  designs: [
    {
      name: "trident",
      idea: "The long middle prong shields two shorter gun lines.",
      answer: "Work across the short prongs from the side and save the long one for last.",
      draw: (p) => {
        const t = p.size;
        const n = Math.min(t, 3);
        const end = 11 + 4 * n;
        const barb = p.pick(true, false);
        p.hall = [0, -5];
        p.compound([0, -15.25]);
        p.repeat(mirrorX, 2, () => {
          p.wall([0, -10], [15, -10], [15, end - 4], [10, end - 4], [10, 0], [5, 0], [5, end + 4], [0, end + 4]);
          if (barb) p.wall([5, end + 4], [8, end + 4], [8, end + 1]);
          p.post(0, S, [8, -7]);
          p.post(1, M, [8, -2.75]);
          p.post(2, B, [2.25, 3]);
          p.store([12.5, -7]);
          p.post(3, S, [12.5, -2.5]);
          p.post(3, Q, [12.5, 2]);
          p.trap([7, 2], [8, 4]);
          for (let i = 0; i < n; i++) {
            const y = 7.25 + 4.25 * i;
            p.post(3 + i, i % 2 ? S : Q, [2.25, y]);
            if (y + 1 < end - 4.5) p.post(4 + i, i % 2 ? B : M, [12.5, y - 1]);
            p.trap([7, y - 0.25], [8, y + 0.75]);
          }
          p.post(3, S, [6.5, -13]);
          p.post(5, M, [10.75, -13]);
          if (t >= 2) {
            p.post(6, B, [6.5, -17.25]);
            p.post(7, S, [10.75, -17.25]);
          }
          p.town(0, [16.5, -10], [16.5, end - 4], [1, 0]);
        });
        p.prize([0, end + 1]);
        p.town(1, [-15, -20.5], [15, -20.5], [0, -1]);
      },
    },
  ],
};
