import { B, M, Q, S, turn, type Idea } from "../board.js";

export const cross: Idea = {
  name: "cross",
  says: "A cross with the Under Hall in its middle.",
  designs: [
    {
      name: "citadel",
      idea: "Four arms, and the only open gate is a minefield.",
      answer: "Skip the gate. Fly over a sealed arm, then send diggers down its flanks.",
      draw: (p) => {
        const t = p.size;
        const rows = Math.min(Math.max(t, 1), 3);
        const open = p.pick(0, 1, 2, 3);
        const notch = p.pick(true, false);
        const tip = 15 + rows * 4 - (notch ? 0 : 1);
        p.repeat(turn, 4, (i) => {
          const neck = notch ? 3 : 5;
          p.wall([neck, tip], [neck, tip - 3], [5, tip - 3], [5, 5], [-5, 5], [-5, tip - 3], [-neck, tip - 3], [-neck, tip]);
          if (i !== open) p.wall([neck, tip], [-neck, tip]);
          // One Compound: in the arm across from the gate. Two: in the arms beside it.
          const guard = p.guards > 1 ? (i - open + 4) % 2 === 1 : (i - open + 4) % 4 === 2;
          if (guard) p.compound([0, 9.75]);
          else {
            p.post(0, i % 2 ? Q : M, [2.25, 7.75]);
            p.post(1, S, [-2.25, 7.75]);
          }
          for (let j = guard ? 1 : 0; j < rows; j++) {
            const y = 12 + 4.25 * j - (rows === 3 ? 0.25 : 0);
            if (y + 1.75 > tip - 3.5 + (notch ? 0 : 3)) break;
            p.post(2 + j * 2, j % 2 ? M : S, [-2.25, y]);
            p.post(3 + j * 2, j % 2 ? B : Q, [2.25, y]);
          }
          if (i === open) for (const x of [-2, 0, 2]) p.trap([x, tip - 1], [x, tip + 1], [x, tip + 3]);
          // A stepped wall shuts the corners between the arms; the town stands behind it.
          if (t >= 3) {
            p.wall([12, 20], [14, 20], [14, 17], [17, 17], [17, 14], [20, 14], [20, 12]);
            p.post(5, B, [8.25, 19.25]);
            p.post(6, M, [19.25, 8.25]);
            p.trap([16, 19], [19, 16], [18, 18]);
          } else p.trap([13, 18], [18, 13], [18, 18]);
          p.town(0, [6, 6], [16.5, 6], [0, 1]);
          if (t >= 3) p.town(1, [7, 21.5], [17, 21.5], [0, 1]);
        });
      },
    },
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
