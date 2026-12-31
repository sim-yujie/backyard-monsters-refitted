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
    {
      name: "comb",
      idea: "Five slots full of guns between the teeth of a great comb.",
      answer: "The slots are open in front and closed behind, so guns cannot help each other sideways. Clear one slot, or go round to the back.",
      from: 16,
      draw: (p) => {
        const crown = p.pick(3, 0);
        p.ring(-20, -12, 20, 0);
        p.hall = [0, -6];
        for (const [i, y] of [2.5, 6.25, 10].entries()) p.post(i * 2, i % 2 ? B : S, [-1.75, y], [1.75, y]);
        p.repeat(mirrorX, 2, () => {
          p.compound([9.25, -6]);
          p.wall([4, 0], [4, 13 + crown]);
          p.wall([12, 0], [12, 13]);
          p.wall([20, 0], [20, 13 - crown]);
          for (const [i, y] of [2.5, 6.25, 10].entries()) {
            p.post(i, i % 2 ? M : B, [6.25, y]);
            p.post(1 + i, i % 2 ? S : Q, [9.75, y]);
            p.post(2 + i, i % 2 ? Q : S, [14.25, y]);
            p.post(3 + i, i % 2 ? B : M, [17.75, y]);
          }
          p.post(2, S, [16.25, -8.25]);
          p.post(4, M, [16.25, -3.75]);
          p.trap([2, 14], [6, 14], [10, 15], [14, 15], [18, 14], [1, 17], [8, 17], [16, 17], [22, 10], [22, 5], [22, 0]);
          p.town(1, [21.5, -12], [21.5, 0], [1, 0]);
        });
        p.town(0, [-20, -13.5], [20, -13.5], [0, -1]);
      },
    },
  ],
};
