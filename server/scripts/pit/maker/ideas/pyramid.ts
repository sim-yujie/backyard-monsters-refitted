import { B, M, Q, S, mirrorX, type Idea } from "../board.js";

export const pyramid: Idea = {
  name: "pyramid",
  says: "Floors of rooms, each wider than the one before it.",
  designs: [
    {
      name: "tiers",
      idea: "A pyramid of four floors, the Under Hall on the third.",
      answer: "From the top you meet every gun one floor at a time. Break in through the wide bottom floor, right below the Under Hall.",
      from: 16,
      draw: (p) => {
        const cap = p.pick(true, false);
        p.ring(-6, 14, 6, 24);
        p.ring(-13, 4, 13, 14);
        p.ring(-20, -6, 20, 4);
        p.ring(-27, -12, 27, -6);
        p.hall = [0, -1];
        p.repeat(mirrorX, 2, () => {
          p.compound([9.25, -1]);
          p.post(0, S, [2.25, 21.25]);
          p.post(1, B, [2.25, 16.75]);
          p.post(0, M, [2.25, 11.25]);
          p.post(1, S, [6.5, 11.25], [16, 1.25]);
          p.post(2, Q, [10.75, 11.25], [2.25, 6.75]);
          p.post(3, B, [6.5, 6.75], [16, -3.25]);
          p.post(4, M, [10.75, 6.75]);
          [2.25, 6.75, 11.25, 15.75, 20.25, 24.5].forEach((x, i) => p.post(2 + i, [S, B, M, Q, S, B][i]!, [x, -9]));
          if (cap) p.wall([6, 24], [9, 24], [9, 21]);
          p.trap([8, 17], [10, 16], [15, 12], [15, 8], [17, 6], [22, 2], [22, -2], [24, -4], [3, 26], [1, 27], [11, 19]);
          p.town(1, [28.5, -14], [28.5, -4], [1, 0]);
        });
        p.town(0, [-27, -13.5], [27, -13.5], [0, -1]);
      },
    },
  ],
};
