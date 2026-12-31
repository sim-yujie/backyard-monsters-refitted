import { B, M, Q, S, turn, type Idea } from "../board.js";

export const spiral: Idea = {
  name: "spiral",
  says: "Walls wind round the Under Hall, and so does the way in.",
  designs: [
    {
      name: "coil",
      idea: "A spiral of guns winds round the Under Hall.",
      answer: "Do not walk the turns. Fly over the bends, or dig under them, and take the inner guns first.",
      draw: (p) => {
        const t = p.size;
        const wide = t >= 2;
        const r = wide ? 19 : 12;
        p.wall([5, 1], [5, 5], [-5, 5], [-5, -5], [12, -5], [12, 12], [-12, 12], [-12, -12]);
        if (wide) p.wall([-12, -12], [19, -12], [19, 19], [-19, 19], [-19, -19], [19, -19]);
        else p.wall([-12, -12], [12, -12]);
        p.repeat(turn, 4, (i) => {
          p.post(0, i % 2 ? Q : M, [8.5, 2.5]);
          p.post(1, S, [8.5, 8.5]);
          p.post(2, B, [8.5, -2]);
          if (wide) {
            p.post(3, S, [15.5, 2.25]);
            p.post(4, M, [15.5, -2.5]);
            p.post(5, i % 2 ? B : Q, [15.5, 15.5]);
            p.store([15.5, 7]);
            if (i !== 3) p.prize([15.5, -7]);
            p.trap([14, 11], [16, 12], [14, -10]);
          }
          if (i !== 3) p.town(i === 1 ? 0 : 1, [r + 1.5, -r + 1], [r + 1.5, r - 1], [1, 0]);
        });
        // The guard at the mouth.
        p.compound(wide ? [24.5, -15.5] : [18, -14]);
        if (wide) p.post(3, S, [22.5, -9], [26.75, -9]);
        p.trap([5, -1], [5, -3], [6, 0], [r, -r + 3], [r, -r + 5]);
      },
    },
  ],
};
