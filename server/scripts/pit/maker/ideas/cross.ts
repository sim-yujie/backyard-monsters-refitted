import { B, M, Q, S, turn, type Idea } from "../board.js";

/** A design with four arms round the Under Hall and pieces of wall between them stood here: a cross in a ring is a hate symbol. Never again. */
export const cross: Idea = {
  name: "cross",
  says: "Streets that cross at the Under Hall, a fort in every corner.",
  designs: [
    {
      name: "forts",
      idea: "Four forts round a cross of streets, one kind of tower in each.",
      answer: "Two neighbouring forts cannot shoot up. Fly in between them.",
      draw: (p) => {
        const t = p.size;
        const big = t >= 3;
        const h = big ? 7 : t ? 5 : 3;
        const c = 6 + h;
        const kinds = p.pick([B, Q, S, M], [Q, B, M, S]);
        const spots = big ? [-4.25, 0, 4.25] : t ? [-2, 2] : [0];
        p.repeat(turn, 4, (i) => {
          if (t) p.ring(c - h, c - h, c + h, c + h);
          else p.wall([c - h, c + h], [c + h, c + h], [c + h, c - h]);
          for (const [a, x] of spots.entries())
            for (const [b, y] of spots.entries()) p.post(Math.abs(a - b) + (big && a === 1 && b === 1 ? 4 : 0) + (a + b === 0 ? 0 : 1), kinds[i]!, [c + x, c + y]);
          if (i === 0) p.compound([0, 9.5]);
          p.trap([-3, i ? 5 : 16], [3, i ? 5 : 16]);
          p.town(0, [-5.25, i ? 6 : 14], [5.25, i ? 6 : 14], [0, 1]);
          p.trap([c + h + 2, c], [c, c + h + 2], [c + h + 2, c + h + 2]);
          if (big) p.trap([c + h + 2, c - 4], [c - 4, c + h + 2]);
        });
      },
    },
  ],
};
