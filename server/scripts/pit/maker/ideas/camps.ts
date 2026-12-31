import { B, M, Q, S, flip, mirrorX, mirrorY, opposite, type Idea } from "../board.js";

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
        // Two Compounds: side by side in the same fort, where the guns of its long sides stood.
        const two = p.guards > 1 && t >= 3;
        if (two) p.compound([c, -4.75]);
        p.compound([c, two ? 4.75 : 0]);
        p.repeat(opposite, 2, (i) => {
          if (t) p.ring(c - h, -h, c + h, h);
          else p.wall([c, -h], [c - h, -h], [c - h, h], [c, h]);
          p.gate([c - h, -2], [c - h, 2]);
          if (horn && t) p.repeat(mirrorY, 2, () => p.wall([c - h, h], [c - h, h + horn]));
          for (const [k, y] of spots.entries()) {
            const edge = Math.abs(y) === far;
            p.post(edge ? 1 : 0, edge ? S : i ? M : B, [c - far, y]);
            p.post(edge ? 2 : 5, edge ? (i ? S : Q) : i ? S : B, [c + far, y]);
            if (!edge && !(two && !i)) p.post(3 + (k % 2), i ? M : Q, [c + y, far], [c + y, -far]);
          }
          for (let y = 0; y <= h; y += 3) p.trap([1, y], [3, y + 1], [2, -y - 2]);
          p.town(0, [c + h + 1.5, -h], [c + h + 1.5, h], [1, 0]);
          p.repeat(mirrorY, 2, () => p.town(1, [c - h + (horn ? 2 : 0), h + 1.5], [c + h, h + 1.5], [0, 1]));
        });
      },
    },
    {
      name: "three",
      idea: "Three camps face each other round an empty square.",
      answer: "Stay out of the square, where all three camps reach you. Take the camps from outside, one attack each.",
      from: 16,
      draw: (p) => {
        const gate = p.pick(3, 4);
        p.ring(-11, -22, 11, -6);
        p.gate([-gate, -6], [gate, -6]);
        p.hall = [0, -16.5];
        p.trap([0, -3], [-2, 0], [2, 0], [0, 3], [-2, 6], [2, 6], [0, 9]);
        p.repeat(mirrorX, 2, () => {
          p.ring(5, 1, 23, 17);
          p.gate([5, 9 - gate], [5, 9 + gate]);
          p.compound([17, 9]);
          p.post(0, S, [8, -19], [7.5, 3.25]);
          p.post(1, M, [8, -14.75], [11.75, 14.75]);
          p.post(2, B, [8, -10.5], [16, 3.25]);
          p.post(3, Q, [11.75, 3.25], [7.5, 14.75]);
          p.post(4, S, [20.25, 3.25], [13.75, -8.75]);
          p.post(5, B, [16, 14.75], [13.75, -13]);
          p.post(6, M, [20.25, 14.75], [13.75, -17.25]);
          p.post(6, Q, [2.25, 14]);
          p.trap([3, 4], [3, 9], [1, 18], [8, 19], [12, 19], [16, 19], [20, 19], [4, -3], [8, -3]);
          p.town(1, [24.5, 1], [24.5, 17], [1, 0]);
        });
        p.town(0, [-17, -23.5], [17, -23.5], [0, -1]);
      },
    },
  ],
};
