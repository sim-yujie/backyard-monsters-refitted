import { B, M, Q, S, mirrorX, mirrorY, type Idea } from "../board.js";

export const minefield: Idea = {
  name: "minefield",
  says: "No walls at all, a belt of mines instead.",
  designs: [
    {
      name: "belt",
      idea: "No walls, a belt of mines.",
      answer: "The first monsters in set off the mines. Send a few cheap ones ahead, and the real attack through the hole they made. Flyers pass over.",
      draw: (p) => {
        const t = p.size;
        const cols = Math.min(2 + t, 4);
        const w = 9.5 + 4.25 * Math.min(t + 1, 3);
        const round = p.pick(true, false);
        p.hall = [-4.5, 0];
        p.compound([4.5, 0]);
        p.repeat(mirrorX, 2, (a) => {
          p.repeat(mirrorY, 2, (b) => {
            for (let k = 0; k < Math.min(t + 1, 3); k++) p.post(k * 2, k % 2 ? S : a === b ? M : S, [10.75 + 4.25 * k, 2.25]);
            for (let k = 0; k < cols; k++) p.post(1 + k, k % 2 ? Q : B, [2.25 + 4.25 * k, 6.5]);
            // Guns at the ends of the rows of houses.
            p.post(3, S, t >= 2 ? [w + (round ? -4.25 : 0) + 2, 11] : [10.75 + 4.25 * t, 6.5]);
            if (t >= 2) p.post(6, B, [w + (round ? -4.25 : 0) + 2, 15.25]);
          });
        });
        const half = w - (round ? 4.25 : 0);
        p.repeat(mirrorY, 2, () => p.town(0, [-half, 8.75], [half, 8.75], [0, 1]));
        p.belt = t >= 2 ? 2 : 1;
      },
    },
  ],
};
