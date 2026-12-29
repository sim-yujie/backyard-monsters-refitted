import { B, M, Q, S, flip, opposite, mirrorY, type Idea } from "../board.js";

export const camps: Idea = {
  name: "camps",
  says: "Two camps, the Under Hall in one and the Compound in the other.",
  designs: [
    {
      name: "hourglass",
      idea: "Two camps share a narrow, mined crossing.",
      answer: "Drop at the Compound first, then attack the Under Hall from the far end.",
      draw: (p) => {
        const t = p.size;
        const n = [0, 1, 2, 2, 3][t]!;
        const edge = 15 + n * 4;
        const inner = p.pick(true, false);
        p.hall = [-9, 9];
        p.compound([9, -9]);
        p.repeat(opposite, 2, () => {
          // The tips facing each other are open, the outer ends are sealed.
          p.repeat(flip, 2, () => {
            p.wall([-5, -5], [0, -5], [0, -edge], [edge, -edge]);
            p.post(0, M, [7, -2.5]);
            p.post(2, S, [11.25, -2.5]);
            p.trap([1, -3], [3, -2]);
            for (let j = 0; j < n; j++) {
              const x = 16.5 + 4.25 * j;
              if (x + 2 > edge - 0.5) break;
              p.post(1 + j * 2, j % 2 ? Q : S, [x, -3]);
              p.post(4 + j, j % 2 ? S : B, [x, -7.5]);
            }
            if (n >= 2 && inner) {
              p.wall([5, -14], [14, -14]);
              p.trap([3, -13], [3, -15]);
            }
            p.town(1, [2, -edge - 1.5], [edge, -edge - 1.5], [0, -1]);
          });
          if (n) p.town(0, [inner && n > 1 ? 15.5 : 14, inner && n > 1 ? -15.5 : -14], [edge - 1, inner && n > 1 ? -15.5 : -14], [0, -1]);
        });
        p.trap([0, 0], [-2, -2], [2, 2]);
      },
    },
    {
      name: "causeway",
      idea: "Two walled forts face each other over a mined causeway.",
      answer: "One attack for each fort. Take the Compound's fort first, so no more defenders come out.",
      draw: (p) => {
        const t = p.size;
        const h = t >= 3 ? 11 : 10;
        const c = 5 + h;
        const horn = p.pick(0, 3);
        const spots = t >= 3 ? [-8.25, -4.25, 0, 4.25, 8.25] : [-7, -2.25, 2.25, 7];
        const far = spots.at(-1)!;
        p.hall = [-c, 0];
        p.compound([c, 0]);
        p.repeat(opposite, 2, (i) => {
          if (t) p.ring(c - h, -h, c + h, h);
          else p.wall([c, -h], [c - h, -h], [c - h, h], [c, h]);
          p.gate([c - h, -2], [c - h, 2]);
          if (horn && t) p.repeat(mirrorY, 2, () => p.wall([c - h, h], [c - h, h + horn]));
          for (const [k, y] of spots.entries()) {
            const edge = Math.abs(y) === far;
            p.post(edge ? 1 : 0, edge ? S : i ? M : B, [c - far, y]);
            p.post(edge ? 2 : 5, edge ? (i ? S : Q) : i ? S : B, [c + far, y]);
            if (!edge) p.post(3 + (k % 2), i ? M : Q, [c + y, far], [c + y, -far]);
          }
          for (let y = 0; y <= h; y += 3) p.trap([1, y], [3, y + 1], [2, -y - 2]);
          p.town(0, [c + h + 1.5, -h], [c + h + 1.5, h], [1, 0]);
          p.repeat(mirrorY, 2, () => p.town(1, [c - h + (horn ? 2 : 0), h + 1.5], [c + h, h + 1.5], [0, 1]));
        });
      },
    },
  ],
};
